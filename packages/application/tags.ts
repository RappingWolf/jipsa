import { fail, isOneLine } from "../contracts";
export function tagName(value: unknown): string {
  const name =
    typeof value === "string" ? value.trim().replace(/^#+/, "").trim() : "";
  if (!name || name.length > 30 || !isOneLine(name))
    fail("태그는 1~30자 한 줄이어야 합니다");
  return name;
}
export function tagList(value: unknown): string[] {
  if (!Array.isArray(value)) fail("태그는 목록으로 보내세요");
  const tags = [...new Set(value.map(tagName))];
  if (tags.length > 12) fail("태그는 12개까지 붙일 수 있습니다");
  return tags;
}
