import { validatePromptText } from "./prompt-text";
import {
  Data,
  bracketedPaste,
  required,
  validateRequest,
  fail,
  type Request,
} from "../contracts";
import { workGuide } from "./guide";
import { Runtime } from "./ports";
import { Notices } from "./notices";

type Handler = (data: Data) => Data | Promise<Data>;
export type WorkspaceRequest = keyof Workspace["handlers"];
export class Workspace extends Notices {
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
  readonly handlers = {
    notice_list: (data: Data) => this.noticeList(data),
    notice_add: (data: Data) => this.noticeAdd(data),
    notice_read: (data: Data) => this.noticeRead(data),
    reminder_check: (data: Data) => this.reminderCheck(data),
    reminder_set: (data: Data) => this.reminderSet(data),
    memo_list: () => ({ notes: this.notes() }),
    memo_save: (data: Data) => this.saveMemo(data),
    memo_order: (data: Data) => this.orderMemos(data),
    memo_state: (data: Data) => this.memoState(data),
    memo_check: (data: Data) =>
      this.checkMemoRow(required(data, "id"), data.row, data.done === true),
    memo_enter: (data: Data) =>
      this.enterMemoRow(required(data, "id"), data.row, data.value),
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
      validatePromptText(data.text);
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
