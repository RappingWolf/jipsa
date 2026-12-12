export const conversationTitleMaxLength = 120;
export const sessionMarks = ["normal", "reference", "unneeded"] as const;
export type SessionMark = (typeof sessionMarks)[number];
export const sessionMarkNames: Record<SessionMark, string> = {
  normal: "일반",
  reference: "참고용",
  unneeded: "불필요",
};
export interface ConversationName {
  id: string;
  version: number;
  title: string | null;
}
export interface RenameConversationRequest {
  session: string;
  session_version: number;
  title: string;
}
export const conversationRenamedMeanwhile =
  "그 사이 대화 이름이 바뀌어 저장하지 못했습니다. 바뀐 이름과 쓰던 이름을 함께 남겨 두었으니 확인하고 다시 저장해 주세요";
export async function saveConversationName(
  request: (
    action: "rename_session",
    data: RenameConversationRequest,
  ) => Promise<unknown>,
  latest: (session: string) => Promise<ConversationName | undefined>,
  target: RenameConversationRequest,
  shown: string,
): Promise<ConversationName | null> {
  try {
    await request("rename_session", target);
    return null;
  } catch (e) {
    const now =
      (e as { code?: string }).code === "CONFLICT" &&
      (await latest(target.session));
    if (!now || now.version === target.session_version) throw e;
    return (now.title || "") === shown
      ? saveConversationName(
          request,
          latest,
          { ...target, session_version: now.version },
          shown,
        )
      : now;
  }
}
export const sessionMarkBadges: Record<SessionMark, string | null> = {
  normal: null,
  reference: "★ 참고용",
  unneeded: "불필요",
};
