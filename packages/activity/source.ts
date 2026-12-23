import {
  closeSync,
  existsSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import { Data } from "../contracts";
import { claudeModelName } from "../agents/shared";
import { claudeFolder, codexRollouts, transcriptRoots } from "./recent";
import {
  ActivityAgent,
  ActivityBoard,
  ActivityDetail,
  ActivityFound,
  saidLimit,
  ActivitySummary,
} from "./shared";
import { BoardLog, Located } from "./step-boards";
import { claudeDetail, claudeLine, injectedTurn } from "./claude";
import { codexDetail, codexLine } from "./codex";
import { ActivityRecords } from "./records";
import { findInTranscript, saidInTranscript } from "./find";

interface Followed {
  file: string;
  read: number;
  carry: Buffer;
  log: BoardLog;
}
const chunkSize = 4 << 20,
  missingRecheck = 1000;
const sideLine = (log: BoardLog, entry: Data, at: Located) =>
  claudeLine(log, entry, at, true);

function end(file: string, bytes: number) {
  const size = statSync(file).size,
    buffer = Buffer.alloc(Math.min(size, bytes)),
    fd = openSync(file, "r");
  try {
    readSync(fd, buffer, 0, buffer.length, size - buffer.length);
  } finally {
    closeSync(fd);
  }
  return buffer.toString("utf8");
}

export interface ActivitySource {
  boards(
    session: Data,
    subagent?: string | null,
    alive?: number | null,
  ): ActivityBoard[];
  summary(session: Data, alive?: number | null): ActivitySummary | null;
  detail(
    session: Data,
    step: string,
    subagent?: string | null,
  ): ActivityDetail | null;
  agent(
    session: Data,
    subagent: string,
    alive?: number | null,
  ): ActivityAgent | null;
  effort(session: Data): string | null;
  turns(
    session: Data,
  ): { start: number; answered: number; answer: string | null }[];
  continued(session: Data): string | null;
  unstarted(session: Data): string | null;
  moved(from: string, to: string): void;
  forget(id: string): void;
  find(
    session: Data,
    query: unknown,
    before: unknown,
  ): { hits: ActivityFound[]; next: number | null };
}

export class TranscriptActivity implements ActivitySource {
  private followed = new Map<string, Followed>();
  private files = new Map<string, string>();
  private agentModels = new Map<
    string,
    { model: string; effort: string | null; teammate?: boolean }
  >();
  private tails = new Map<string, Followed>();
  private links = new Map<
    string,
    { stamp: number; ids: Map<string, string> }
  >();
  private missing = new Map<string, number>();
  private filling = new Set<string>();
  private queue = Promise.resolve();
  constructor(
    private roots = transcriptRoots(),
    private records: ActivityRecords | null = null,
    private history: ((thread: string) => Promise<Data[]>) | null = null,
    private ends: ((session: Data) => Record<string, number>) | null = null,
  ) {}

  boards(
    session: Data,
    subagent: string | null = null,
    alive: number | null = null,
  ): ActivityBoard[] {
    const source = this.source(session, subagent, true);
    if (!source) return [];
    return source.log.boards.map((board) => ({
      ...board,
      ...(session.agent === "codex" && { codexFormat: source.codexFormat }),
      steps: board.steps.map((step) =>
        step.kind === "agent"
          ? { ...step, agent: this.linked(session, step.id, alive) }
          : step,
      ),
    }));
  }

  summary(session: Data, alive: number | null = null): ActivitySummary | null {
    const log = this.source(session)?.log;
    if (log?.summary(alive)?.state === "working") {
      const written = this.tail(session);
      if (written && written !== log) log.reconcile(written);
    }
    const summary = log?.summary(alive) ?? null,
      last = log?.boards.at(-1);
    const agents = (log?.boards ?? []).flatMap((board) =>
      board.steps.flatMap((step) => {
        const agent =
          step.kind === "agent" && alive !== null && step.started >= alive
            ? this.linked(session, step.id, alive)
            : null;
        return agent && (board === last || agent.state === "working")
          ? [{ ...agent, name: step.note ?? step.title }]
          : [];
      }),
    );
    return summary && agents.length ? { ...summary, agents } : summary;
  }

  agent(
    session: Data,
    subagent: string,
    alive: number | null = null,
  ): ActivityAgent | null {
    const boards = this.source(session, subagent)?.log.boards ?? [],
      last = boards.at(-1);
    if (!last) return null;
    const end = this.end(session, subagent);
    return {
      id: subagent,
      state:
        last.answered !== null
          ? "done"
          : end
            ? end.state
            : alive !== null && last.asked >= alive
              ? "working"
              : "stopped",
      started: boards[0].asked,
      ended: last.answered ?? end?.at ?? null,
      steps: boards.reduce((n, board) => n + board.steps.length, 0),
      last:
        last.steps.at(-1)?.ended ?? last.steps.at(-1)?.started ?? last.asked,
      ...this.agentModel(session, subagent),
    };
  }

  private agentModel(session: Data, subagent: string) {
    const known = this.agentModels.get(subagent);
    if (known) return known;
    const main = session.agent === "claude" ? this.file(session) : null;
    if (!main) return {};
    const base = join(
      main.slice(0, -".jsonl".length),
      "subagents",
      `agent-${subagent}`,
    );
    try {
      const meta = JSON.parse(readFileSync(base + ".meta.json", "utf8")),
        file = base + ".jsonl",
        size = statSync(file).size,
        tail = Buffer.alloc(Math.min(size, 256 << 10)),
        fd = openSync(file, "r");
      try {
        readSync(fd, tail, 0, tail.length, size - tail.length);
      } finally {
        closeSync(fd);
      }
      const text = tail.toString("utf8"),
        last = (pattern: RegExp) => [...text.matchAll(pattern)].at(-1)?.[1],
        raw = last(/"requestedModel":"([^"]+)"/g) ?? meta.model;
      const teammate =
        meta.taskKind === "in_process_teammate" ? { teammate: true } : {};
      if (typeof raw !== "string") return teammate;
      const found = {
        model: claudeModelName(raw),
        effort: last(/"effort":"([a-z]+)"/g) ?? null,
        ...teammate,
      };
      if (found.effort) this.agentModels.set(subagent, found);
      return found;
    } catch {
      return {};
    }
  }

  private end(session: Data, subagent: string) {
    const notice = this.source(session)?.log.boards.find(
      (board) =>
        board.question.includes(`<task-id>${subagent}</task-id>`) &&
        /<status>(completed|failed|killed)<\/status>/.test(board.question),
    );
    if (notice)
      return {
        state: notice.question.includes("<status>completed</status>")
          ? ("done" as const)
          : ("stopped" as const),
        at: notice.asked,
      };
    const returned = this.source(session)?.log.returned.get(subagent);
    if (returned) return { state: "done" as const, at: returned };
    const stopped = this.source(session)?.log.stopped.get(subagent);
    if (stopped) return { state: "stopped" as const, at: stopped };
    const at = this.ends?.(session)[subagent];
    return at ? { state: "stopped" as const, at } : null;
  }

  file(session: Data): string | null {
    const id = session.provider_session_id;
    if (!id) return null;
    const known = this.files.get(id);
    if (known && existsSync(known)) return known;
    const file =
      session.agent === "claude" ? this.claudeFile(id) : this.codexFile(id);
    if (file) this.files.set(id, file);
    return file;
  }

  find(session: Data, query: unknown, before: unknown) {
    const file = this.file(session);
    return file
      ? findInTranscript(file, session.agent, query, before ?? null)
      : { hits: [], next: null };
  }

  moved(from: string, to: string) {
    this.records?.move(from, to);
  }

  forget(id: string) {
    let agents: string[] = [];
    try {
      agents = [...(this.records?.get(id)?.log.agents.values() ?? [])];
    } catch {}
    for (const thread of [id, ...agents]) {
      this.filling.delete(thread);
      this.records?.forget(thread);
    }
  }

  said(sessions: Data[], limit = saidLimit) {
    let said: { session: string; at: number; text: string }[] = [];
    const used = (s: Data) => s.last_used_at ?? s.updated_at;
    for (const session of sessions
      .filter((s) => s.provider_session_id)
      .sort((a, b) => used(b) - used(a))) {
      if (said.length >= limit && said[limit - 1].at > used(session) + 60)
        break;
      const file = this.file(session);
      if (file)
        said = [
          ...said,
          ...saidInTranscript(file, session.agent, limit).map((one) => ({
            session: session.id,
            ...one,
          })),
        ]
          .sort((a, b) => b.at - a.at)
          .slice(0, limit);
    }
    return said;
  }

  effort(session: Data): string | null {
    return this.source(session)?.log.effort ?? null;
  }

  turns(session: Data) {
    const boards = this.source(session)?.log.boards ?? [],
      early = (i: number) =>
        boards[i].answered !== null &&
        boards[i].steps.some((step) => step.started > boards[i].answered! + 1),
      start = (i: number) => {
        let first = i;
        while (
          first > 0 &&
          !early(first) &&
          (injectedTurn.test(boards[first].question) ||
            boards[first - 1].answered === null ||
            early(first - 1))
        )
          first--;
        return boards[first].asked;
      };
    return [boards.length - 2, boards.length - 1].flatMap((i) =>
      i < 0 || boards[i].answered === null || early(i)
        ? []
        : [
            {
              start: start(i),
              answered: boards[i].answered!,
              answer: boards[i].answer,
            },
          ],
    );
  }

  continued(session: Data): string | null {
    return this.tail(session)?.continued ?? null;
  }

  unstarted(session: Data): string | null {
    const id = session.provider_session_id;
    if (session.agent !== "claude" || !id || !existsSync(this.roots.claude))
      return null;
    const file = this.claudeFile(id);
    if (file && /"type":"(user|assistant)"/.test(end(file, 1 << 20)))
      return null;
    const folder = claudeFolder(this.roots.claude, String(session.cwd ?? ""));
    if (!existsSync(folder)) return null;
    for (const name of readdirSync(folder)) {
      if (!name.endsWith(".jsonl") || name === id + ".jsonl") continue;
      const lines = end(join(folder, name), 1 << 16).split("\n"),
        at = lines
          .map((line) => line.includes(`"continuedInSessionId":"${id}"`))
          .lastIndexOf(true);
      if (
        at !== -1 &&
        !lines
          .slice(at + 1)
          .some((line) => /"type":"(user|assistant)"/.test(line))
      )
        return name.slice(0, -".jsonl".length);
    }
    return null;
  }

  detail(
    session: Data,
    step: string,
    subagent: string | null = null,
  ): ActivityDetail | null {
    return this.source(session, subagent, true)?.detail(step) ?? null;
  }

  private source(session: Data, subagent: string | null = null, open = false) {
    const id = session.provider_session_id;
    if (!id) return null;
    const key = !subagent
      ? id
      : session.agent === "claude"
        ? `${id}/${subagent}`
        : subagent;
    const kept = this.records?.get(key);
    if (kept)
      return {
        codexFormat: "app-server" as const,
        log: kept.log,
        detail: (step: string) => this.records!.detail(key, step),
      };
    const followed = this.follow(session, subagent);
    if (open && session.agent === "codex" && !followed?.log.boards.length)
      this.fill(key);
    return (
      followed && {
        codexFormat: "transcript" as const,
        log: followed.log,
        detail: (step: string) => this.read(session, followed, step),
      }
    );
  }

  private fill(thread: string) {
    if (!this.records || !this.history || this.filling.has(thread)) return;
    this.filling.add(thread);
    this.queue = this.queue
      .then(() => this.history!(thread))
      .then((turns) => {
        if (turns.length && this.filling.has(thread))
          this.records!.backfill(thread, turns);
      })
      .catch(() => {});
  }

  private read(
    session: Data,
    followed: Followed,
    step: string,
  ): ActivityDetail | null {
    const at = followed.log.sources.get(step);
    if (!at) return null;
    const buffer = Buffer.alloc(at.length),
      fd = openSync(followed.file, "r");
    try {
      readSync(fd, buffer, 0, at.length, at.offset);
    } finally {
      closeSync(fd);
    }
    const entry = JSON.parse(buffer.toString("utf8"));
    return session.agent === "claude"
      ? claudeDetail(entry, step)
      : codexDetail(entry, step);
  }

  private follow(
    session: Data,
    subagent: string | null = null,
  ): Followed | null {
    const id = session.provider_session_id;
    if (!id) return null;
    const key = subagent ? `${id}/${subagent}` : id;
    let followed = this.followed.get(key);
    if (followed && !existsSync(followed.file)) {
      this.followed.delete(key);
      followed = undefined;
    }
    if (!followed) {
      const file = subagent
        ? this.agentFile(session, subagent)
        : this.file(session);
      if (!file) return null;
      followed = { file, read: 0, carry: Buffer.alloc(0), log: new BoardLog() };
      this.followed.set(key, followed);
    }
    this.advance(
      followed,
      session.agent !== "claude" ? codexLine : subagent ? sideLine : claudeLine,
    );
    return followed;
  }

  private tail(session: Data): BoardLog | null {
    const id = session.provider_session_id;
    if (session.agent !== "claude" || !id) return null;
    let tail = this.tails.get(id);
    if (tail && !existsSync(tail.file)) {
      this.tails.delete(id);
      tail = undefined;
    }
    if (!tail) {
      const file = this.claudeFile(id);
      if (!file) return null;
      tail = {
        file,
        read: Math.max(0, statSync(file).size - (2 << 20)),
        carry: Buffer.alloc(0),
        log: new BoardLog(),
      };
      this.tails.set(id, tail);
    }
    this.advance(tail, claudeLine);
    return tail.log;
  }

  private linked(session: Data, step: string, alive: number | null) {
    const subagent = this.agents(session)?.ids.get(step);
    return subagent ? this.agent(session, subagent, alive) : null;
  }

  private agents(session: Data) {
    const kept = this.records?.get(session.provider_session_id);
    if (kept) return { dir: "", ids: kept.log.agents };
    const followed =
      this.followed.get(session.provider_session_id) ?? this.follow(session);
    if (session.agent !== "claude")
      return followed && { dir: "", ids: followed.log.agents };
    const main = followed?.file;
    if (!main) return null;
    const named = followed.log.agents;
    const dir = join(main.slice(0, -".jsonl".length), "subagents"),
      stamp = existsSync(dir) ? statSync(dir).mtimeMs : 0;
    let links = this.links.get(dir);
    if (links?.stamp !== stamp) {
      links = { stamp, ids: new Map() };
      for (const name of stamp ? readdirSync(dir) : [])
        if (name.endsWith(".meta.json"))
          try {
            links.ids.set(
              JSON.parse(readFileSync(join(dir, name), "utf8")).toolUseId,
              name.slice("agent-".length, -".meta.json".length),
            );
          } catch {
            links.stamp = -1;
          }
      this.links.set(dir, links);
    }
    return { dir, ids: new Map([...named, ...links.ids]) };
  }

  private agentFile(session: Data, subagent: string): string | null {
    const known = this.agents(session);
    if (!known || ![...known.ids.values()].includes(subagent)) return null;
    if (session.agent !== "claude") return this.codexFile(subagent);
    const file = join(known.dir, `agent-${subagent}.jsonl`);
    return existsSync(file) ? file : null;
  }

  private advance(
    followed: Followed,
    line: (log: BoardLog, entry: Data, at: Located) => void,
  ) {
    const size = statSync(followed.file).size;
    if (size < followed.read)
      Object.assign(followed, {
        read: 0,
        carry: Buffer.alloc(0),
        log: new BoardLog(),
      });
    const fd = openSync(followed.file, "r");
    try {
      while (followed.read < size) {
        const chunk = Buffer.alloc(Math.min(chunkSize, size - followed.read));
        const n = readSync(fd, chunk, 0, chunk.length, followed.read);
        const data = Buffer.concat([followed.carry, chunk.subarray(0, n)]),
          base = followed.read - followed.carry.length;
        followed.read += n;
        let start = 0;
        for (
          let end = data.indexOf(10);
          end !== -1;
          end = data.indexOf(10, start)
        ) {
          let entry: Data | null = null;
          try {
            entry = JSON.parse(data.subarray(start, end).toString("utf8"));
          } catch {}
          if (entry)
            line(followed.log, entry, {
              offset: base + start,
              length: end - start,
            });
          start = end + 1;
        }
        followed.carry = Buffer.from(data.subarray(start));
      }
    } finally {
      closeSync(fd);
    }
  }

  private claudeFile(id: string): string | null {
    if (Date.now() - (this.missing.get(id) ?? 0) < missingRecheck) return null;
    if (!existsSync(this.roots.claude)) return null;
    for (const dir of readdirSync(this.roots.claude)) {
      const file = join(this.roots.claude, dir, id + ".jsonl");
      if (existsSync(file)) return file;
    }
    this.missing.set(id, Date.now());
    return null;
  }

  private codexFile(id: string): string | null {
    for (const file of codexRollouts(this.roots.codex))
      if (file.endsWith(`-${id}.jsonl`)) return file;
    return null;
  }
}
