export const conversationTitleMaxLength = 120;
export const sessionMarks = ["normal", "reference", "unneeded"] as const;
export type SessionMark = (typeof sessionMarks)[number];
export const sessionMarkNames: Record<SessionMark, string> = {
  normal: "일반",
  reference: "참고용",
  unneeded: "불필요",
};
