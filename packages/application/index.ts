import { validateMacroText } from "./macros";
import { handoffPrompt, handoffSourceId } from "./handoff";
import { randomUUID } from "node:crypto";
import { realpathSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  Data,
  bracketedPaste,
  required,
  validateRequest,
  fail,
  expectVersion,
  conversationId,
  isOneLine,
  isPlainText,
  noteColors,
  noticeKeepDays,
  noticeMaxCounts,
  type Request,
} from "../contracts";
import { workGuide } from "./guide";
import {
  conversationTitle,
  renameConversation,
  sessionMarks,
} from "../conversations";
import {
  Reference,
  workBrief,
  workInput,
  workPrompt,
  workReferences,
  workTickets,
  workTitle,
  workStatuses,
  workStatusNames,
  type WorkStatus,
} from "../works";
import {
  memoBlank,
  memoInput,
  memoStatuses,
  type Memo,
  type MemoAuthor,
  type MemoStatus,
} from "../memos";
import { agents, isAgent, permissions, type Agent } from "../agents/shared";
import { WorkTask, taskCount } from "../tasks";
import { ActivitySource, ActivitySummary, Repository, Runtime } from "./ports";
import { memoImages } from "./memo-images";
import { forgetUnusedDeployParts } from "./deploys";

type Handler = (data: Data) => Data | Promise<Data>;
export type WorkspaceRequest = keyof Workspace["handlers"];
export const jipsaNotices = {
  moved:
    "Claude가 이 대화를 백그라운드 세션으로 옮겼습니다. 그대로 쓰면 되고, 대화를 끝내면 같이 끝납니다.",
  closed:
    "Jipsa에서는 대화를 백그라운드로 보낼 수 없어 닫았습니다. 다시 열면 이어집니다.",
  strayed:
    "다른 Claude 대화가 열려서 화면을 닫았습니다. 대화를 다시 열어 주세요.",
};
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
export class Workspace {
  constructor(
    private repo: Repository,
    private runtime?: Runtime,
    private activity?: ActivitySource,
  ) {}
  work(id: string): Data {
    return (
      this.repo.rows("works", { id })[0] ?? fail("업무를 찾을 수 없습니다")
    );
  }
  notes(): Memo[] {
    return (this.repo.rows("memos") as Memo[]).sort(
      (a, b) =>
        (a.position ?? Infinity) - (b.position ?? Infinity) ||
        b.updated_at - a.updated_at ||
        a.id.localeCompare(b.id),
    );
  }
  setWorkStatus(id: string, status: unknown, version?: unknown) {
    if (!workStatuses.includes(status as WorkStatus))
      fail(
        "업무 상태: " +
          workStatuses.map((s) => `${s}(${workStatusNames[s]})`).join(", "),
      );
    return this.repo.transaction(() => {
      const work = this.work(id);
      if (version !== undefined) expectVersion(work.version, version, "업무");
      this.repo.update("works", { id }, { status, version: work.version + 1 });
      return { status };
    });
  }
  setWorkBrief(id: string, brief: unknown) {
    const text = workBrief({ brief });
    return this.repo.transaction(() => {
      const work = this.work(id);
      this.repo.update(
        "works",
        { id },
        { brief: text, version: work.version + 1 },
      );
      return { brief: text };
    });
  }
  linkTicket(id: string, key: unknown) {
    return {
      tickets: workTickets(
        this.addReference(id, { kind: "ticket", value: key }).references,
      ),
    };
  }
  addReference(id: string, input: unknown) {
    return this.repo.transaction(() => {
      const work = this.work(id),
        references: Reference[] = JSON.parse(work.references_json),
        [reference] = workReferences([input]);
      if (
        !references.some(
          (r) => r.kind === reference.kind && r.value === reference.value,
        )
      ) {
        references.push(reference);
        this.repo.update(
          "works",
          { id },
          {
            references_json: JSON.stringify(workReferences(references)),
            version: work.version + 1,
          },
        );
      }
      return { references };
    });
  }
  removeReference(id: string, input: Data) {
    return this.repo.transaction(() => {
      const work = this.work(id),
        references: Reference[] = JSON.parse(work.references_json),
        kept = references.filter(
          (r) => r.kind !== input?.kind || r.value !== input?.value,
        );
      if (kept.length < references.length)
        this.repo.update(
          "works",
          { id },
          { references_json: JSON.stringify(kept), version: work.version + 1 },
        );
      return { references: kept };
    });
  }
  private prompt(id: string, language: unknown, continuation = false): string {
    const work = this.work(id);
    return workPrompt(
      { ...work, references: work.references_json },
      language,
      continuation,
      this.repo.rows("work_tasks", { work_id: id }).length > 0,
    );
  }
  private initialPrompt(data: Data): string | null {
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
      data.first_message.length > 64000 ||
      !isPlainText(data.first_message)
    )
      fail("첫 메시지는 제어문자 없이 64,000자까지 입력하세요");
    return data.first_message || null;
  }
  private shown = new Map<string, string>();
  private shownAgents(session: string, summary: ActivitySummary | null) {
    const agents = JSON.stringify(
      (summary?.agents ?? [])
        .filter((agent) => agent.state === "working")
        .map(({ id, name, started, last }) => ({ id, name, started, last })),
    );
    if (this.shown.get(session) !== agents) {
      this.shown.set(session, agents);
      const updated_at = Date.now() / 1000;
      if (this.repo.rows("session_agents", { session_id: session }).length)
        this.repo.update(
          "session_agents",
          { session_id: session },
          { agents, updated_at },
        );
      else
        this.repo.insert("session_agents", {
          session_id: session,
          agents,
          updated_at,
        });
    }
    return summary;
  }
  agentEnds(session: string): Record<string, number> {
    const [row] = this.repo.rows("session_agents", { session_id: session });
    return row ? JSON.parse(row.ended) : {};
  }
  runningAgents(session: string): Data[] {
    const [row] = this.repo.rows("session_agents", { session_id: session });
    const ended = this.agentEnds(session);
    return row
      ? JSON.parse(row.agents).filter((agent: Data) => !(agent.id in ended))
      : [];
  }
  endAgent(session: string, name: string) {
    const found = this.runningAgents(session).filter(
      (agent) => agent.id === name || agent.name === name,
    );
    if (found.length !== 1)
      fail(
        found.length
          ? "이름이 같은 서브에이전트가 여럿입니다. ID로 적으세요: " +
              found.map((agent) => agent.id).join(", ")
          : `실행 중으로 보이는 서브에이전트에 ${name}이(가) 없습니다. jipsa agent list로 확인하세요`,
      );
    this.repo.update(
      "session_agents",
      { session_id: session },
      {
        ended: JSON.stringify({
          ...this.agentEnds(session),
          [found[0].id]: Date.now() / 1000,
        }),
      },
    );
    return { ended: found[0].id, name: found[0].name };
  }
  private alive(session: Data): number | null {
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
  createWork(data: Data): Data {
    const input = workInput(data);
    const work = {
      id: randomUUID(),
      title: input.title,
      brief: input.brief,
      status: "active",
      version: 1,
      references_json: JSON.stringify(input.references),
      created: Date.now() / 1000,
    };
    this.repo.insert("works", work);
    return work;
  }
  private linkSession(id: string, version: unknown, workId: string) {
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
  renameWork(data: Data) {
    const id = required(data, "work_id"),
      title = workTitle(data);
    return this.repo.transaction(() => {
      const work = this.work(id);
      expectVersion(work.version, data.version, "업무");
      this.repo.update("works", { id }, { title, version: work.version + 1 });
      return { work: this.work(id) };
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
  saveMemo(data: Data, author: MemoAuthor = "user") {
    const input = memoInput(data);
    return this.repo.transaction(() => {
      const now = Date.now() / 1000;
      const note =
        input.id === undefined
          ? null
          : (this.repo.rows("memos", { id: input.id })[0] ??
            fail("메모를 찾을 수 없습니다", "NOT_FOUND"));
      if (
        author === "ai" &&
        memoBlank(input.content) &&
        input.content !== note?.content
      )
        fail("메모 내용을 적으세요");
      if (note) expectVersion(note.version, input.version, "메모");
      const fields = { ...input.fields };
      if (note)
        for (const key of ["session_id", "board", "step", "place"])
          delete fields[key];
      else if (fields.session_id) {
        this.session(fields.session_id);
        fields.work_id = fields.task = null;
      }
      if (
        note?.session_id &&
        (Object.hasOwn(fields, "work_id") || Object.hasOwn(fields, "task"))
      )
        fail(
          "대화에 붙인 메모는 옮기거나 뗄 수 없습니다. 필요 없으면 처리 완료로 표시하세요",
        );
      if (Object.hasOwn(fields, "work_id") && !fields.work_id)
        fields.task = null;
      const work = Object.hasOwn(fields, "work_id")
        ? fields.work_id
        : (note?.work_id ?? null);
      if (Object.hasOwn(fields, "work_id") && work) this.work(work);
      if (Object.hasOwn(fields, "task") && fields.task !== null) {
        if (!work) fail("카드에 붙이려면 업무를 고르세요");
        if (
          !this.repo.rows("work_tasks", { work_id: work, number: fields.task })
            .length
        )
          fail("붙일 스토리나 카드를 찾을 수 없습니다", "NOT_FOUND");
      }
      if (!note) {
        const created = {
          id: randomUUID(),
          content: input.content,
          version: 1,
          created: now,
          updated_at: now,
          status: "open" satisfies MemoStatus,
          archived: 0,
          name: "",
          color: noteColors[0],
          work_id: null,
          task: null,
          width: null,
          height: null,
          rotation: 0,
          author,
          card_x: null,
          card_y: null,
          session_id: null,
          opacity: null,
          remind_on: null,
          board: null,
          step: null,
          place: null,
          position:
            Math.min(0, ...this.notes().map((item) => item.position ?? 0)) - 1,
          ...fields,
        };
        this.repo.insert("memos", created);
        return { note: created };
      }
      const moved = (["work_id", "task"] as const).some(
        (key) => Object.hasOwn(fields, key) && fields[key] !== note[key],
      );
      const patch = {
        ...(moved ? { card_x: null, card_y: null } : {}),
        ...fields,
        content: input.content,
        version: note.version + 1,
        updated_at: now,
      };
      this.repo.update("memos", { id: note.id }, patch);
      return { note: { ...note, ...patch } };
    });
  }
  deleteMemo(id: string, dataDir: string) {
    memoImages(dataDir).clear(id);
    this.repo.delete("memos", { id });
    return { id, deleted: true };
  }
  private forgetFiles(sessions: Data[], memos: Data[], dataDir: string) {
    for (const memo of memos) memoImages(dataDir).clear(memo.id);
    for (const s of sessions) {
      rmSync(join(dataDir, "attachments", s.id), {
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
  deleteWork(id: string, sure: unknown, dataDir: string, documents: number) {
    this.work(id);
    const sessions = this.repo.rows("sessions", { work_id: id }),
      tasks = this.repo.rows("work_tasks", { work_id: id }),
      memos = [
        ...this.repo.rows("memos", { work_id: id }),
        ...sessions.flatMap((s) =>
          this.repo.rows("memos", { session_id: s.id }),
        ),
      ],
      counts = {
        sessions: sessions.length,
        tasks: tasks.length,
        documents,
        memos: new Set(memos.map((m) => m.id)).size,
      };
    if (sure !== true) return { counts };
    if (sessions.some((s) => this.runtime?.status(s.id) === "running"))
      fail("이 업무의 대화를 모두 종료한 뒤 지울 수 있습니다");
    this.repo.transaction(() => {
      const deploys = new Set<string>(
        this.repo.rows("deploy_items", { work_id: id }).map((i) => i.deploy_id),
      );
      for (const s of sessions)
        this.repo.forget(["session_id", "session"], s.id);
      this.repo.forget(
        ["work_id", "from_work_id", "to_work_id", "other_work_id"],
        id,
      );
      this.repo.delete("works", { id });
      for (const deploy of deploys) forgetUnusedDeployParts(this.repo, deploy);
    });
    this.forgetFiles(sessions, memos, dataDir);
    rmSync(join(dataDir, "work", id), { recursive: true, force: true });
    const kept = new Set(
      this.repo
        .rows("work_tasks")
        .flatMap((t) => JSON.parse(t.record_json).images ?? [])
        .map((image: Data) => image.file),
    );
    for (const task of tasks)
      for (const image of JSON.parse(task.record_json).images ?? [])
        if (!kept.has(image.file))
          rmSync(join(dataDir, "task-images", image.file), { force: true });
    return { id, deleted: true, counts };
  }
  memoState(data: Data) {
    const id = required(data, "id");
    if (data.status === undefined && data.archived === undefined)
      fail("변경할 상태가 필요합니다");
    if (data.status !== undefined && !memoStatuses.includes(data.status))
      fail("잘못된 메모 상태입니다");
    if (data.archived !== undefined && typeof data.archived !== "boolean")
      fail("보관 상태가 필요합니다");
    return this.repo.transaction(() => {
      const note =
        this.repo.rows("memos", { id })[0] ??
        fail("메모를 찾을 수 없습니다", "NOT_FOUND");
      expectVersion(note.version, data.version, "메모");
      const patch = {
        status: data.status ?? note.status,
        archived:
          data.archived === undefined ? note.archived : Number(data.archived),
        version: note.version + 1,
        updated_at: Date.now() / 1000,
      };
      this.repo.update("memos", { id }, patch);
      return { note: { ...note, ...patch } };
    });
  }
  private withSession(
    handle: (session: Data, data: Data) => Data | Promise<Data>,
  ): Handler {
    return (data) => handle(this.session(required(data, "session")), data);
  }
  private withRuntime(
    handle: (
      session: Data,
      runtime: Runtime,
      data: Data,
    ) => Data | Promise<Data>,
  ): Handler {
    return this.withSession((session, data) =>
      handle(session, this.runtime ?? fail("실행 관리자가 없습니다"), data),
    );
  }
  private works(): Data[] {
    return this.repo
      .rows("works")
      .sort((a, b) => b.created - a.created)
      .map((w) => ({
        ...w,
        tickets: workTickets(JSON.parse(w.references_json)),
        tasks: taskCount(
          this.repo.rows("work_tasks", { work_id: w.id }) as Pick<
            WorkTask,
            "status" | "kind"
          >[],
        ),
      }));
  }
  private sessions(): Data[] {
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
  private orderMemos(data: Data): Data {
    if (
      !Array.isArray(data.ids) ||
      data.ids.some((id: unknown) => typeof id !== "string")
    )
      fail("메모 순서가 올바르지 않습니다");
    return this.repo.transaction(() => {
      data.ids.forEach((id: string, position: number) =>
        this.repo.update("memos", { id }, { position }),
      );
      return { notes: this.notes() };
    });
  }
  private addSession(data: Data, attaching: boolean): Data {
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
  private async launch(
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
  notify(session: string, text: unknown) {
    if (
      typeof text !== "string" ||
      !text.trim() ||
      text.length > 300 ||
      !isOneLine(text.trim())
    )
      fail("알림은 1~300자 한 줄로 쓰세요");
    return this.notice(this.session(session), text, null, "ai");
  }
  jipsaNotice(session: string, kind: keyof typeof jipsaNotices) {
    return this.notice(
      this.session(session),
      jipsaNotices[kind],
      null,
      "jipsa",
    );
  }
  private notice(
    session: Data,
    text: string,
    took: number | null,
    source: "auto" | "ai" | "jipsa",
    created = Date.now() / 1000,
  ) {
    const notice = {
      id: randomUUID(),
      session_id: session.id,
      work_id: session.work_id ?? null,
      text: text.trim().split("\n")[0].slice(0, 300),
      took,
      source,
      created,
      read: 0,
    };
    this.repo.insert("notices", notice);
    return notice;
  }
  readonly handlers = {
    notice_list: (data: Data) => {
      if (!noticeKeepDays.includes(data.keep))
        fail(`알림 보관 기간은 ${noticeKeepDays.join("·")}일 중 하나입니다`);
      if (!noticeMaxCounts.includes(data.max))
        fail(`알림 최대 개수는 ${noticeMaxCounts.join("·")} 중 하나입니다`);
      const oldest = Date.now() / 1000 - data.keep * 86400,
        all = this.repo.rows("notices").sort((a, b) => b.created - a.created),
        kept = all.filter((n) => n.created >= oldest),
        extra = kept
          .filter((n) => n.read)
          .slice(Math.max(0, data.max - kept.filter((n) => !n.read).length));
      for (const old of all.filter(
        (n) => !kept.includes(n) || extra.includes(n),
      ))
        this.repo.delete("notices", { id: old.id });
      return { notices: kept.filter((n) => !extra.includes(n)) };
    },
    notice_add: (data: Data) => {
      const notices = [],
        now = Date.now() / 1000;
      for (const s of this.repo.rows("sessions")) {
        const alive = this.alive(s);
        if (alive === null) continue;
        const noted = this.repo.rows("notices", { session_id: s.id });
        for (const turn of this.activity?.turns(s) ?? []) {
          const from = Math.max(turn.start, alive),
            took = turn.answered - from,
            same = noted.find(
              (n) =>
                n.source === "auto" && Math.abs(n.created - n.took - from) < 1,
            );
          if (
            now - turn.answered > 60 ||
            !(took >= data.min_seconds) ||
            same?.created === turn.answered ||
            (data.ai === true &&
              noted.some((n) => n.source === "ai" && n.created >= from))
          )
            continue;
          if (same) this.repo.delete("notices", { id: same.id });
          notices.push(
            this.notice(s, turn.answer ?? "", took, "auto", turn.answered),
          );
        }
      }
      return { notices };
    },
    notice_read: (data: Data) => {
      const unread = this.repo
        .rows("notices")
        .filter(
          (n) =>
            !n.read &&
            (data.all === true ||
              n.id === data.id ||
              n.session_id === data.session),
        );
      for (const n of unread)
        this.repo.update("notices", { id: n.id }, { read: 1 });
      return { read: unread.length };
    },
    memo_list: () => ({ notes: this.notes() }),
    memo_save: (data: Data) => this.saveMemo(data),
    memo_order: (data: Data) => this.orderMemos(data),
    memo_state: (data: Data) => this.memoState(data),
    work_status: (data: Data) => {
      const id = required(data, "work_id");
      this.setWorkStatus(id, data.status, data.version);
      return { work: this.work(id) };
    },
    rename_work: (data: Data) => this.renameWork(data),
    create_work: (data: Data) => ({ work: this.createWork(data) }),
    work_prompt: (data: Data) => {
      if (data.handoff === undefined) required(data, "work_id");
      return {
        prompt: this.initialPrompt(data),
        ...(data.work_id ? { guide: workGuide() } : {}),
      };
    },
    list: () => ({
      works: this.works(),
      sessions: this.sessions(),
      moves: this.repo
        .rows("session_moves")
        .sort((a, b) => a.moved_at - b.moved_at),
    }),
    session: (data: Data) => this.addSession(data, false),
    attach_session: (data: Data) => this.addSession(data, true),
    activity_summaries: (data: Data) => ({
      summaries: Object.fromEntries(
        (Array.isArray(data.ids) ? data.ids : []).flatMap((id: unknown) => {
          const s = this.repo.rows("sessions", { id: String(id) })[0];
          return s
            ? [[s.id, this.activity?.summary(s, null)?.state ?? null]]
            : [];
        }),
      ),
    }),
    activity_boards: this.withSession((s, data) => {
      const alive = this.alive(s);
      return {
        boards: this.activity?.boards(s, data.subagent, alive) ?? [],
        agent: data.subagent
          ? (this.activity?.agent(s, data.subagent, alive) ?? null)
          : null,
        state:
          alive === null
            ? null
            : (this.activity?.summary(s, alive)?.state ?? null),
      };
    }),
    activity_find: this.withSession(
      (s, data) =>
        this.activity?.find(s, data.query, data.before ?? null) ?? {
          hits: [],
          next: null,
        },
    ),
    activity_detail: this.withSession((s, data) => ({
      detail:
        this.activity?.detail(s, required(data, "step"), data.subagent) ?? null,
    })),
    hide_session: this.withSession((s, data) => {
      if (typeof data.hidden !== "boolean") fail("숨김 상태가 필요합니다");
      if (data.hidden && this.runtime?.status(s.id) === "running")
        fail("대화를 종료한 뒤 숨길 수 있습니다");
      this.repo.update(
        "sessions",
        { id: s.id },
        { hidden: Number(data.hidden) },
      );
      return { session: this.session(s.id) };
    }),
    mark_session: this.withSession((_, data) => this.markSession(data)),
    rename_session: this.withSession((_, data) => this.renameSession(data)),
    link_session_work: this.withSession((s, data) =>
      this.repo.transaction(() => {
        this.linkSession(s.id, data.session_version, required(data, "work_id"));
        return { session: this.session(s.id) };
      }),
    ),
    move_session_work: this.withSession((s, data) =>
      this.repo.transaction(() => ({
        session: this.moveSession(
          s.id,
          data.session_version,
          data.work_id || null,
        ),
      })),
    ),
    launch: this.withRuntime((s, runtime, data) =>
      this.launch(s, runtime, data, false),
    ),
    resume: this.withRuntime((s, runtime, data) =>
      this.launch(s, runtime, data, true),
    ),
    macro_input: this.withRuntime((s, runtime, data) => {
      validateMacroText(data.text);
      if (
        (s.work_id || null) !== (data.work_id || null) ||
        runtime.status(s.id) !== "running" ||
        runtime.terminalId?.(s.id) !== data.terminal_id
      )
        fail(
          "대화가 바뀌었거나 종료됐습니다. 사용할 대화에서 매크로를 다시 여세요",
          "SESSION_CHANGED",
        );
      runtime.input(s.id, bracketedPaste(data.text));
      return {};
    }),
    input: this.withRuntime((s, runtime, data) => {
      runtime.input(
        data.terminal_id || s.id,
        typeof data.text === "string" ? data.text : fail("text가 필요합니다"),
      );
      return { ok: true };
    }),
    resize: this.withRuntime((s, runtime, data) => {
      runtime.resize(data.terminal_id || s.id, data.cols, data.rows);
      return { ok: true };
    }),
    stop: this.withRuntime(async (s, runtime) => {
      await runtime.stop(s.id);
      return { ok: true };
    }),
  } satisfies Partial<Record<Request, Handler>>;
  async dispatch(action: string, data: Data): Promise<Data> {
    validateRequest(action, data);
    if (!Object.hasOwn(this.handlers, action))
      fail("알 수 없는 명령입니다", "UNKNOWN_COMMAND");
    return this.handlers[action as WorkspaceRequest](data);
  }
}

export { WorkDocuments } from "./documents";
export { memoImages } from "./memo-images";
export { DocumentDrawings } from "./drawings";
export {
  documentKinds,
  documentLink,
  documentLinkPattern,
  isHtmlDocument,
} from "../documents";
export {
  workGuide,
  workContext,
  readWorkAgain,
  withGuide,
  withoutGuide,
} from "./guide";
export { WorkingCopies } from "./working-copies";
export { WorkTasks, namedWork } from "./work-tasks";
export { replyOnTask, taskReply } from "./task-reply";
export { WorkDeploys } from "./deploys";
export {
  afterOutside,
  deployOrderRequest,
  looseDeployKeyPattern,
  serviceSpec,
  edgesOf,
  OrderedItem,
} from "../deploys";
export {
  taskClosed,
  taskImageFile,
  taskLink,
  taskLinkPattern,
  taskLinksOf,
  taskReviewsPr,
} from "../tasks";
export { memoLink, memoLinkPattern, memoReminder, openMemo } from "../memos";
export { stepBoardAsk, stepBoardAskPrompt } from "./ask";

export {
  composeMacroPrompt,
  macroCatalog,
  seedMacroExamples,
  seedMacroExamplesFile,
  macroPrompt,
  readUserMacro,
  saveUserMacro,
  deleteUserMacro,
} from "./macros";

export { DocumentStatus } from "./document-status";
export { sendDocument } from "./document-send";
export { update } from "./update";
export { DailyReport } from "./daily";
export { continueInWork } from "./continue";
export { compareDocumentText } from "./document-diff";
