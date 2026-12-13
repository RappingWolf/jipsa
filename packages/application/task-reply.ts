import { cliName, Data, commandExample, fail } from "../contracts";
import { taskText } from "../tasks";
import type { WorkTasks } from "./work-tasks";

export function replyOnTask(tasks: WorkTasks, work: string, data: Data) {
  const prompt =
    ["answer", "question", "return"].includes(data.kind) ||
    (data.kind === "cancel" && data.session)
      ? taskReply(
          data.kind,
          data.number,
          data.text,
          data.language,
          tasks.read(work, data.number).kind === "story",
        )
      : null;
  return {
    task: tasks.reply(work, data.number, data.kind, data.text, data.session),
    prompt,
  };
}

export function taskReply(
  kind: unknown,
  number: unknown,
  text: unknown,
  language: unknown,
  story = false,
) {
  if (!Number.isSafeInteger(number) || (number as number) < 1)
    fail("Task 번호는 양의 정수입니다");
  const body = taskText(
    text,
    kind === "answer" ? "답" : kind === "question" ? "질문" : "이유",
  );
  if (!body)
    fail(
      kind === "answer"
        ? "답을 적으세요"
        : kind === "question"
          ? "질문을 적으세요"
          : "이유를 적으세요",
    );
  const en = language === "en";
  if (kind === "answer")
    return en
      ? `Answer to the blocker on Task #${number}: ${body}\nRe-read it with ${cliName} task ${number}, clear the blocker with ${cliName} task flag ${number} "" once you have taken the answer in, and continue. If the answer changes an earlier decision or scope, update the related documents too.`
      : `Task #${number} 막힘에 대한 답입니다: ${body}\n${cliName} task ${number}로 Task를 다시 읽고, 답을 반영했으면 ${cliName} task flag ${number} ""로 막힘을 푼 뒤 이어가세요. 답이 기존 결정이나 범위를 바꾸면 관련 문서도 고치세요.`;
  if (kind === "question")
    return en
      ? `Message about ${story ? "Story" : "Task"} #${number}: ${body}\nRe-read it with ${cliName} task ${number}. If it is a question, answer in this conversation and put the same answer briefly on the card: jipsa ${commandExample("taskNote", number as number, "--answer", '"answer"')}. If it is a request, do it and record what you did on the card with ${cliName} task note ${number}. Move its status by the usual rules; if the card is closed, add the follow-up with ${cliName} task add "Summary" --from ${number}.`
      : `${story ? "스토리" : "Task"} #${number}에 대해 보낸 글입니다: ${body}\n${cliName} task ${number}로 다시 읽으세요. 질문이면 대화에서 답하고 같은 답을 카드에도 짧게 적으세요: jipsa ${commandExample("taskNote", number as number, "--answer", '"답 내용"')}. 할 일이면 하고, 한 일을 ${cliName} task note ${number}로 카드에 남기세요. 상태는 평소 규칙대로 옮기고, 닫힌 카드면 ${cliName} task add "요약" --from ${number}로 이어 올리세요.`;
  if (kind === "return")
    return en
      ? `Changes requested on Task #${number}. Reason: ${body}\nFix it, update what you did, each acceptance line's result and where to look with ${cliName} task note ${number}, and move it back to review with evidence.`
      : `수정 요청한 Task: #${number}. 이유: ${body}\n고친 뒤 ${cliName} task note ${number}로 한 일·완료 조건마다 답·어딜 보면 알 수 있는지를 고치고, 근거와 함께 다시 review로 올리세요.`;
  if (kind === "cancel")
    return en
      ? `The person cancelled ${story ? "Story" : "Task"} #${number}. Reason: ${body}\nStop work on it, and fix the board if other Tasks depended on it.`
      : `사람이 ${story ? "스토리" : "Task"} #${number}을 취소했습니다. 이유: ${body}\n이 카드의 일은 멈추고, 여기에 기대던 Task가 있으면 보드를 고치세요.`;
  return fail("문구 종류: answer, question, return, cancel");
}
