import { randomUUID } from "node:crypto";
import { existsSync, realpathSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  Data,
  required,
  fail,
  expectVersion,
  firstMessageMaxLength,
  isPlainText,
} from "../contracts";
import { handoffPrompt, handoffSourceId } from "./handoff";
import {
  conversationTitle,
  renameConversation,
  sessionMarks,
} from "../conversations";
import {
  agents,
  conversationId,
  isAgent,
  permissions,
  type Agent,
} from "../agents/shared";
import { ActivitySource, Repository, Runtime } from "./ports";
import { memoImages } from "./memo-images";
import { Subagents } from "./subagents";
import { dataPaths } from "./data-paths";

export function changeConversationId(
  repo: Repository,
  activity: Pick<ActivitySource, "moved"> | undefined,
  session: Data,
  id: string | null,
) {
  if (session.provider_session_id && id)
    activity?.moved(session.provider_session_id, id);
  repo.update("sessions", { id: session.id }, { provider_session_id: id });
}
export function conversationUsing(repo: Repository, agent: string, id: string) {
  return repo
    .rows("sessions", { agent })
    .find((s) => s.provider_session_id?.toLowerCase() === id.toLowerCase());
}
export class Conversations extends Subagents {
  lastFolder(): string {
    return (
      this.repo
        .rows("sessions")
        .sort((a, b) => b.updated_at - a.updated_at)
        .find((s) => existsSync(s.cwd))?.cwd ?? ""
    );
  }
  protected initialPrompt(data: Data): string | null {
    const workId = data.work_id ? required(data, "work_id") : null;
    const base = workId
      ? this.prompt(workId, data.language, data.handoff !== undefined)
      : null;
    let generated = base;
    if (data.handoff !== undefined) {
      const source = this.session(handoffSourceId(data.handoff));
      generated = handoffPrompt(
        base,
        data.handoff,
        source,
        workId,
        data.language,
      );
    }
    if (data.first_message === undefined) return generated;
    if (
      typeof data.first_message !== "string" ||
      data.first_message.length > firstMessageMaxLength ||
      !isPlainText(data.first_message)
    )
      fail(
        `첫 메시지는 제어문자 없이 ${firstMessageMaxLength.toLocaleString("en-US")}자까지 입력하세요`,
      );
    return data.first_message || null;
  }
  protected alive(session: Data): number | null {
    return this.runtime?.status(session.id) === "running"
      ? (this.runtime.startedAt?.(session.id) ?? null)
      : null;
  }
  private continued(session: Data): Data {
    const id = this.activity?.continued(session);
    if (
      !id ||
      conversationUsing(this.repo, session.agent, id) ||
      this.activity?.unstarted({ ...session, provider_session_id: id })
    )
      return session;
    changeConversationId(this.repo, this.activity, session, id);
    return { ...session, provider_session_id: id };
  }
  session(id: string): Data {
    return (
      this.repo.rows("sessions", { id })[0] ?? fail("대화를 찾을 수 없습니다")
    );
  }
  protected linkSession(id: string, version: unknown, workId: string) {
    if (this.session(id).work_id)
      fail(
        "이미 업무에 연결된 대화입니다. 다른 업무로 옮기려면 대화를 종료한 뒤 그 업무의 기존 대화 연결을 쓰세요",
      );
    this.moveSession(id, version, workId);
  }
  newSession(now: number, fields: Data) {
    const session = {
      id: randomUUID().replaceAll("-", ""),
      version: 1,
      model: null,
      effort: null,
      title: null,
      hidden: 0,
      mark: "normal",
      last_used_at: null,
      created: now,
      updated_at: now,
      provider_session_id: null,
      launched_at: null,
      initial_prompt: null,
      ...fields,
    };
    this.repo.insert("sessions", session);
    return session;
  }
  recordMove(
    session_id: string,
    from_work_id: string,
    to_work_id: string | null,
    moved_at: number,
    continued_as: string | null = null,
  ) {
    this.repo.insert("session_moves", {
      session_id,
      from_work_id,
      to_work_id,
      moved_at,
      continued_as,
    });
  }
  moveSession(id: string, version: unknown, workId: string | null) {
    return this.repo.transaction(() => {
      const latest = this.session(id),
        now = Date.now() / 1000;
      expectVersion(latest.version, version);
      const work = workId === null ? null : this.work(workId);
      if ((latest.work_id || null) === (work?.id ?? null))
        fail(work ? "이미 이 업무의 대화입니다" : "업무가 없는 대화입니다");
      this.repo.update(
        "sessions",
        { id },
        {
          work_id: work?.id ?? null,
          version: latest.version + 1,
          updated_at: now,
        },
      );
      if (latest.work_id)
        this.recordMove(id, latest.work_id, work?.id ?? null, now);
      this.runtime?.linkWork?.(id, work?.id ?? null);
      return this.session(id);
    });
  }
  movesFrom(work: string) {
    return this.repo
      .rows("session_moves", { from_work_id: work })
      .sort((a, b) => a.moved_at - b.moved_at)
      .map((move) => ({
        conversation: this.session(move.session_id).title || move.session_id,
        to: move.to_work_id ? this.work(move.to_work_id).title : null,
        moved_at: move.moved_at,
        ...(move.continued_as ? { continued: true } : {}),
      }));
  }
  newWork(title: unknown, brief: unknown, session: string) {
    return this.repo.transaction(() => {
      const work = this.createWork({ title, brief, references: [] }),
        current = session
          ? this.repo.rows("sessions", { id: session })[0]
          : undefined,
        linked = !!current && !current.work_id;
      if (linked) this.linkSession(session, current.version, work.id);
      return { work_id: work.id, title: work.title, linked };
    });
  }
  connectSession(id: string, identity: Data): Data {
    return this.repo.transaction(() => {
      const current = this.session(id),
        now = Date.now() / 1000;
      let session = conversationUsing(this.repo, current.agent, identity.id);
      if (!session && !current.provider_session_id) {
        changeConversationId(this.repo, this.activity, current, identity.id);
        session = this.session(id);
      }
      if (!session)
        session = this.newSession(now, {
          agent: current.agent,
          cwd: identity.cwd || current.cwd,
          title: identity.title || null,
          provider_session_id: identity.id,
          launched_at: now,
          work_id: current.work_id,
        });
      if (identity.foreground) {
        this.repo.update(
          "sessions",
          { id: session.id },
          {
            hidden: 0,
            updated_at: now,
            last_used_at: now,
          },
        );
      }
      return this.session(session.id);
    });
  }
  markSession(data: Data) {
    const s = this.session(required(data, "session"));
    if (!sessionMarks.includes(data.mark))
      fail("대화 표시: " + sessionMarks.join(", "));
    this.repo.update("sessions", { id: s.id }, { mark: data.mark });
    return { session: this.session(s.id) };
  }
  renameSession(data: Data) {
    const s = this.session(required(data, "session"));
    return this.repo.transaction(() => {
      const latest = this.session(s.id);
      this.repo.update(
        "sessions",
        { id: s.id },
        renameConversation(
          { id: s.id, version: latest.version, title: latest.title },
          {
            session: s.id,
            session_version: data.session_version,
            title: data.title,
          },
          Date.now() / 1000,
        ),
      );
      return { session: this.session(s.id) };
    });
  }
  protected forgetFiles(sessions: Data[], memos: Data[], dataDir: string) {
    for (const memo of memos) memoImages(dataDir).clear(memo.id);
    for (const s of sessions) {
      rmSync(join(dataPaths(dataDir).attachments, s.id), {
        recursive: true,
        force: true,
      });
      if (s.provider_session_id) this.activity?.forget(s.provider_session_id);
    }
  }
  deleteSession(id: string, dataDir: string) {
    const s = this.session(id);
    if (this.runtime?.status(id) === "running")
      fail("대화를 종료한 뒤 지울 수 있습니다");
    const memos = this.repo.rows("memos", { session_id: id });
    this.repo.transaction(() => {
      this.repo.forget(["session_id", "session"], id);
      this.repo.delete("sessions", { id });
    });
    this.forgetFiles([s], memos, dataDir);
    return { id, deleted: true };
  }
  protected sessions(): Data[] {
    return this.repo
      .rows("sessions")
      .sort(
        (a, b) =>
          Number(a.mark === "unneeded") - Number(b.mark === "unneeded") ||
          (this.runtime?.lastUsedAt?.(b.id) ?? b.last_used_at ?? b.updated_at) -
            (this.runtime?.lastUsedAt?.(a.id) ??
              a.last_used_at ??
              a.updated_at) ||
          a.id.localeCompare(b.id),
      )
      .map((row) => {
        const runtime = this.runtime?.status(row.id) ?? "not_running",
          s = runtime === "running" ? this.continued(row) : row;
        if (runtime === "running")
          this.runtime?.linkWork?.(row.id, row.work_id || null);
        return {
          ...s,
          runtime,
          last_used_at: this.runtime?.lastUsedAt?.(s.id) ?? s.last_used_at,
          terminal_id: this.runtime?.terminalId?.(s.id) ?? null,
          runtime_error: this.runtime?.error?.(s.id) ?? null,
          activity:
            runtime === "running"
              ? this.shownAgents(
                  s.id,
                  this.activity?.summary(s, this.alive(s)) ?? null,
                )
              : null,
        };
      });
  }
  protected addSession(data: Data, attaching: boolean): Data {
    return this.repo.transaction(() => {
      if (!isAgent(data.agent)) fail("codex, claude 또는 터미널을 선택하세요");
      const workId = data.work_id ? required(data, "work_id") : null;
      let providerId: string | null = null;
      if (attaching) {
        this.work(workId || fail("연결할 업무가 필요합니다"));
        providerId = required(data, "provider_session_id").toLowerCase();
        if (!conversationId.test(providerId))
          fail("올바른 CLI 세션 ID(UUID)를 입력하세요");
        const existing = conversationUsing(this.repo, data.agent, providerId);
        if (existing) {
          if (existing.work_id !== workId) {
            if (this.runtime?.status(existing.id) === "running")
              fail("실행 중인 대화를 종료한 뒤 업무를 변경하세요");
            expectVersion(existing.version, data.session_version);
            if ((existing.work_id ?? null) !== data.previous_work_id)
              fail("연결된 업무가 변경되었습니다. 다시 확인하세요", "CONFLICT");
          }
          if (existing.work_id !== workId || existing.hidden)
            this.repo.update(
              "sessions",
              { id: existing.id },
              {
                work_id: workId,
                hidden: 0,
                version: existing.version + 1,
                updated_at: Date.now() / 1000,
              },
            );
          return { session: this.session(existing.id) };
        }
        if (data.session_version !== undefined)
          fail("대화가 변경되었습니다. 다시 확인하세요", "CONFLICT");
      }
      const given = required(data, "cwd");
      let cwd: string;
      try {
        cwd = realpathSync(given);
      } catch {
        fail("작업 폴더가 아닙니다");
      }
      if (!statSync(cwd).isDirectory()) fail("작업 폴더가 아닙니다");
      const model =
        attaching || data.model == null ? null : required(data, "model");
      const effort =
        attaching || data.effort == null ? null : required(data, "effort");
      if (model && !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,199}$/.test(model))
        fail("잘못된 모델입니다");
      if (effort && (!model || !/^[a-z]{1,20}$/.test(effort)))
        fail("잘못된 effort입니다");
      const session = this.newSession(Date.now() / 1000, {
        agent: data.agent,
        cwd,
        model,
        effort,
        title: data.title === undefined ? null : conversationTitle(data.title),
        provider_session_id: providerId,
        work_id: workId,
        initial_prompt:
          attaching || !agents[data.agent as Agent].cli
            ? null
            : this.initialPrompt(data),
      });
      return { session };
    });
  }
  protected async launch(
    s: Data,
    runtime: Runtime,
    data: Data,
    resume: boolean,
  ): Promise<Data> {
    const permission = data.permission || null;
    if (permission && !permissions[s.agent]?.includes(permission))
      fail("잘못된 권한입니다");
    const current = { ...this.continued(s), permission };
    await runtime.launch(
      resume
        ? { ...current, resume_effort: this.activity?.effort(current) ?? null }
        : current,
      resume,
      data,
    );
    const [guided] = this.repo.rows("session_guides", { session_id: s.id }),
      work = s.work_id ?? null;
    if (guided)
      this.repo.update(
        "session_guides",
        { session_id: s.id },
        { work_id: work },
      );
    else
      this.repo.insert("session_guides", { session_id: s.id, work_id: work });
    return {
      session: {
        ...this.session(s.id),
        terminal_id: runtime.terminalId?.(s.id) ?? null,
      },
      moved: !!guided && !!work && guided.work_id !== work,
    };
  }
}
