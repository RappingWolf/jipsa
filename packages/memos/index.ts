import {
  Data,
  calendarDate,
  fail,
  noteColors,
  required,
  type NoteColor,
} from "../contracts";
import {
  memoMaxLength,
  memoOpacityMin,
  memoRatios,
  type MemoAuthor,
  type MemoStatus,
} from "./shared";
export {
  memoAuthors,
  memoBlank,
  memoInReach,
  memoLink,
  memoLinkPattern,
  memoOpen,
  memoDone,
  memoReminder,
  memoStatuses,
  openMemo,
  type MemoAuthor,
  type MemoStatus,
} from "./shared";

export interface Memo {
  id: string;
  content: string;
  version: number;
  created: number;
  updated_at: number;
  status: MemoStatus;
  archived: number;
  name: string;
  color: NoteColor;
  work_id: string | null;
  task: number | null;
  width: number | null;
  height: number | null;
  rotation: number;
  position: number | null;
  author: MemoAuthor;
  card_x: number | null;
  card_y: number | null;
  session_id: string | null;
  opacity: number | null;
  remind_on: string | null;
  board: number | null;
  step: string | null;
  place: string | null;
  list_json: string | null;
}
function noteFields(data: Data) {
  const fields: Data = {};
  if (Object.hasOwn(data, "name")) {
    if (typeof data.name !== "string") fail("메모 이름이 올바르지 않습니다");
    fields.name = data.name.trim();
  }
  if (Object.hasOwn(data, "color")) {
    if (!noteColors.includes(data.color))
      fail(`메모 색은 ${noteColors.join(", ")} 중 하나입니다`);
    fields.color = data.color;
  }
  if (Object.hasOwn(data, "work_id")) fields.work_id = data.work_id || null;
  if (Object.hasOwn(data, "session_id")) {
    if (typeof data.session_id !== "string" || !data.session_id)
      fail("메모를 붙일 대화가 올바르지 않습니다");
    fields.session_id = data.session_id;
  }
  if (Object.hasOwn(data, "board")) {
    if (!Number.isFinite(data.board) || !fields.session_id)
      fail("기보 메모는 대화와 판을 함께 보내세요");
    fields.board = data.board;
    fields.step = typeof data.step === "string" && data.step ? data.step : null;
    fields.place = typeof data.place === "string" ? data.place : "";
  }
  if (Object.hasOwn(data, "remind_on")) {
    if (data.remind_on !== null && !calendarDate(data.remind_on))
      fail("볼 날짜는 2026-11-04처럼 적고, 지우려면 none을 쓰세요");
    fields.remind_on = data.remind_on;
  }
  if (Object.hasOwn(data, "opacity")) {
    if (
      data.opacity !== null &&
      !(
        Number.isFinite(data.opacity) &&
        data.opacity >= memoOpacityMin &&
        data.opacity <= 1
      )
    )
      fail(`메모 투명도는 ${memoOpacityMin}에서 1 사이로 보내세요`);
    fields.opacity = data.opacity;
  }
  if (Object.hasOwn(data, "task")) {
    if (data.task !== null && !Number.isSafeInteger(data.task))
      fail("붙일 카드 번호가 올바르지 않습니다");
    fields.task = data.task;
  }
  for (const key of ["width", "height", "rotation", "card_x", "card_y"])
    if (Object.hasOwn(data, key)) {
      if (
        !(data[key] === null && key !== "rotation") &&
        !Number.isFinite(data[key])
      )
        fail("메모 크기·각도·위치는 숫자로 보내세요");
      fields[key] = data[key];
    }
  if (Object.hasOwn(fields, "card_x") || Object.hasOwn(fields, "card_y")) {
    const { card_x: x, card_y: y } = fields;
    if (!(x === null && y === null) && !memoRatios(x, y))
      fail("메모 위치는 가로와 세로를 모두 0에서 1 사이로 보내세요");
  }
  return fields;
}

export function memoInput(data: Data) {
  const content =
    typeof data.content === "string"
      ? data.content.trim()
      : fail("content: 문자열이 필요합니다");
  if (content.length > memoMaxLength)
    fail(`메모는 ${memoMaxLength.toLocaleString("en-US")}자 이내로 작성하세요`);
  if (data.id === undefined) {
    if (data.version !== undefined)
      fail("새 메모에는 version을 지정하지 마세요");
    return {
      content,
      id: undefined,
      version: undefined,
      fields: noteFields(data),
    };
  }
  const id = required(data, "id");
  if (!Number.isSafeInteger(data.version) || data.version < 1)
    fail("메모의 version이 필요합니다");
  return {
    content,
    id,
    version: data.version as number,
    fields: noteFields(data),
  };
}
