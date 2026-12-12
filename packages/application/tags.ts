import { fail, isOneLine } from "../contracts";
export const tagMaxLength = 30,
  tagsMax = 12;
export function tagName(value: unknown): string {
  const name =
    typeof value === "string" ? value.trim().replace(/^#+/, "").trim() : "";
  if (!name || name.length > tagMaxLength || !isOneLine(name))
    fail(`태그는 1~${tagMaxLength}자 한 줄이어야 합니다`);
  return name;
}
export function tagList(value: unknown): string[] {
  if (!Array.isArray(value)) fail("태그는 목록으로 보내세요");
  const tags = [...new Set(value.map(tagName))];
  if (tags.length > tagsMax) fail(`태그는 ${tagsMax}개까지 붙일 수 있습니다`);
  return tags;
}
