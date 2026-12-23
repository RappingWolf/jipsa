import {
  firstCalendarDate,
  imageMaxBytes,
  imageSizeHint,
  imageType,
  imageFormatHint,
  english,
} from "./shared";
export type Data = Record<string, any>;
export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export type RequestRules = { closing?: true; stepBoard?: true; files?: true };
const rules = {
  list: { closing: true, stepBoard: true },
  activity_boards: { stepBoard: true },
  activity_summaries: {},
  activity_detail: { stepBoard: true },
  activity_find: {},
  said_list: {},
  step_board_ask: { stepBoard: true },
  create_work: { files: true },
  work_reference_add: { files: true },
  work_reference_remove: {},
  work_status: {},
  rename_work: {},
  work_prompt: {},
  memo_list: { stepBoard: true },
  memo_save: { stepBoard: true },
  memo_state: {},
  notice_list: {},
  notice_add: {},
  notice_read: {},
  reminder_check: {},
  reminder_set: {},
  work_delete: {},
  session_delete: {},
  daily_read: {},
  daily_order: {},
  daily_width: {},
  daily_check: {},
  daily_enter: {},
  memo_order: {},
  memo_check: {},
  memo_enter: {},
  memo_delete: { stepBoard: true },
  memo_images: {},
  memo_image: {},
  memo_image_add: {},
  memo_image_remove: {},
  activity_settings: {},
  claude_settings: {},
  app_update: {},
  session: {},
  attach_session: {},
  rename_session: {},
  link_session_work: {},
  move_session_work: {},
  hide_session: {},
  mark_session: {},
  recent_conversations: {},
  find_conversation: {},
  launch: {},
  resume: {},
  input: {},
  macro_input: {},
  resize: {},
  stop: {},
  macro_list: {},
  macro_compose: {},
  macro_read: {},
  macro_save: {},
  macro_delete: {},
  macro_prepare: {},
  task_list: {},
  task_linked: {},
  task_link: {},
  task_attention: {},
  task_due: {},
  task_backlog: {},
  task_in_progress: {},
  pr_progress: {},
  task_recent: {},
  task_find: {},
  document_favorites: {},
  task_image: {},
  task_reply: {},
  task_add: {},
  task_edit: {},
  task_place: {},
  deploy_list: {},
  deploy_mark: {},
  deploy_close: {},
  deploy_add_loose: {},
  deploy_tag: {},
  deploy_why: {},
  deploy_rename: {},
  deploy_delete: {},
  deploy_leave: {},
  deploy_date: {},
  document_drawing: {},
  document_drawing_save: {},
  document_drawing_prepare: {},
  document_status: {},
  document_status_save: {},
  document_compare: {},
  document_list: {},
  document_folder: {},
  document_refs: {},
  document_tag: {},
  document_favorite: {},
  document_send: {},
  document_locate: {},
  document_notes: {},
  document_note_save: {},
  document_note_delete: {},
  document_notes_sent: {},
  document_notes_resolve: {},
  document_notes_prepare: {},
  document_read: {},
  document_open: {},
  document_reveal: {},
  section_list: {},
  section_approve: {},
  section_run: {},
  section_delete: {},
  section_restore: {},
} satisfies Record<string, RequestRules>;
export type Request = keyof typeof rules;
export const requests: Readonly<Record<Request, RequestRules>> = rules;
export function validateRequest(
  action: unknown,
  data: unknown,
): asserts action is Request {
  if (typeof action !== "string" || !Object.hasOwn(requests, action))
    throw new AppError("UNKNOWN_COMMAND", "알 수 없는 명령입니다");
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new AppError("INVALID_INPUT", "잘못된 입력입니다");
}
export function required(data: Data, key: string, label = key): string {
  const value = data[key];
  if (typeof value !== "string" || !value.trim())
    throw new AppError(
      "INVALID_INPUT",
      `${label}: 비어 있지 않은 문자열이 필요합니다`,
    );
  return value.trim();
}
export function fail(message: string, code = "INVALID_INPUT"): never {
  throw new AppError(code, message);
}
export function expectVersion(
  actual: unknown,
  expected: unknown,
  label = "대화",
): void {
  if (actual !== expected)
    fail(`${label}가 변경되었습니다. 최신 상태를 조회하세요`, "CONFLICT");
}
export function errorResult(error: unknown) {
  return {
    code: error instanceof AppError ? error.code : "INTERNAL_ERROR",
    message: error instanceof Error ? error.message : String(error),
  };
}

export function isOneLine(text: string) {
  return !/[\x00-\x1f\x7f]/.test(text);
}
export function isPlainText(text: string) {
  return !/[\x00-\x08\x0b-\x1f\x7f]/.test(text);
}
export function checkedImage(bytes: unknown, file?: string) {
  const reject = (message: string) =>
    fail(file ? english(message) + ": " + file : message);
  if (!(bytes instanceof Uint8Array) || bytes.length > imageMaxBytes)
    return reject(imageSizeHint);
  const ext = imageType(bytes) ?? reject(imageFormatHint);
  return { bytes, ext };
}
export const webProtocols: readonly string[] = ["http:", "https:"];
export const ticketKey = /^[A-Z][A-Z0-9]+-\d+$/;
export const commitHashMinLength = 7,
  commitHashMaxLength = 40;
export const commitHash = new RegExp(
  `^[0-9a-f]{${commitHashMinLength},${commitHashMaxLength}}$`,
);
export const serviceNameMaxLength = 80;
export function serviceName(value: unknown) {
  const name = typeof value === "string" ? value.trim() : "";
  return name.length <= serviceNameMaxLength ? name : "";
}
export function calendarDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    value >= firstCalendarDate &&
    !isNaN(Date.parse(value)) &&
    new Date(value).toISOString().startsWith(value)
  );
}
export * from "./commands";
export * from "./shared";
export const launcherArgumentsVariable = "JIPSA_ARGV";
export * from "./sections";
