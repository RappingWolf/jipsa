import {
  $,
  button,
  element,
  error,
  escapeTakesBackTyping,
  exposeToScripts,
} from "../common.js";
import { documentVersions } from "../documents/index.js";
import { t } from "../i18n.js";
import { taskBoardTasks, taskBoardWork, taskShownStatus } from "./index.js";
import { taskActivity } from "./activity.js";
import { taskChildren } from "./card-children.js";
import { taskSidebar } from "./card-sidebar.js";
import { cardMemos } from "./card-memos.js";
import { cardSaving } from "./card-saving.js";
import { editableFields } from "./card-editable.js";
import { cardLinks } from "./card-links.js";
import { taskHeader } from "./card-header.js";
import { taskRecord } from "./card-record.js";
import { taskFields, taskPlan } from "./card-fields.js";
import { taskCreateForm } from "./card-create.js";
import { taskNewStatus } from "../packages/tasks/shared.js";
let followed = null,
  closing = null;
export async function refreshTaskCard() {
  if ($("task-dialog").open) await followed?.();
}
export async function closeTaskCard() {
  if ($("task-dialog").open) await closing();
}
export function openTaskCard(
  task,
  work = taskBoardWork,
  versions = documentVersions,
  tasks = taskBoardTasks || [],
  kind = task?.kind || "task",
  parent = null,
) {
  const dialog = $("task-dialog");
  dialog.dataset.card = task ? JSON.stringify([work, task.number]) : "";
  const state = { current: task, tasks };
  const paper = element("div", undefined, "task-paper"),
    layout = element("div", undefined, "paper-layout"),
    body = element("div", undefined, "paper-body"),
    side = element("aside", undefined, "paper-sidebar");
  paper.dataset.status = task ? taskShownStatus(task) : taskNewStatus;
  paper.tabIndex = -1;
  const saving = cardSaving(task, work, versions, dialog, paper, state);
  followed = task ? saving.follow : null;
  closing = saving.close;
  const card = {
    task,
    kind,
    parent,
    work,
    versions,
    dialog,
    body,
    side,
    header: element("header", undefined, "paper-header"),
    ...saving,
    editable: editableFields(saving.save),
    ...cardLinks(task, work, versions, state, saving.navigate),
    get tasks() {
      return state.tasks;
    },
    get current() {
      return state.current;
    },
  };
  taskHeader(card);
  taskRecord(card);
  const draft = {};
  const { plan, entries } = taskPlan(card, draft);
  if (task) body.append(...taskFields(card, plan));
  else {
    body.append(taskCreateForm(card, plan, entries, draft));
    card.close = async () => {
      if (
        Object.values(draft).every((box) => !box.value.trim()) ||
        confirm(t("저장하지 않은 변경을 버릴까요?"))
      )
        dialog.close();
    };
  }
  if (task) {
    taskChildren(card);
    body.append(taskActivity(task.record));
    taskSidebar(card);
  }
  layout.append(body);
  if (task) layout.append(side);
  else layout.classList.add("creating");
  if (task) cardMemos(card, layout);
  const footer = element("footer", undefined, "paper-footer");
  footer.append(
    element(
      "small",
      t(
        task
          ? "글을 눌러 수정 · 칸을 벗어나면 저장됩니다"
          : "제목·배경·작업 내용을 적어 주세요 · 완료 조건은 완료하기 전까지 적으면 됩니다",
      ),
    ),
  );
  const closer = button("×", card.close);
  closer.title = t("닫기");
  closer.setAttribute("aria-label", closer.title);
  const pinned = element("div", undefined, "paper-close");
  pinned.append(closer);
  paper.append(pinned, layout, footer);
  dialog.replaceChildren(paper);
  dialog.oncancel = (event) => {
    event.preventDefault();
    card.close().catch(error);
  };
  if (!dialog.open) {
    dialog.showModal();
    paper.focus();
  }
  dialog.scrollTop = 0;
}
escapeTakesBackTyping($("task-dialog"));
$("task-dialog").addEventListener("close", () => {
  const [work, number] = JSON.parse($("task-dialog").dataset.card || "[]");
  if (document.activeElement === document.body && work === taskBoardWork)
    $("task-columns")
      .querySelector(
        `:is(.task-card, .task-row)[data-task="${number}"], .task-lane[data-story="${number}"] .task-story-title`,
      )
      ?.focus();
});
const cardWidthKey = "jipsa.view.cardWidth";
const savedWidth = localStorage.getItem(cardWidthKey);
if (savedWidth) $("task-dialog").style.width = savedWidth;
new ResizeObserver(() => {
  const width = $("task-dialog").style.width;
  if (width) localStorage.setItem(cardWidthKey, width);
}).observe($("task-dialog"));
exposeToScripts({ openTaskCard }, {});
