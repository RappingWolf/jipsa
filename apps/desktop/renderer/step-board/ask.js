import { $, element, rpc } from "../common.js";
import { renderDocumentMarkdown } from "../documents/markdown.js";
import { languageText } from "../i18n.js";
import {
  stepBoardAskMinutes,
  stepBoardQuestionMaxLength,
} from "../packages/contracts/shared.js";
import {
  stepBoardCurrent,
  stepBoardIndex,
  stepBoardSession,
  stepBoardState,
  stepBoardTiles,
} from "./model.js";
import { stepBoardPicked } from "./panel.js";
const answersKey = "jipsa.stepBoard.answers",
  stepBoardAnswers = new Map(
    (() => {
      try {
        return JSON.parse(localStorage.getItem(answersKey) || "[]");
      } catch {
        return [];
      }
    })(),
  );
const stepBoardDrafts = new Map();
let drawnKey = null;
let stepBoardAsking = null;
function stepBoardAskTarget() {
  const b = stepBoardCurrent();
  if (!b || !stepBoardState.session || stepBoardState.agent) return null;
  const tile = stepBoardState.pick
    ? stepBoardTiles(b, stepBoardSession()?.cwd || "")[stepBoardState.pick.tile]
    : null;
  const picked = stepBoardPicked();
  const items = picked ? [picked] : tile ? tile.items : [];
  return {
    key: [
      stepBoardState.session,
      stepBoardIndex(),
      ...items.map((x) => x.id),
    ].join("/"),
    stepBoard: stepBoardIndex() + 1,
    step_board_question: b.question,
    steps: items.map((x) => ({
      number: x.i + 1,
      kind: x.kind,
      title: x.title,
      started: x.started,
      ended: x.ended,
    })),
  };
}
export function drawBoardAsk() {
  const target = stepBoardAskTarget();
  $("step-board-ask").hidden = !target;
  if (!target) return;
  if (target.key !== drawnKey) {
    drawnKey = target.key;
    $("step-board-ask-text").value = stepBoardDrafts.get(target.key) || "";
  }
  const [first, last] = [target.steps[0], target.steps.at(-1)];
  $("step-board-ask-label").textContent = !first
    ? languageText(
        `🤖 ${target.stepBoard}판 전체에 대해 다른 AI에게 묻기`,
        `🤖 Ask another AI about step board ${target.stepBoard}`,
      )
    : first === last
      ? languageText(
          `🤖 ${first.number}번째 단계에 대해 다른 AI에게 묻기`,
          `🤖 Ask another AI about step ${first.number}`,
        )
      : languageText(
          `🤖 ${first.number}~${last.number}번째 단계에 대해 다른 AI에게 묻기`,
          `🤖 Ask another AI about steps ${first.number}–${last.number}`,
        );
  $("step-board-ask-send").disabled = !!stepBoardAsking;
  $("step-board-ask-answer").replaceChildren(
    ...(stepBoardAnswers.get(target.key) || []).flatMap((item) => {
      const question = element(
        "p",
        languageText("질문: ", "Question: ") + item.question,
        "muted",
      );
      if (item.error)
        return [question, element("p", item.error, "step-board-ask-error")];
      const answer = element("div", undefined, "step-board-answer");
      answer.append(
        renderDocumentMarkdown(item.answer, stepBoardSession()?.work_id),
      );
      return [question, answer];
    }),
    ...(stepBoardAsking === target.key
      ? [
          element(
            "p",
            languageText(
              `복제한 대화가 답을 쓰는 중입니다. 최대 ${stepBoardAskMinutes}분 걸립니다.`,
              `The copied conversation is answering. This takes up to ${stepBoardAskMinutes} minutes.`,
            ),
            "muted",
          ),
        ]
      : []),
  );
}
$("step-board-ask-text").oninput = (event) => {
  const target = stepBoardAskTarget();
  if (target) stepBoardDrafts.set(target.key, event.currentTarget.value);
};
$("step-board-ask-text").maxLength = stepBoardQuestionMaxLength;
$("step-board-ask-text").placeholder = languageText(
  "이 단계에서 무엇을 왜 했는지 물어보세요",
  "Ask what was done here and why",
);
$("step-board-ask-send").onclick = async () => {
  const target = stepBoardAskTarget(),
    question = $("step-board-ask-text").value;
  if (!target || stepBoardAsking || !question.trim()) return;
  const asked = stepBoardAnswers.get(target.key) || [];
  stepBoardAnswers.set(target.key, asked);
  stepBoardAsking = target.key;
  drawBoardAsk();
  try {
    const { answer } = await rpc("step_board_ask", {
      session: stepBoardState.session,
      stepBoard: target.stepBoard,
      step_board_question: target.step_board_question,
      steps: target.steps,
      question,
      history: asked.filter((item) => item.answer),
    });
    asked.push({ question, answer });
    localStorage.setItem(
      answersKey,
      JSON.stringify(
        [...stepBoardAnswers]
          .map(([key, items]) => [key, items.filter((item) => item.answer)])
          .filter(([, items]) => items.length),
      ),
    );
    stepBoardDrafts.delete(target.key);
    if (drawnKey === target.key) $("step-board-ask-text").value = "";
  } catch (e) {
    asked.push({ question, error: e.message || String(e) });
  } finally {
    stepBoardAsking = null;
    drawBoardAsk();
  }
};
