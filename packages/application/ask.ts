import {
  Data,
  fail,
  isPlainText,
  required,
  stepBoardQuestionMaxLength,
} from "../contracts";
import type { ActivityKind } from "../activity/shared";
import { Repository } from "./ports";

const kinds: Record<ActivityKind, [string, string]> = {
  read: ["읽기", "read"],
  edit: ["수정", "edit"],
  search: ["찾기", "search"],
  command: ["명령", "command"],
  web: ["웹", "web"],
  agent: ["맡긴 일", "delegated"],
  other: ["도구", "tool"],
};
const clock = (seconds: unknown) =>
  typeof seconds === "number" && seconds > 0
    ? new Date(seconds * 1000).toTimeString().slice(0, 8)
    : "…";
const line = (value: unknown, max: number) =>
  String(value ?? "")
    .replace(/[\x00-\x1f\x7f]+/g, " ")
    .slice(0, max);

export function stepBoardAskPrompt(input: Data, transcript: string | null) {
  const question = input.question;
  if (
    typeof question !== "string" ||
    !question.trim() ||
    question.length > stepBoardQuestionMaxLength ||
    !isPlainText(question)
  )
    fail(
      `질문은 제어문자 없이 ${stepBoardQuestionMaxLength.toLocaleString("en-US")}자까지 입력하세요`,
    );
  if (!Number.isSafeInteger(input.stepBoard) || input.stepBoard < 1)
    fail("판 번호는 양의 정수입니다");
  const en = input.language === "en";
  const steps = (Array.isArray(input.steps) ? input.steps : [])
    .slice(0, 20)
    .map((step: Data) => {
      const [ko, english] = kinds[step.kind as ActivityKind] ?? kinds.other;
      return `- ${en ? "step " : ""}${Number(step.number) || "?"}${en ? "" : "번째 단계"} · ${en ? english : ko} · ${line(step.title, 200)} · ${clock(step.started)}~${clock(step.ended)}`;
    });
  const where = line(input.step_board_question, 80);
  const earlier = (Array.isArray(input.history) ? input.history : [])
    .slice(-3)
    .map(
      (item: Data) =>
        `${en ? "Question" : "질문"}: ${line(item.question, stepBoardQuestionMaxLength)}\n${en ? "Answer" : "답"}: ${String(item.answer ?? "").slice(0, 4000)}`,
    );
  const before = earlier.length
    ? en
      ? `\n\nEarlier questions and answers about the same steps. If this question follows them, continue from them:\n${earlier.join("\n\n")}`
      : `\n\n같은 단계에 대해 앞서 묻고 답한 것입니다. 이어지는 질문이면 여기에 이어 답하세요:\n${earlier.join("\n\n")}`
    : "";
  const file = transcript
    ? en
      ? ` If you do not remember, look around that time in the transcript ${transcript} and read it.`
      : ` 기억나지 않으면 대화 기록 파일 ${transcript}에서 그 시각 전후를 찾아 읽으세요.`
    : "";
  return en
    ? `[Jipsa step board question] The user asks about ${steps.length ? "these steps" : "this step board"} in step board ${input.stepBoard} ("${where}") of this conversation.\n${steps.join("\n")}${before}\n\nQuestion: ${question.trim()}\n\nThis is a separate copy of the original conversation that answers once. Answer from your memory of this conversation.${file} Only read; do not change files. Separate what you checked from what you infer, and keep it short.`
    : `[Jipsa 기보 질문] 이 대화의 ${input.stepBoard}판("${where}")에서 ${steps.length ? "아래 단계" : "이 판 전체"}에 대해 사용자가 묻습니다.\n${steps.join("\n")}${before}\n\n질문: ${question.trim()}\n\n이 대화는 원래 대화를 복제해 한 번만 답하는 별도 대화입니다. 이 대화의 기억으로 답하세요.${file} 읽기만 하고 파일은 바꾸지 마세요. 확인한 것과 추정을 구분해 짧게 답하세요.`;
}
export function stepBoardAsk(
  repo: Repository,
  input: Data,
  transcript: (session: Data) => string | null,
) {
  const session =
    repo.rows("sessions", { id: required(input, "session") })[0] ??
    fail("대화를 찾을 수 없습니다", "NOT_FOUND");
  return { session, prompt: stepBoardAskPrompt(input, transcript(session)) };
}
