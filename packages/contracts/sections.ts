import { Data, fail, isOneLine } from "./index";
export const sectionRowsMax = 20;
export const sectionTextMax = 80;
export const sectionSideMax = 20;
export const sectionDetailLines = 5;
export const sectionDetailMax = 400;
export const sectionSayMax = 500;
export const sectionNameMax = 30;
export const sectionAboutMax = 160;
export const sectionMinutesMin = 5;
export const sectionMinutesMax = 1440;
export const sectionMinutesDefault = 10;
export const sectionSeconds = 10;
export const sectionStates = ["good", "bad", "wait"] as const;
export interface SectionRow {
  text: string;
  side?: string;
  state?: (typeof sectionStates)[number];
  detail?: string;
  link?: string;
  say?: string;
}
export type SectionResult =
  { rows: SectionRow[] } | { done: number; total: number; label?: string };

const line = (max: number) => (value: unknown) =>
  typeof value === "string" && value.length <= max && isOneLine(value);
const rowRules: Record<keyof SectionRow, (value: unknown) => boolean> = {
  text: (value) => line(sectionTextMax)(value) && !!String(value).trim(),
  side: line(sectionSideMax),
  state: (value) => sectionStates.some((state) => state === value),
  detail: (value) =>
    typeof value === "string" &&
    value.length <= sectionDetailMax &&
    value.split("\n").length <= sectionDetailLines,
  link: (value) => /^(https?|jipsa):\/\/\S+$/.test(String(value)),
  say: (value) => typeof value === "string" && value.length <= sectionSayMax,
};
function row(value: Data, at: number): SectionRow {
  if (!value || typeof value !== "object" || Array.isArray(value))
    fail(`${at}번째 줄은 객체여야 합니다`);
  const kept = Object.entries(value).filter(
    ([, one]) => one !== null && one !== "",
  );
  if (!kept.some(([key]) => key === "text"))
    fail(`${at}번째 줄에 text가 없습니다`);
  for (const [key, one] of kept)
    if (!Object.hasOwn(rowRules, key) || !rowRules[key as "text"](one))
      fail(`${at}번째 줄의 ${key} 값을 쓸 수 없습니다`);
  return Object.fromEntries(kept) as unknown as SectionRow;
}
export function sectionResult(out: string): SectionResult {
  let value: Data;
  try {
    value = JSON.parse(out.trim());
  } catch {
    fail("명령의 결과가 JSON이 아닙니다");
  }
  if (Array.isArray(value!?.rows)) {
    if (value.rows.length > sectionRowsMax)
      fail(
        `결과가 ${value.rows.length}줄입니다. ${sectionRowsMax}줄까지 보여 줍니다. 사람이 보고 할 일이 있는 것만 남기세요`,
      );
    return { rows: value.rows.map((one: Data, i: number) => row(one, i + 1)) };
  }
  const { done, total, label } = value! ?? {};
  if (
    !Number.isInteger(done) ||
    !Number.isInteger(total) ||
    done < 0 ||
    done > total ||
    (label !== undefined && !line(sectionSideMax)(label))
  )
    fail("결과는 rows 목록이거나 done과 total이 있는 진행이어야 합니다");
  return { done, total, ...(label ? { label } : {}) };
}
