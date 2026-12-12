import { button, element, error, listing, notice } from "../common.js";
import { showGlance } from "../glance.js";
import { t } from "../i18n.js";
import { taskCount, taskLink } from "../packages/tasks/shared.js";
import { openWorkTask } from "./decisions.js";
import { locateTask } from "./index.js";
import { taskReplyControls } from "./reply.js";
import { storyTag } from "../glance-widgets.js";
export function taskLinkButton(work, number, labelled) {
  const copy = button(
    "",
    (event) => {
      event?.stopPropagation?.();
      navigator.clipboard
        .writeText(taskLink(number, work))
        .then(() => notice(t("복사했습니다. 원하는 대화에 붙여넣으세요.")))
        .catch(error);
    },
    "icon icon-link task-link-copy",
  );
  copy.title = t("링크 복사");
  if (labelled) copy.textContent = copy.title;
  copy.setAttribute("aria-label", copy.title + " · #" + number);
  return copy;
}
export function taskHeader(card) {
  const { task, kind, work, dialog, body, header, settle, editable } = card;
  const workInfo = listing.works?.find((item) => item.id === work);
  const crumb = element("div", undefined, "paper-breadcrumb"),
    story =
      task?.story && card.tasks.find((item) => item.number === task.story),
    go = (text, title, run) => {
      const link = element("span", text, "paper-crumb-link");
      link.append(element("b", "↗"));
      link.setAttribute("role", "link");
      link.tabIndex = 0;
      link.title = t(title);
      link.onclick = () => card.navigate(run).catch(error);
      link.onkeydown = (event) => {
        if (event.key === "Enter") link.onclick();
      };
      return [link, " › "];
    };
  crumb.append(
    ...(workInfo && task
      ? go(workInfo.title, "보드에서 이 카드 자리로 가기", () => {
          showGlance(false);
          return locateTask(work, task.number);
        })
      : workInfo
        ? [workInfo.title + " › "]
        : []),
    ...(story
      ? go(
          t("스토리") + " #" + story.number + " " + story.title,
          "스토리 카드 열기",
          () => openWorkTask(work, story.number),
        )
      : []),
    [
      ...(kind !== "story" ? ["Task"] : task ? [] : [t("스토리")]),
      ...(workInfo?.tickets ?? []),
    ].join(" · "),
  );
  if (crumb.lastChild.data === "") crumb.lastChild.previousSibling?.remove();
  header.append(crumb);
  if (task && kind === "story") {
    const mark = element("div", undefined, "paper-kind"),
      counted = taskCount(
        card.tasks.filter((item) => item.story === task.number),
      );
    mark.append(
      storyTag(),
      "Task " + counted.total + " · " + t("완료") + " " + counted.done,
    );
    header.append(mark);
  }
  const title = element("div", undefined, "paper-title");
  title.id = "task-dialog-title";
  title.setAttribute("role", "heading");
  title.setAttribute("aria-level", "1");
  if (task)
    title.append(
      element("span", "#" + task.number + " ", "paper-number"),
      editable("title", task.title),
    );
  else
    title.append(element("h1", t(kind === "story" ? "새 스토리" : "새 Task")));
  header.append(title);
  if (task)
    header.append(
      button(
        t("AI에게 묻기"),
        () => {
          const open = body.querySelector(
            ".task-reply:not(.paper-cancel) [data-reply-text]",
          );
          if (open) return open.focus();
          const box = taskReplyControls(task, work, dialog, settle, "ask");
          header.after(box);
          box.querySelector("[data-reply-text]").focus();
        },
        "paper-reply paper-ask icon icon-spark",
      ),
      taskLinkButton(work, task.number, true),
    );
  if (task) header.querySelector(".paper-ask").dataset.opens = "reply";
  body.append(header);
}
