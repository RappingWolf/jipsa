import { expectVersion, fail, required } from "../../contracts";
import { conversationTitleMaxLength } from "../shared";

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

export function conversationTitle(value: unknown) {
  const title = required({ title: value }, "title", "대화 이름");
  if (title.length > conversationTitleMaxLength)
    fail(`대화 이름은 ${conversationTitleMaxLength}자 이내로 입력하세요`);
  return title;
}

export function renameConversation(
  conversation: ConversationName,
  request: RenameConversationRequest,
  updatedAt: number,
): { title: string; version: number; updated_at: number } {
  expectVersion(conversation.version, request.session_version, "대화");
  const title = conversationTitle(request.title);
  return { title, version: conversation.version + 1, updated_at: updatedAt };
}
