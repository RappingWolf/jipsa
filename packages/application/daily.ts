import {
  cliName,
  Data,
  calendarDate,
  dailyIdMaxLength,
  dailyTitleMaxLength,
  dailyMarkers,
  dailyWidths,
  fail,
  isOneLine,
  noteColors,
  reportBoardMaxColumns,
  reportCells,
  reportKinds,
  ReportList,
  reportInputMaxLength,
  reportListMaxColumns,
} from "../contracts";
import { Repository } from "./ports";
import { namedWork } from "./works";

type Kind = (typeof reportKinds)[number];
type Place = { after?: string; first?: boolean };
type Entry = { value: string; at: number } | null;
type ListBody = {
  rows: string[][];
  checked?: (number | null)[];
  done?: Record<string, number>;
  entered?: Entry[];
};

const reportTime = String.raw`(?:[01]\d|2[0-3]):[0-5]\d`;
const reportSlot = new RegExp(`^(${reportTime})-(${reportTime})\\|(.+)$`);

const checks = (body: ListBody) =>
  body.checked ??
  body.rows.map((cells) => body.done?.[cells.join("|")] ?? null);

const entries = (body: ListBody): Entry[] =>
  body.entered ?? body.rows.map(() => null);

const withChecks = (
  body: ListBody,
  checked: (number | null)[],
  entered: Entry[] = entries(body),
) => ({
  ...body,
  done: undefined,
  checked,
  entered,
});

function checkLook({ color, marker, width }: Data) {
  if (color !== undefined && !noteColors.includes(color))
    fail(`포스트잇 색은 ${noteColors.join("·")} 중 하나입니다`);
  if (marker !== undefined && !dailyMarkers.includes(marker))
    fail(`제목 사인펜 색은 ${dailyMarkers.join("·")} 중 하나입니다`);
  if (width !== undefined && !dailyWidths.includes(width))
    fail(`포스트잇 너비는 ${dailyWidths.join("·")} 중 하나입니다`);
}

const markedBody = (body: Data, marker: string | undefined) =>
  JSON.stringify({ ...body, marker: marker === "auto" ? undefined : marker });

