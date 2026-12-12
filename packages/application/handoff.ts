import { Data, fail, required } from "../contracts";
import { validatePromptText } from "./prompt-text";

export function handoffSourceId(input: unknown): string {
  if (!input || typeof input !== "object" || Array.isArray(input))
    fail("이어갈 대화와 검토한 내용이 필요합니다");
  return required(input as Data, "source_session_id");
}

export function handoffPrompt(
  base: string | null,
  input: Data,
  source: Data,
  workId: string | null,
  language: unknown,
): string {
  if (
    handoffSourceId(input) !== source.id ||
    (source.work_id ?? null) !== workId
  )
    fail("원래 대화와 같은 업무에서 이어가세요", "SESSION_CHANGED");
  validatePromptText(input.content);
  const english = language === "en";
  const instruction = english
    ? "Continue from the reviewed handoff below. Preserve confirmed decisions and distinguish completed work with evidence, unverified items, and remaining work. Do not repeat already settled questions or infer that unfinished work is complete. Read only the needed references. This starts a separate conversation; the previous conversation remains unchanged."
    : "아래 검토한 이어가기 내용을 기준으로 업무를 이어가세요. 확정한 결정을 보존하고 실제 완료·검증 근거, 미확인, 남은 일을 구분하세요. 이미 결정한 내용을 다시 묻거나 미완료를 완료로 추정하지 마세요. 필요한 자료만 읽으세요. 기존 대화를 보존한 별도 대화입니다.";
  const origin = JSON.stringify({
    session_id: source.id,
    title: source.title ?? null,
    agent: source.agent,
  });
  return [
    base,
    instruction,
    (english ? "Previous conversation: " : "이전 대화: ") + origin,
    (english ? "Reviewed handoff\n" : "검토한 이어가기 내용\n") + input.content,
  ]
    .filter(Boolean)
    .join("\n\n");
}
