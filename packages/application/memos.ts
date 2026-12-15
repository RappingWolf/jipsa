import { randomUUID } from "node:crypto";
import {
  Data,
  required,
  fail,
  expectVersion,
  noteColors,
  ReportRow,
} from "../contracts";
import {
  memoBlank,
  memoInput,
  memoOpen,
  memoStatuses,
  type Memo,
  type MemoAuthor,
} from "../memos";
import { memoImages } from "./memo-images";
import { Conversations } from "./conversations";
import {
  carryList,
  checkRow,
  enterRow,
  ListBody,
  listView,
} from "./report-list";

const memoList = (memo: { list_json: string | null }) =>
  memo.list_json === null ? null : (JSON.parse(memo.list_json) as ListBody);
const withList = <T extends { list_json: string | null }>(memo: T) => {
  const list = memoList(memo);
  return { ...memo, list: list && { ...list, ...listView(list) } };
};

export class Memos extends Conversations {
  notes() {
    return (this.repo.rows("memos") as Memo[])
      .map(withList)
      .sort(
        (a, b) =>
          (a.position ?? Infinity) - (b.position ?? Infinity) ||
          b.updated_at - a.updated_at ||
          a.id.localeCompare(b.id),
      );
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
      const fields: Data = { ...input.fields };
      if (data.list && !(note?.session_id ?? fields.session_id))
        fail(
          "A table goes only on a memo on this conversation's screen, where the person can type into it",
        );
      if (data.list)
        fields.list_json = JSON.stringify(
          note?.list_json
            ? carryList(JSON.parse(note.list_json), data.list)
            : data.list,
        );
      if (
        author === "ai" &&
        note &&
        note.author !== "ai" &&
        (input.content !== note.content ||
          Object.hasOwn(fields, "name") ||
          data.list)
      )
        fail(
          "Memos written by the person cannot be edited or deleted. Once handled, mark them with memo done",
        );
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
          status: memoOpen,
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
          list_json: null,
          position:
            Math.min(0, ...this.notes().map((item) => item.position ?? 0)) - 1,
          ...fields,
        };
        this.repo.insert("memos", created);
        return { note: withList(created) };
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
      return { note: withList({ ...note, ...patch } as Memo) };
    });
  }
  checkMemoRow(id: string, row: ReportRow, done: boolean) {
    return this.writeMemoList(id, (list) => checkRow(list, row, done));
  }
  enterMemoRow(id: string, row: ReportRow, value: unknown) {
    return this.writeMemoList(id, (list) => enterRow(list, row, value));
  }
  private writeMemoList(id: string, change: (list: ListBody) => ListBody) {
    return this.repo.transaction(() => {
      const note =
          (this.repo.rows("memos", { id })[0] as Memo | undefined) ??
          fail("메모를 찾을 수 없습니다", "NOT_FOUND"),
        list =
          memoList(note) ??
          fail("그 번호의 줄이 없습니다. 줄 번호는 1부터 셉니다");
      this.repo.update(
        "memos",
        { id },
        {
          list_json: JSON.stringify(change(list)),
          version: note.version + 1,
          updated_at: Date.now() / 1000,
        },
      );
      return { notes: this.notes() };
    });
  }
  deleteMemo(id: string, dataDir: string, author: MemoAuthor = "user") {
    if (author === "ai" && this.repo.rows("memos", { id })[0]?.author !== "ai")
      fail(
        "Memos written by the person cannot be edited or deleted. Once handled, mark them with memo done",
      );
    memoImages(dataDir).clear(id);
    this.repo.delete("memos", { id });
    return { id, deleted: true };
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
      return { note: withList({ ...note, ...patch } as Memo) };
    });
  }
  protected orderMemos(data: Data): Data {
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
}
