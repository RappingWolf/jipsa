import {
  fail,
  isOneLine,
  reportCells,
  reportColumnKey,
  reportInputColumn,
  reportInputMaxLength,
  ReportList,
  reportListMaxColumns,
} from "../contracts";

type Entry = { value: string; at: number } | null;
export type ListBody = {
  rows: string[][];
  columns: ReportList["columns"];
  checked?: (number | null)[];
  done?: Record<string, number>;
  entered?: Entry[];
};

export const checks = (body: ListBody) =>
  body.checked ??
  body.rows.map((cells) => body.done?.[cells.join("|")] ?? null);

export const entries = (body: ListBody): Entry[] =>
  body.entered && body.columns.some(reportInputColumn)
    ? body.entered
    : body.rows.map(() => null);

export const withChecks = (
  body: ListBody,
  checked: (number | null)[],
  entered: Entry[] = entries(body),
) => ({
  ...body,
  done: undefined,
  checked,
  entered,
});

export function listCells(row: string, count: number) {
  const cells = row.split("|").map((cell) => cell.trim());
  if (cells.length !== count)
    fail("줄의 칸 수가 리스트의 칸 수와 다릅니다. 칸은 |로 나눕니다");
  return cells;
}

export function parseList(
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
  if (parsed.filter(reportInputColumn).length > 1)
    fail("입력 칸은 리스트에 하나만 둡니다");
  if (!parsed.length || parsed.length > reportListMaxColumns)
    fail(`리스트의 칸은 1~${reportListMaxColumns}개로 정하세요`);
  if (show !== undefined && !(Number(show) >= 1))
    fail("--show에는 처음에 보일 줄 수를 1 이상으로 쓰세요");
  return {
    columns: parsed,
    rows: rows.map((row) => listCells(row, parsed.length)),
    show: show === undefined ? null : Number(show),
    doc: typeof doc === "string" ? doc : null,
  };
}

export function carryList(old: ListBody, next: ListBody) {
  const kept = checks(old),
    typed =
      reportColumnKey(old.columns) === reportColumnKey(next.columns)
        ? entries(old)
        : [],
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

export const listView = (body: ListBody) => ({
  checked: undefined,
  done: Object.fromEntries(
    checks(body).flatMap((at, index) => (at ? [[index + 1, at]] : [])),
  ),
  entered: Object.fromEntries(
    entries(body).flatMap((entry, index) =>
      entry ? [[index + 1, entry]] : [],
    ),
  ),
});

export function checkRow(body: ListBody, number: unknown, done: boolean) {
  const index = Number(number) - 1;
  if (!body.rows[index])
    fail("그 번호의 줄이 없습니다. 줄 번호는 1부터 셉니다");
  const checked = checks(body);
  checked[index] = done ? Date.now() / 1000 : null;
  return withChecks(body, checked);
}

export function enterRow(body: ListBody, number: unknown, value: unknown) {
  const index = Number(number) - 1,
    text = typeof value === "string" ? value.trim() : "";
  if (!body.rows[index] || !body.columns.some(reportInputColumn))
    fail("입력 칸이 있는 그 번호의 줄이 없습니다");
  if (!isOneLine(text) || text.length > reportInputMaxLength)
    fail(`입력은 ${reportInputMaxLength}자 안의 한 줄로 쓰세요`);
  const entered = entries(body);
  entered[index] = text ? { value: text, at: Date.now() / 1000 } : null;
  return withChecks(body, checks(body), entered);
}
