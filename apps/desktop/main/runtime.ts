import { execFile } from "node:child_process";
import { rm } from "node:fs/promises";
import { delimiter } from "node:path";
import { randomUUID } from "node:crypto";
import { Repository, Runtime } from "../../../packages/application/ports";
import {
  Workspace,
  changeConversationId,
  workContext,
  workGuide,
} from "../../../packages/application";
import { Data, fail } from "../../../packages/contracts";
import { defaultTerminalSize } from "../../../packages/terminal/shared";
import { startedBefore } from "../../../packages/agents/shared";
import {
  TerminalSession,
  interactiveEnvironment,
} from "../../../packages/terminal";
import {
  agents,
  type Agent,
  executable,
  launchCommand,
  toolPath,
  launchArguments,
  requireResumable,
  codexBridge,
  claudeBridge,
  claudeIdle,
  claudeJob,
  claudeHeldJob,
  claudeStop,
  claudeScreen,
  IdentityBridge,
  ProviderIdentity,
} from "../../../packages/agents";

export const backgroundTimes = {
  checks: [1500, 2500, 6000, 20000],
  notice: 2000,
};
type Entry = {
  id: string;
  session: string;
  terminal?: TerminalSession;
  bridge?: IdentityBridge;
  screen?: ReturnType<typeof claudeScreen>;
  job: string | null;
  pointer: string | null;
  ending: boolean;
  reported: boolean;
  head: string;
  error: string | null;
  lastUsed: number;
  savedUse: number;
  started: number;
  documentWork: string | null;
  documentContextChanged: boolean;
};
export class AgentRuntime implements Runtime {
  private terminals = new Map<string, Entry>();
  private launching = new Set<string>();
  closing = false;
  constructor(
    private repo: Repository,
    private changed: () => void = () => {},
    private documentDirectory?: (
      runtime: string,
      work: string | null,
      changed: boolean,
      session: string,
    ) => string,
    private activity?: {
      claude(event: Data): void;
      idle(session: string): void;
      codex(message: Data): void;
      capture(): boolean;
      continued(session: Data): string | null;
      unstarted(session: Data): string | null;
      moved(from: string, to: string): void;
    },
    private idleCompaction: () => boolean = () => true,
    private dataDirectory?: string,
    private endBackground: (session: Data) => Promise<boolean> = async () =>
      false,
  ) {}
  private row(entry: Entry) {
    return this.repo.rows("sessions", { id: entry.session })[0];
  }
  private stopJob(job: string, cwd: string) {
    const [file, args] = launchCommand(executable("claude"), claudeStop(job)),
      env = interactiveEnvironment(process.env);
    env.PATH = toolPath(env.PATH).join(delimiter);
    return new Promise<void>((resolve) =>
      execFile(file, args, { cwd, env, timeout: 10000 }, () => resolve()),
    );
  }
  private async endJob(entry: Entry) {
    const job = entry.job;
    entry.job = null;
    if (job) await this.stopJob(job, this.row(entry).cwd);
  }
  private follow(entry: Entry, identity: Data) {
    changeConversationId(
      this.repo,
      this.activity,
      this.row(entry),
      identity.id,
    );
    entry.job = claudeJob(identity.id);
    return new Workspace(this.repo).connectSession(entry.session, identity);
  }
  private async left(entry: Entry) {
    const row = this.row(entry);
    if (!row || row.agent !== "claude") return;
    if (!entry.job) {
      let next = this.activity?.continued(row) ?? null;
      if (!next || next === entry.pointer) {
        await new Promise((resolve) =>
          setTimeout(resolve, backgroundTimes.checks[0]),
        );
        next = this.activity?.continued(row) ?? null;
      }
      if (
        next &&
        next !== entry.pointer &&
        !this.repo.rows("sessions", {
          agent: "claude",
          provider_session_id: next,
        })[0]
      )
        this.follow(entry, { id: next, source: "fork", foreground: false });
    }
    if (entry.job) {
      await this.endJob(entry);
      new Workspace(this.repo).jipsaNotice(entry.session, "closed");
      this.changed();
      return;
    }
    const held = claudeHeldJob(entry.head);
    if (held && (await this.endBackground(row)))
      await this.stopJob(held, row.cwd);
  }
  private entry(id: string) {
    return (
      this.terminals.get(id) ??
      [...this.terminals.values()].find((entry) => entry.session === id)
    );
  }
  count() {
    return (
      [...this.terminals.values()].filter(
        (e) => e.terminal && !e.terminal.exited,
      ).length + this.launching.size
    );
  }
  status(id: string) {
    if (this.launching.has(id)) return "running";
    const t = this.entry(id)?.terminal;
    return t ? (t.exited ? "exited" : "running") : "not_running";
  }
  terminalId(id: string) {
    return this.entry(id)?.id ?? null;
  }
  lastUsedAt(id: string) {
    return this.entry(id)?.lastUsed ?? null;
  }
  startedAt(id: string) {
    return this.entry(id)?.started ?? null;
  }
  private saveUse(entry: Entry) {
    if (entry.lastUsed <= entry.savedUse) return;
    this.repo.update(
      "sessions",
      { id: entry.session },
      { last_used_at: entry.lastUsed },
    );
    entry.savedUse = entry.lastUsed;
  }
  linkWork(id: string, work: string | null) {
    const entry = this.entry(id);
    if (
      !entry ||
      entry.terminal?.exited ||
      entry.documentWork === work ||
      entry.documentContextChanged
    )
      return;
    entry.documentWork = work;
    this.documentDirectory?.(entry.id, work, false, entry.session);
  }
  error(id: string) {
    return this.entry(id)?.error ?? null;
  }
  async launch(session: Data, resume: boolean, size: Data) {
    if (this.closing) fail("앱 종료 중에는 대화를 시작할 수 없습니다");
    if (this.status(session.id) === "running")
      fail("이미 실행 중인 대화입니다");
    if (!resume && startedBefore(session)) fail("기존 세션 재개를 사용하세요");
    if (resume) requireResumable(session);
    this.launching.add(session.id);
    const old = this.entry(session.id);
    if (old) {
      await old.bridge?.close();
      this.terminals.delete(old.id);
    }
    const entry: Entry = {
      id: randomUUID(),
      session: session.id,
      error: null,
      lastUsed: Date.now() / 1000,
      savedUse: 0,
      started: Date.now() / 1000,
      documentWork: session.work_id || null,
      documentContextChanged: false,
      job: null,
      pointer: null,
      ending: false,
      reported: false,
      head: "",
    };
    this.terminals.set(entry.id, entry);
    const changed = (
      identity: ProviderIdentity,
      waits = backgroundTimes.checks.length,
    ) => {
      if (this.closing) return;
      const existing = this.repo.rows("sessions", {
        agent: session.agent,
        provider_session_id: identity.id,
      })[0];
      const copy =
          identity.source === "fork" && !identity.foreground && !existing,
        moved =
          copy && this.activity?.continued(this.row(entry)) === identity.id;
      if (copy && !moved && waits) {
        setTimeout(
          () => changed(identity, waits - 1),
          backgroundTimes.checks[backgroundTimes.checks.length - waits],
        ).unref();
        return;
      }
      if (entry.terminal?.exited) {
        if (moved) {
          this.follow(entry, identity);
          void this.left(entry);
        }
        return;
      }
      if (moved) {
        this.follow(entry, identity);
        setTimeout(() => {
          if (entry.terminal?.exited) return;
          new Workspace(this.repo).jipsaNotice(entry.session, "moved");
          this.changed();
        }, backgroundTimes.notice).unref();
        this.changed();
        return;
      }
      if (
        identity.foreground &&
        existing &&
        existing.id !== entry.session &&
        this.status(existing.id) === "running"
      )
        fail("이 대화는 다른 Jipsa 터미널에서 실행 중입니다");
      if (identity.foreground) this.saveUse(entry);
      entry.reported = true;
      const connected = new Workspace(this.repo).connectSession(
        entry.session,
        identity,
      );
      if (identity.foreground) {
        const previous = this.entry(connected.id);
        if (previous && previous !== entry) {
          void previous.bridge?.close();
          this.terminals.delete(previous.id);
        }
        const own =
          this.repo.rows("sessions", { id: entry.session })[0]?.work_id || null;
        entry.documentContextChanged ||= (connected.work_id || null) !== own;
        if (!entry.documentContextChanged) entry.documentWork = own;
        this.documentDirectory?.(
          entry.id,
          entry.documentWork,
          entry.documentContextChanged,
          connected.id,
        );
        entry.session = connected.id;
        entry.lastUsed = connected.last_used_at;
        entry.savedUse = connected.last_used_at;
      }
      this.changed();
      if (
        connected.work_id &&
        (identity.source === "clear" ||
          identity.source === "compact" ||
          (identity.source === "startup" && !resume && !session.initial_prompt))
      )
        return workContext(
          new Workspace(this.repo).work(connected.work_id).title,
        );
    };
    const failed = (error: Error) => {
      entry.error = error.message;
      this.changed();
      void entry.terminal?.stop().catch(() => {});
    };
    try {
      if (session.agent === "claude" && !session.provider_session_id)
        session.provider_session_id = randomUUID();
      if (session.agent === "claude" && resume) {
        const before = this.activity?.unstarted(session);
        if (
          before &&
          !this.repo.rows("sessions", {
            agent: "claude",
            provider_session_id: before,
          })[0]
        ) {
          changeConversationId(this.repo, this.activity, session, before);
          session = { ...session, provider_session_id: before };
        }
        entry.pointer = this.activity?.continued(session) ?? null;
      }
      const binary = executable(session.agent);
      const env = interactiveEnvironment(process.env);
      const commands = this.documentDirectory?.(
        entry.id,
        session.work_id || null,
        false,
        session.id,
      );
      env.PATH = [commands, ...toolPath(env.PATH)]
        .filter(Boolean)
        .join(delimiter);
      const live = this.activity?.capture() ? this.activity : undefined;
      entry.bridge =
        session.agent === "codex"
          ? await codexBridge(
              binary,
              session.cwd,
              env,
              changed,
              failed,
              live && ((message) => live.codex(message)),
              () => {
                const work = this.repo.rows("sessions", {
                  id: entry.session,
                })[0]?.work_id;
                return work
                  ? workContext(new Workspace(this.repo).work(work).title)
                  : undefined;
              },
              this.dataDirectory,
              session.permission,
            )
          : session.agent === "claude"
            ? await claudeBridge(
                session.provider_session_id,
                changed,
                failed,
                live && ((event) => live.claude(event)),
                this.idleCompaction(),
              )
            : undefined;
      if (this.closing) fail("앱 종료 중에는 대화를 시작할 수 없습니다");
      const [file, args] = launchCommand(binary, [
        ...(entry.bridge?.args ?? []),
        ...launchArguments(
          !resume &&
            session.work_id &&
            session.initial_prompt &&
            session.agent === "claude"
            ? {
                ...session,
                initial_prompt: session.initial_prompt + "\n\n" + workGuide(),
              }
            : session,
          resume,
        ),
      ]);
      entry.terminal = new TerminalSession(
        file,
        args,
        session.cwd,
        { ...env, ...entry.bridge?.env },
        size.cols ?? defaultTerminalSize.cols,
        size.rows ?? defaultTerminalSize.rows,
        size.colors ?? {},
      );
      if (session.agent === "claude") {
        const screen = claudeScreen({
          write: (text) => entry.terminal?.input(text),
          leave: () => void this.stop(entry.session).catch(() => {}),
          stray: () =>
            void this.stop(entry.session)
              .then(() => {
                new Workspace(this.repo).jipsaNotice(entry.session, "strayed");
                this.changed();
              })
              .catch(() => {}),
          background: () => !!entry.job,
        });
        entry.screen = screen;
        entry.terminal.process.onData((text) => {
          if (entry.head.length < 4000) entry.head += text;
          screen.output(text);
        });
      }
      if (live && session.agent === "claude")
        entry.terminal.process.onData(
          claudeIdle(() => {
            if (this.closing) return;
            const id = this.repo.rows("sessions", { id: entry.session })[0]
              ?.provider_session_id;
            if (id) live.idle(id);
          }),
        );
      entry.terminal.process.onExit(({ exitCode }) => {
        if (commands)
          void rm(commands, { recursive: true, force: true }).catch(() => {});
        this.saveUse(entry);
        if (
          session.agent === "claude" &&
          !resume &&
          !entry.reported &&
          !entry.ending &&
          exitCode
        )
          changeConversationId(this.repo, this.activity, session, null);
        entry.screen?.close();
        void entry.bridge?.close();
        this.changed();
        if (!entry.ending) void this.left(entry);
      });
      this.repo.update(
        "sessions",
        { id: session.id },
        {
          provider_session_id: session.provider_session_id ?? null,
          launched_at: agents[session.agent as Agent].cli
            ? (session.launched_at ?? Date.now() / 1000)
            : null,
          updated_at: Date.now() / 1000,
          last_used_at: entry.lastUsed,
        },
      );
    } catch (error) {
      await entry.terminal?.stop().catch(() => {});
      await entry.bridge?.close();
      this.terminals.delete(entry.id);
      throw error;
    } finally {
      this.launching.delete(session.id);
    }
  }
  private terminal(id: string) {
    return this.entry(id)?.terminal ?? fail("실행 중인 터미널이 없습니다");
  }
  input(id: string, text: string) {
    const screen = this.entry(id)?.screen,
      passed = screen ? screen.input(text) : text;
    if (passed !== null) this.terminal(id).input(passed);
    if (text.length) {
      const entry = this.entry(id)!;
      entry.lastUsed = Date.now() / 1000;
      if (entry.lastUsed - entry.savedUse >= 30) this.saveUse(entry);
    }
  }
  resize(id: string, cols: number, rows: number) {
    this.terminal(id).resize(cols, rows);
  }
  output(id: string, cursor: number) {
    return this.terminal(id).output(cursor);
  }
  async stop(id: string) {
    const entry = this.entry(id);
    if (!entry?.terminal) fail("실행 중인 터미널이 없습니다");
    entry.ending = true;
    await entry.terminal.stop();
    this.saveUse(entry);
    await entry.bridge?.close();
    await this.endJob(entry);
  }
  async shutdown() {
    this.closing = true;
    const failed = (
      await Promise.allSettled(
        [...this.terminals.keys()].map((id) => this.stop(id)),
      )
    ).find((r) => r.status === "rejected");
    if (failed) throw failed.reason;
  }
}
