export const memoStatuses = ["open", "done"] as const;
export type MemoStatus = (typeof memoStatuses)[number];
export const memoStatusNames: Record<MemoStatus, string> = {
  open: "미처리",
  done: "처리 완료",
};
export function openMemo(memo: { status?: unknown; archived?: unknown }) {
  return !memo.archived && memo.status === ("open" satisfies MemoStatus);
}
export function memoReminder(memo: {
  status?: unknown;
  archived?: unknown;
  remind_on?: unknown;
}) {
  return openMemo(memo) && !!memo.remind_on;
}
export const memoAuthors = ["user", "ai"] as const;
export type MemoAuthor = (typeof memoAuthors)[number];
export const memoMaxLength = 20000;
export const memoLinkPattern = /^jipsa:\/\/memo\/([0-9a-f-]{36})$/i;
export function memoLink(id: string) {
  return "jipsa://memo/" + id;
}
export const memoOpacityMin = 0.2;
export function memoBlank(content: string, pictures = 0) {
  return !content.trim() && !pictures;
}