export class DailyReport {
  constructor(private repo: Repository) {}
  private notes() {
    return this.repo
      .rows("daily_notes", { shown: 1 })
      .sort((a, b) => a.position - b.position);
  }
  private note(id: unknown) {
    return (
      this.repo.rows("daily_notes", { id, shown: 1 })[0] ??
      fail(
        `보고에 그 ID의 포스트잇이 없습니다. ${cliName} daily로 ID를 확인하세요`,
      )
    );
  }
  private card(item: Data) {
    const task = this.repo.rows("work_tasks", {
      work_id: item.work_id,
      number: item.number,
    })[0];
    const record = task && JSON.parse(task.record_json);
    return (
      task && {
        column: item.column,
        work_id: task.work_id,
        number: task.number,
        title: task.title,
        status: task.status,
        sent: Boolean(record.sent),
        due: record.due || "",
        work: this.repo.rows("works", { id: task.work_id })[0]?.title ?? "",
      }
    );
  }
  read() {
    const head = this.repo.rows("daily_reports")[0] ?? null,
      notes = this.notes().map((row) => {
        const body = JSON.parse(row.body_json);
        return {
          id: row.id,
          kind: row.kind,
          title: row.title,
          color: row.color,
          width: row.width,
          updated: row.updated,
          side_position: row.side_position,
          ...body,
          ...(row.kind === "list"
            ? {
                checked: undefined,
                done: Object.fromEntries(
                  checks(body).flatMap((at, index) =>
                    at ? [[index + 1, at]] : [],
                  ),
                ),
                entered: Object.fromEntries(
                  entries(body).flatMap((entry, index) =>
                    entry ? [[index + 1, entry]] : [],
                  ),
                ),
              }
            : {}),
          ...(row.kind === "board"
            ? {
                items: body.items.flatMap((item: Data) =>
                  item.number ? (this.card(item) ?? []) : item,
                ),
              }
            : {}),
        };
      });
    return {
      written: head?.written ?? null,
      agent: head?.agent ?? null,
      writer: head?.writer ?? null,
      notes,
    };
  }
  private stamp(agent: string, writer: string | null) {
    if (!this.repo.rows("daily_reports").length)
      this.repo.insert("daily_reports", {
        id: 1,
        agent,
        written: Date.now() / 1000,
        writer,
      });
  }
  start(agent: string, writer: string | null = null) {
    return this.repo.transaction(() => {
      const previous = this.notes().map(({ id, kind, title }) => ({
        id,
        kind,
        title,
      }));
      this.repo.update("daily_notes", { shown: 1 }, { shown: 0 });
      this.repo.delete("daily_reports", { id: 1 });
      this.stamp(agent, writer);
      return { started: true, previous };
    });
  }
  private place(id: string, place: Place) {
    if (!place.first && place.after === undefined) return;
    const ids = this.notes()
      .map((note) => note.id)
      .filter((other) => other !== id);
    if (place.after !== undefined && !ids.includes(place.after))
      fail(
        `보고에 그 ID의 포스트잇이 없습니다. ${cliName} daily로 ID를 확인하세요`,
      );
    ids.splice(place.first ? 0 : ids.indexOf(place.after) + 1, 0, id);
    this.order(ids, false);
  }
  put(
    agent: string,
    kind: Kind,
    id: string,
    input: Data,
    place: Place,
    writer: string | null = null,
  ) {
    if (!new RegExp(`^[a-z0-9][a-z0-9-]{0,${dailyIdMaxLength - 1}}$`).test(id))
      fail(`포스트잇 ID는 영문 소문자·숫자·-로 1~${dailyIdMaxLength}자입니다`);
    if (
      typeof input.title !== "string" ||
      input.title.length > dailyTitleMaxLength
    )
      fail(`포스트잇 제목은 ${dailyTitleMaxLength}자 이내로 쓰세요`);
    checkLook(input);
    return this.repo.transaction(() => {
      this.stamp(agent, writer);
      const old = this.repo.rows("daily_notes", { id })[0],
        previous = old && JSON.parse(old.body_json),
        last = (key: string) =>
          Math.max(0, ...this.repo.rows("daily_notes").map((n) => n[key])) + 1,
        row = {
          kind,
          title: input.title.trim(),
          color: input.color ?? old?.color ?? noteColors[0],
          width: input.width ?? old?.width ?? "normal",
          body_json: markedBody(
            kind === "list" && old?.shown && old.kind === "list"
              ? this.carry(previous, input.body)
              : input.body,
            input.marker ?? previous?.marker,
          ),
          shown: 1,
          updated: Date.now() / 1000,
        };
      if (old) this.repo.update("daily_notes", { id }, row);
      else
        this.repo.insert("daily_notes", {
          id,
          ...row,
          position: last("position"),
          side_position: last("side_position"),
        });
      this.place(id, place);
      return { id, kind };
    });
  }
  private carry(old: ListBody, next: ListBody) {
    const kept = checks(old),
      typed = entries(old),
      left = old.rows.map((cells, i) => ({
        text: cells.join("|"),
        at: kept[i],
        entry: typed[i],
      }));
    const found = next.rows.map((cells) => {
      const i = left.findIndex(({ text }) => text === cells.join("|"));
      return i < 0 ? null : left.splice(i, 1)[0];
    });
    return withChecks(
      next,
      found.map((row) => row?.at ?? null),
      found.map((row) => row?.entry ?? null),
    );
  }
  list(
    columns: string[],
    rows: string[],
    show: unknown,
    doc: unknown,
  ): ReportList {
    const parsed = columns.map((column) => {
      const [, name, kind] = /^(.+):([^:]+)$/.exec(column) ?? [];
      const type = reportCells.find((cell) => cell === kind);
      if (!name?.trim() || !type)
        fail(
          `리스트의 칸은 '이름:종류'로 쓰고 종류는 ${reportCells.join("·")} 중 하나입니다`,
        );
      return { name: name.trim(), type };
    });
    if (!parsed.length || parsed.length > reportListMaxColumns)
      fail(`리스트의 칸은 1~${reportListMaxColumns}개로 정하세요`);
    if (show !== undefined && !(Number(show) >= 1))
      fail("--show에는 처음에 보일 줄 수를 1 이상으로 쓰세요");
    return {
      columns: parsed,
      rows: rows.map((row) => this.cells(row, parsed.length)),
      show: show === undefined ? null : Number(show),
      doc: typeof doc === "string" ? doc : null,
    };
  }
  times(slots: string[]) {
    const parsed = slots
      .map((slot) => {
        const [, from, to, text] = reportSlot.exec(slot) ?? [];
        if (!text?.trim() || from >= to)
          fail(
            "일정은 '16:00-17:00|파트너 회의'처럼 시작-끝 시각(24시간 HH:MM)과 내용을 |로 나눠 쓰고, 끝은 시작보다 뒤여야 합니다",
          );
        return { from, to, text: text.trim() };
      })
      .sort((a, b) => a.from.localeCompare(b.from));
    if (!parsed.length) fail("시간표에는 --slot으로 일정을 하나 이상 쓰세요");
    if (parsed.some((slot, i) => i && slot.from < parsed[i - 1].to))
      fail(
        "시간이 겹치는 일정이 있습니다. 겹치는 일정은 한 --slot에 함께 쓰세요",
      );
    return { slots: parsed };
  }
  calendar(days: string[], month: unknown) {
    const parsed = days.map((day) => {
      const [dates, words = "", color, ...rest] = day
          .split("|")
          .map((part) => part.trim()),
        [from, to = from, ...more] = dates.split("~"),
        text = words.replace(/^!\s*/, "");
      if (
        rest.length ||
        more.length ||
        !calendarDate(from) ||
        !calendarDate(to) ||
        to < from ||
        !text ||
        (color !== undefined && !noteColors.includes(color as never))
      )
        fail(
          `달력의 일정은 '2026-12-10|파트너 회의'처럼 날짜(YYYY-MM-DD, 여러 날은 시작~끝)와 내용을 |로 나눠 쓰고, 색은 그 뒤에 |${noteColors.join("·")} 중 하나로 붙입니다`,
        );
      return { from, to, text, color: color ?? "", key: words[0] === "!" };
    });
    if (!parsed.length) fail("달력에는 --day로 일정을 하나 이상 쓰세요");
    const shown = month ?? parsed[0].from.slice(0, 7);
    if (typeof shown !== "string" || !calendarDate(shown + "-01"))
      fail("--month는 YYYY-MM으로 쓰세요");
    if (
      parsed.some(
        (day) => day.from.slice(0, 7) > shown || day.to.slice(0, 7) < shown,
      )
    )
      fail(
        "달력 한 장은 한 달입니다. 그 달에 걸치지 않는 일정은 다른 달력 포스트잇에 쓰세요",
      );
    return {
      month: shown,
      days: parsed.sort(
        (a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to),
      ),
    };
  }
  private cells(row: string, count: number) {
    const cells = row.split("|").map((cell) => cell.trim());
    if (cells.length !== count)
      fail("줄의 칸 수가 리스트의 칸 수와 다릅니다. 칸은 |로 나눕니다");
    return cells;
  }
  board(
    work: string,
    columns: string[],
    cards: (readonly [string, string])[],
    items: (readonly [string, string])[],
  ) {
    if (!columns.length || columns.length > reportBoardMaxColumns)
      fail(`보드의 칸은 1~${reportBoardMaxColumns}개로 정하세요`);
    if (columns.some((column) => !column.trim()))
      fail("--column에는 칸 이름을 쓰세요");
    const known = (column: string) =>
      columns.includes(column)
        ? column
        : fail("보드에 없는 칸입니다. --column으로 정한 이름을 쓰세요");
    return {
      columns,
      items: [
        ...cards.map(([column, ref]) => {
          const [, name, number] = /^(?:(.+)#)?(\d+)$/.exec(ref) ?? [],
            work_id = name ? namedWork(this.repo, name).id : work;
          if (
            !number ||
            !this.repo.rows("work_tasks", { work_id, number: Number(number) })
              .length
          )
            fail(
              "카드를 찾을 수 없습니다. 이 업무의 카드는 번호로, 다른 업무의 카드는 '업무 이름#번호'로 쓰세요",
            );
          return { column: known(column), work_id, number: Number(number) };
        }),
        ...items.map(([column, text]) => ({ column: known(column), text })),
      ],
    };
  }
  row(
    id: string,
    change: { add?: string[]; set?: string[]; remove?: string[] },
  ) {
    return this.repo.transaction(() => {
      const note = this.note(id),
        body = JSON.parse(note.body_json);
      if (note.kind !== "list")
        fail("리스트 포스트잇에만 줄을 고칠 수 있습니다");
      const checked = checks(body),
        entered = entries(body);
      const at = (value: string) => {
        const index = Number(value) - 1;
        if (!Number.isInteger(index) || !body.rows[index])
          fail("그 번호의 줄이 없습니다. 줄 번호는 1부터 셉니다");
        return index;
      };
      for (let i = 0; i < (change.set ?? []).length; i += 2)
        body.rows[at(change.set![i])] = this.cells(
          change.set![i + 1],
          body.columns.length,
        );
      for (const index of (change.remove ?? []).map(at).sort((a, b) => b - a)) {
        body.rows.splice(index, 1);
        checked.splice(index, 1);
        entered.splice(index, 1);
      }
      for (const row of change.add ?? []) {
        body.rows.push(this.cells(row, body.columns.length));
        checked.push(null);
        entered.push(null);
      }
      this.repo.update(
        "daily_notes",
        { id },
        {
          body_json: JSON.stringify(withChecks(body, checked, entered)),
          updated: Date.now() / 1000,
        },
      );
      return { id, rows: body.rows.length };
    });
  }
  check(id: string, number: unknown, done: boolean) {
    return this.repo.transaction(() => {
      const note = this.note(id),
        body = JSON.parse(note.body_json),
        index = Number(number) - 1;
      if (note.kind !== "list" || !body.rows[index])
        fail("그 번호의 줄이 없습니다. 줄 번호는 1부터 셉니다");
      const checked = checks(body);
      checked[index] = done ? Date.now() / 1000 : null;
      this.repo.update(
        "daily_notes",
        { id },
        { body_json: JSON.stringify(withChecks(body, checked)) },
      );
      return this.read();
    });
  }
  enter(id: string, number: unknown, value: unknown) {
    return this.repo.transaction(() => {
      const note = this.note(id),
        body = JSON.parse(note.body_json),
        index = Number(number) - 1,
        text = typeof value === "string" ? value.trim() : "";
      if (
        note.kind !== "list" ||
        !body.rows[index] ||
        !body.columns.some((column: Data) => column.type === "input")
      )
        fail("입력 칸이 있는 그 번호의 줄이 없습니다");
      if (!isOneLine(text) || text.length > reportInputMaxLength)
        fail(`입력은 ${reportInputMaxLength}자 안의 한 줄로 쓰세요`);
      const entered = entries(body);
      entered[index] = text ? { value: text, at: Date.now() / 1000 } : null;
      this.repo.update(
        "daily_notes",
        { id },
        { body_json: JSON.stringify(withChecks(body, checks(body), entered)) },
      );
      return this.read();
    });
  }
  move(id: string, place: Place, look: Data) {
    return this.repo.transaction(() => {
      const note = this.note(id);
      checkLook(look);
      const { marker, ...changes } = look;
      if (marker !== undefined)
        changes.body_json = markedBody(JSON.parse(note.body_json), marker);
      if (Object.keys(changes).length)
        this.repo.update("daily_notes", { id }, changes);
      this.place(id, place);
      return { id, moved: true };
    });
  }
  remove(id: string) {
    this.note(id);
    this.repo.update("daily_notes", { id }, { shown: 0 });
    return { id, removed: true };
  }
  order(ids: unknown, side: unknown) {
    if (!Array.isArray(ids)) fail("포스트잇 순서는 ID 목록으로 보내세요");
    this.repo.transaction(() =>
      (ids as string[]).forEach((id, index) =>
        this.repo.update(
          "daily_notes",
          { id },
          { [side ? "side_position" : "position"]: index },
        ),
      ),
    );
    return this.read();
  }
}
