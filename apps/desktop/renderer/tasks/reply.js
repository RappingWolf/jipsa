import { button, element, error, listing, rpc } from "../common.js";
import { t } from "../i18n.js";
import {
  criteriaLines,
  taskBlockedOpen,
  taskClosed,
} from "../packages/tasks/shared.js";
import { linkInText } from "../packages/documents/shared.js";
import { conversationPicker, sendToConversation } from "../macros/index.js";
import { terminal } from "../terminal/index.js";
import { refresh } from "../workspace.js";
import { taskTextArea } from "./card-parts.js";
import { refreshBacklog } from "./backlog.js";
import { refreshMyDecisions } from "./decisions.js";
import { refreshTaskBoard } from "./index.js";
export function linkedText(tag, text = "") {
  const node = element(tag);
  for (const part of text.split(/(https?:\/\/\S+)/))
    if (/^https?:\/\//.test(part)) {
      const href = linkInText(part),
        link = element("a", href);
      link.href = href;
      link.onclick = (event) => {
        event.preventDefault();
        window.jipsa.open(href).catch(error);
      };
      node.append(link, part.slice(href.length));
    } else node.append(part);
  return node;
}
export function taskTextOverflow(content, expand) {
  const observer = new ResizeObserver(() => {
    if (!content.isConnected) {
      observer.disconnect();
      return;
    }
    const limit = parseFloat(getComputedStyle(content).lineHeight) * 4;
    expand.hidden = content.scrollHeight <= limit + 1;
    if (content.parentElement.classList.contains("expanded"))
      content.style.maxHeight = content.scrollHeight + "px";
  });
  observer.observe(content);
}
export function taskLongText(tag, text) {
  const host = element("div", undefined, "paper-readmore");
  const content = linkedText(tag, text);
  content.classList.add("paper-prose");
  const expand = button(
    t("펼치기"),
    () => {
      const expanded = host.classList.toggle("expanded");
      content.style.maxHeight = expanded ? content.scrollHeight + "px" : "";
      expand.textContent = t(expanded ? "접기" : "펼치기");
      expand.setAttribute("aria-expanded", String(expanded));
    },
    "paper-expand",
  );
  expand.hidden = true;
  host.append(content, expand);
  taskTextOverflow(content, expand);
  return host;
}
export const taskReplyNames = {
  answer: "내 답",
  question: "내 질문",
  return: "수정 요청 이유",
  done: "완료 메모",
  cancel: "취소 이유",
};
export const taskResultNames = {
  met: "확인함",
  unchecked: "미확인",
  differs: "조건과 다름",
  decide: "내 판단 필요",
};
export function taskReport(task) {
  const report = element("div", undefined, "task-report");
  const part = (name, content) => {
    const section = element("div", undefined, "paper-report-part");
    section.append(element("h3", t(name)), content);
    report.append(section);
  };
  const results = element("ol", undefined, "task-results");
  criteriaLines(task.criteria).forEach((line, index) => {
    const item = element("li", line);
    const result = task.record.results.find(
      (entry) => entry.line === index + 1,
    );
    const text = linkedText("p", result?.text || "");
    text.prepend(
      element(
        "span",
        t(taskResultNames[result?.state || "unchecked"]) + " ",
        "task-state " + (result?.state || "unchecked"),
      ),
    );
    item.append(text);
    results.append(item);
  });
  part("완료 조건별 결과", results);
  if (task.record.images.length) {
    const images = element("div", undefined, "task-images");
    for (const image of task.record.images) {
      const figure = element("figure"),
        picture = element("img");
      picture.alt = image.title;
      rpc("task_image", { file: image.file })
        .then(({ url }) => (picture.src = url))
        .catch(error);
      figure.append(picture, element("figcaption", image.title));
      images.append(figure);
    }
    part("사진", images);
  }
  part(
    "볼 곳",
    taskLongText("p", task.record.see.join("\n") || t("비어 있음")),
  );
  return report;
}
export function taskReplyControls(task, work, dialog, saveEdits, mode = "") {
  const cancelOnly = mode === "cancel",
    ask = mode === "ask";
  if (taskClosed(task) && !mode) return null;
  const answer = !ask && taskBlockedOpen(task),
    review = !ask && !answer && task.status === "review";
  if (!answer && !review && !mode) return null;
  const box = element(
    "section",
    undefined,
    "task-reply paper-callout " +
      (cancelOnly
        ? "paper-cancel"
        : ask
          ? "ask"
          : answer
            ? "question"
            : "review"),
  );
  box.append(
    element(
      "h2",
      t(
        cancelOnly
          ? "취소 이유"
          : ask
            ? "AI에게 묻기"
            : answer
              ? "AI 질문"
              : "검토 요청",
      ),
    ),
  );
  if (!cancelOnly && !ask) {
    if (answer) {
      const question = taskLongText("p", task.blocked);
      question.classList.add("paper-question-text");
      box.append(question);
    } else box.append(taskReport(task));
  }
  const text = taskTextArea(""),
    target = conversationPicker(work);
  if (ask) {
    const handled = task.record.history.findLast((entry) =>
      [...target.options].some(
        (option) => option.value && option.value === entry.session,
      ),
    );
    if (handled) target.value = handled.session;
  }
  text.dataset.replyText = "";
  text.dataset.draft = target.dataset.draft = cancelOnly ? "cancel" : "reply";
  target.dataset.item = "target";
  text.setAttribute(
    "aria-label",
    t(
      cancelOnly
        ? "취소 이유"
        : ask
          ? "AI에게 보낼 글"
          : answer
            ? "답변이나 되물을 내용"
            : "검토 의견",
    ),
  );
  text.placeholder = t(
    cancelOnly
      ? "취소 이유를 적어 주세요"
      : ask
        ? "이 카드에 대해 AI에게 물을 것이나 시킬 일을 적어 주세요"
        : answer
          ? "답변이나 되물을 내용을 적어 주세요"
          : "AI에게 물을 것, 고쳐 달라는 이유, 완료 메모를 적어 주세요",
  );
  text.oninput = () => text.setCustomValidity("");
  box.append(text);
  if (!cancelOnly) {
    const many = target.options.length > 1,
      only = target.options[0],
      label = element(
        many ? "label" : "p",
        many
          ? t("보낼 대화") +
              " · " +
              (listing.works?.find((item) => item.id === work)?.title || "")
          : only.value
            ? t("보낼 대화") + " · " + only.text
            : only.text,
        "paper-conversation",
      );
    if (many) label.append(target);
    box.append(label);
  }
  const actions = element("div", undefined, "paper-response-actions");
  let busy = false,
    sent = null,
    cancelling = false;
  const act = async (kind) => {
    if (busy) return;
    text.required = kind !== "done";
    text.setCustomValidity(
      text.required && !text.value.trim() ? t("내용을 적어 주세요") : "",
    );
    if (!text.reportValidity()) {
      text.focus();
      return;
    }
    busy = true;
    for (const control of actions.querySelectorAll("button"))
      control.disabled = true;
    try {
      await saveEdits();
      const key = JSON.stringify([kind, text.value, target.value]);
      if (sent?.key !== key)
        sent = {
          key,
          ...(await rpc("task_reply", {
            work_id: work,
            number: task.number,
            kind,
            text: text.value,
            session: target.value || null,
          })),
        };
      const prompt = !cancelOnly && sent.prompt;
      if (prompt && target.value)
        await sendToConversation(work, target, prompt);
      if (prompt && !target.value) {
        await navigator.clipboard.writeText(prompt);
        dialog.close();
        error(
          Error(
            t(
              "Task에 남기고 보낼 글을 복사했습니다. 이 업무에 대화가 없으니 대화를 연 뒤 붙여 넣으세요.",
            ),
          ),
        );
      } else {
        dialog.close();
        if (prompt) terminal.focus();
      }
      await Promise.all([
        refreshTaskBoard(),
        refreshMyDecisions(),
        refreshBacklog(),
        refresh(),
      ]);
    } catch (e) {
      error(e);
    } finally {
      busy = false;
      for (const control of actions.querySelectorAll("button"))
        control.disabled = false;
    }
  };
  const action = (kind, label, kindClass) => {
    const control = button(t(label), () => act(kind), kindClass);
    control.dataset.reply = kind;
    return control;
  };
  if (cancelOnly)
    actions.append(
      button(t("돌아가기"), () => box.remove(), "paper-text-button"),
      action("cancel", "취소", "primary"),
    );
  else if (ask) actions.append(action("question", "보내기", "primary"));
  else if (answer) {
    const submit = action("answer", "보내기", "primary");
    const cancel = button(
      t("답하지 않고 취소"),
      () => {
        cancelling = !cancelling;
        text.value = "";
        text.dataset.draft = cancelling ? "decline" : "reply";
        text.placeholder = t(
          cancelling
            ? "취소 이유를 적어 주세요"
            : "답변이나 되물을 내용을 적어 주세요",
        );
        text.setAttribute(
          "aria-label",
          t(cancelling ? "취소 이유" : "답변이나 되물을 내용"),
        );
        submit.textContent = t(cancelling ? "취소" : "보내기");
        submit.dataset.reply = cancelling ? "cancel" : "answer";
        submit.onclick = () => act(cancelling ? "cancel" : "answer");
        cancel.textContent = t(cancelling ? "답하기" : "답하지 않고 취소");
        text.focus();
      },
      "paper-text-button",
    );
    cancel.dataset.opens = "decline";
    actions.append(cancel, submit);
  } else
    actions.append(
      action("question", "AI에게 묻기", "paper-reply"),
      action("return", "수정 요청", "paper-reply"),
      action("done", "✓ 완료", "paper-reply done"),
    );
  box.append(actions);
  if (review)
    box.append(
      element(
        "small",
        t(
          "AI에게 묻기: 검토 유지 · 수정 요청: 이유 필수, AI가 고쳐 다시 올림 · 완료: 메모 선택",
        ),
        "paper-response-hint",
      ),
    );
  return box;
}
