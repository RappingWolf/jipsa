import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { Data, fail } from "../contracts";
import { ActivityDetail } from "./shared";
import { BoardLog } from "./step-boards";
import { claudeHook } from "./claude";
import { codexNotice, codexTurns } from "./codex";

export interface ActivityRecord {
  log: BoardLog;
  details: Map<string, ActivityDetail>;
}
export interface ActivitySettings {
  days: number | null;
  capture: boolean;
}
const conversation = /^[\w-]+$/,
  day = 86400000,
  saveDelay = 10000;

export class ActivityRecords {
  private kept = new Map<string, ActivityRecord>();
  private unsaved = new Map<string, NodeJS.Timeout>();
  private current: ActivitySettings = { days: 30, capture: true };

  constructor(
    private dir: string,
    private settingsFile: string,
  ) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    try {
      const saved = JSON.parse(readFileSync(settingsFile, "utf8"));
      this.current = {
        days: saved.days === null ? null : Number(saved.days) || 30,
        capture: saved.capture !== false,
      };
    } catch {}
  }

  settings(): ActivitySettings {
    return this.current;
  }

  configure(input: Data): ActivitySettings {
    const days = input.days === null ? null : Number(input.days);
    if (days !== null && (!Number.isInteger(days) || days < 1))
      fail("기보 보관 기간은 1일 이상으로 쓰세요");
    this.current = { days, capture: input.capture !== false };
    writeFileSync(this.settingsFile, JSON.stringify(this.current), {
      mode: 0o600,
    });
    this.prune();
    return this.current;
  }

  get(key: string): ActivityRecord | null {
    const kept = this.kept.get(key);
    if (kept) return kept;
    if (!existsSync(this.file(key, ".json"))) return null;
    const record = { log: new BoardLog(), details: new Map() };
    record.log.restore(
      JSON.parse(readFileSync(this.file(key, ".json"), "utf8")),
    );
    if (existsSync(this.file(key, ".steps.jsonl")))
      for (const line of readFileSync(
        this.file(key, ".steps.jsonl"),
        "utf8",
      ).split("\n"))
        try {
          record.details.set(...(JSON.parse(line) as [string, ActivityDetail]));
        } catch {}
    this.kept.set(key, record);
    return record;
  }

  claude(event: Data) {
    const session = String(event.session_id ?? ""),
      agent = event.agent_id ? String(event.agent_id) : null,
      at = Date.now() / 1000;
    if (!conversation.test(session) || (agent && !conversation.test(agent)))
      return;
    const spawned: { task?: string } = {};
    if (event.hook_event_name === "SubagentStart" && agent)
      this.change(session, ({ log }) => {
        const steps = log.boards
            .flatMap((board) => board.steps)
            .filter((s) => s.kind === "agent"),
          open = steps.filter((s) => s.ended === null && !log.agents.has(s.id)),
          step =
            steps.find((s) => log.agents.get(s.id) === agent) ??
            open.find((s) =>
              s.note?.startsWith(String(event.agent_type) + " · "),
            ) ??
            open[0];
        if (!step) return;
        log.agents.set(step.id, agent);
        spawned.task = step.prompt ?? step.note ?? step.title;
      });
    const key = agent ? `${session}/${agent}` : session;
    this.change(key, (record) => {
      if (spawned.task && !record.log.boards.length)
        record.log.ask(spawned.task, at);
      const shown = claudeHook(record.log, event, at);
      if (shown) this.detail(key, record, event.tool_use_id, shown);
    });
  }

  idle(session: string) {
    this.change(session, ({ log }) => {
      const board = log.boards.at(-1);
      if (board && board.answered === null && !board.steps.length)
        log.answer(Date.now() / 1000, null);
    });
  }

  codex(message: Data) {
    const thread = String(message.params?.threadId ?? "");
    if (!conversation.test(thread)) return;
    this.change(thread, (record) => {
      for (const [step, shown] of codexNotice(record.log, message))
        this.detail(thread, record, step, shown);
    });
  }

  backfill(thread: string, turns: Data[]) {
    this.change(
      thread,
      (record) => {
        for (const [step, shown] of codexTurns(record.log, turns))
          this.detail(thread, record, step, shown);
      },
      false,
    );
  }

  move(from: string, to: string) {
    this.flush();
    const old = encodeURIComponent(from),
      next = encodeURIComponent(to);
    for (const name of readdirSync(this.dir))
      if (name.startsWith(old + ".") || name.startsWith(old + "%2F")) {
        const target = join(this.dir, next + name.slice(old.length));
        if (!existsSync(target)) renameSync(join(this.dir, name), target);
      }
    for (const key of [...this.kept.keys()])
      if (key === from || key.startsWith(from + "/")) {
        const moved = to + key.slice(from.length);
        if (!this.kept.has(moved)) this.kept.set(moved, this.kept.get(key)!);
        this.kept.delete(key);
      }
  }

  forget(id: string) {
    const old = encodeURIComponent(id);
    for (const name of readdirSync(this.dir))
      if (name.startsWith(old + ".") || name.startsWith(old + "%2F"))
        rmSync(join(this.dir, name), { force: true });
    for (const key of [...this.kept.keys()])
      if (key === id || key.startsWith(id + "/")) {
        this.kept.delete(key);
        this.settled(key);
      }
  }

  flush() {
    for (const key of [...this.unsaved.keys()]) this.save(key);
  }

  private save(key: string) {
    this.settled(key);
    const file = this.file(key, ".json");
    writeFileSync(
      file + ".tmp",
      JSON.stringify(this.kept.get(key)!.log.snapshot()),
      { mode: 0o600 },
    );
    renameSync(file + ".tmp", file);
  }

  private settled(key: string) {
    clearTimeout(this.unsaved.get(key));
    this.unsaved.delete(key);
  }

  prune(now = Date.now()) {
    if (this.current.days === null) return;
    for (const name of readdirSync(this.dir)) {
      const file = join(this.dir, name);
      if (statSync(file).mtimeMs >= now - this.current.days * day) continue;
      rmSync(file, { force: true });
      const key = decodeURIComponent(name.replace(/(\.steps)?\.json(l)?$/, ""));
      this.kept.delete(key);
      this.settled(key);
    }
  }

  private change(
    key: string,
    apply: (record: ActivityRecord) => void,
    live = true,
  ) {
    if (live && !this.current.capture) return;
    let record = this.get(key);
    if (!record)
      this.kept.set(
        key,
        (record = { log: new BoardLog(), details: new Map() }),
      );
    apply(record);
    if (!this.current.capture) return;
    if (!this.unsaved.has(key))
      this.unsaved.set(
        key,
        setTimeout(() => this.save(key), saveDelay).unref(),
      );
  }

  private detail(
    key: string,
    record: ActivityRecord,
    step: string,
    shown: ActivityDetail,
  ) {
    record.details.set(step, shown);
    if (this.current.capture)
      appendFileSync(
        this.file(key, ".steps.jsonl"),
        JSON.stringify([step, shown]) + "\n",
        { mode: 0o600 },
      );
  }

  private file(key: string, suffix: string) {
    return join(this.dir, encodeURIComponent(key) + suffix);
  }
}
