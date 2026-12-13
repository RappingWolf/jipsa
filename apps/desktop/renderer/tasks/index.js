import {
  $,
  button,
  element,
  error,
  exposeToScripts,
  listing,
  rpc,
  selected,
} from "../common.js";
import {
  deployChip,
  deployMarks,
  deployServiceLine,
} from "../deploys/index.js";
import { documentVersions } from "../documents/index.js";
import { t, uiLanguage } from "../i18n.js";
import {
  needsConfirmation,
  taskBlockedOpen,
  taskClosed,
  taskCount,
  taskStatusNames,
  taskStatusSymbols,
  taskTypeNames,
  taskChangesCode,
  taskReviewsPr,
} from "../packages/tasks/shared.js";
import { chooseWork, selectedWork, workStatusText } from "../works/index.js";
import { refresh } from "../workspace.js";
import { knownTags, originChip, tagChips } from "../tags.js";
import { openTaskCard } from "./card.js";
import { onPrStates, prChip } from "./pr-state.js";
import { openWorkTask } from "./decisions.js";
import { drawTaskGoal } from "./goal.js";
import {
  memoBadge,
  memosFor,
  openMemos,
  setMemoNotes,
} from "../memos/index.js";
import { installTaskDrag } from "./drag.js";
import {
  drawTaskViews,
  hideTaskPreview,
  revealTask,
  taskSort,
} from "./views.js";
import { dueChip, shortTime } from "../time.js";
export let taskBoardWork = null,
  taskBoardTasks = [];
let taskBoardRequest = 0,
  taskBoardRefresh;
export let taskView = ["board", "map", "list"].includes(
  localStorage.getItem("jipsa.task.view"),
)
  ? localStorage.getItem("jipsa.task.view")
  : "board";
let taskFilter = "all",
  taskTag = null;
/** @import { WorkTask, TaskStatus } from "../../../../packages/tasks" */
/** @type {{key:string, label:string, matches:(task:WorkTask)=>boolean}[]} */
const taskFilters = [
  { key: "all", label: "전체", matches: () => true },
  {
    key: "doing",
    label: taskStatusName("doing"),
    matches: (task) => task.status === "doing",
  },
  {
    key: "blocked",
    label: "답변 필요",
    matches: taskBlockedOpen,
  },
  {
    key: "review",
    label: "검토 대기",
    matches: (task) => task.status === "review",
  },
  {
    key: "code",
    label: "개발",
    matches: (task) => taskChangesCode(task.record),
  },
  {
    key: "reviews",
    label: "리뷰",
    matches: (task) => taskReviewsPr(task.record),
  },
];
/** @param {TaskStatus | "sent"} status */
export function taskStatusParts(status) {
  return status === "sent"
    ? { symbol: "↗", name: t("넘어감") }
    : {
        symbol: taskStatusSymbols[status],
        name: taskStatusNames[status][uiLanguage === "en" ? 1 : 0],
      };
}
export function taskStatusName(status) {
  return taskStatusParts(status).name;
}
export function taskShownStatus(task) {
  return task.record?.sent && task.status === "cancelled"
    ? "sent"
    : task.status;
}
export function taskStatusText(status) {
  const { symbol, name } = taskStatusParts(status);
  return symbol + " " + name;
}
export function taskTypeName(type) {
  return taskTypeNames[type][uiLanguage === "en" ? 1 : 0];
}
export function taskLabel(task) {
  return (
    (task.kind === "story" ? t("스토리") + " " : "") +
    "#" +
    task.number +
    " " +
    task.title
  );
}
export function showTaskBoard(work) {
  const area = $("terminal-area");
  if (!work) {
    taskDrag.cancel();
    hideTaskPreview();
    delete area.dataset.work;
    taskBoardWork = null;
    return;
  }
  area.dataset.work = work.id;
  $("task-board-title").textContent = work.title;
  $("task-work-status").textContent = workStatusText(work.status);
  $("task-work-status").className = "state-badge " + work.status;
  $("task-work-tickets").textContent = work.tickets.join(" · ");
  $("work-brief").textContent = work.brief;
  drawWorkReferences(work);
  if (taskBoardWork === work.id) return;
  taskDrag.cancel();
  hideTaskPreview();
  taskBoardWork = work.id;
  taskBoardTasks = null;
  taskFilter = "all";
  taskTag = null;
  $("work-reference-summary").closest("details").open = false;
  $("work-brief").closest("details").open = false;
  drawTaskGoal();
  drawTaskColumns();
  refreshTaskBoard().catch(error);
}
function drawWorkReferences(work) {
  $("work-reference-summary").textContent =
    t("자료·링크") + " " + JSON.parse(work.references_json).length;
  $("work-references").replaceChildren(
    ...JSON.parse(work.references_json).map((reference) => {
      const item = element("span", undefined, "task-doc");
      item.title = reference.value;
      item.append(
        reference.kind === "ticket"
          ? element("span", reference.value)
          : button(
              reference.kind === "file"
                ? reference.value.split(/[\\/]/).pop()
                : reference.value.replace(/^https?:\/\/(www\.)?/, ""),
              () => window.jipsa.open(reference.value).catch(error),
              "overview-link",
            ),
        button("×", () =>
          changeWorkReference("work_reference_remove", reference).catch(error),
        ),
      );
      return item;
    }),
  );
}
async function changeWorkReference(action, reference) {
  await rpc(action, { work_id: taskBoardWork, reference });
  await refresh();
}
$("work-reference-link").placeholder = t("링크 붙여넣기 · Enter");
$("work-reference-link").onkeydown = (event) => {
  const input = event.currentTarget;
  if (event.key !== "Enter" || event.isComposing || !input.value.trim()) return;
  event.preventDefault();
  changeWorkReference("work_reference_add", {
    kind: "link",
    value: input.value.trim(),
  }).then(() => (input.value = ""), error);
};
$("work-reference-files").onclick = async () => {
  try {
    for (const value of await window.jipsa.chooseWorkFiles())
      await changeWorkReference("work_reference_add", { kind: "file", value });
  } catch (e) {
    error(e);
  }
};
export function openWorkBoard(workId) {
  chooseWork(workId);
  return refreshTaskBoard();
}
$("conversation-task-board").onclick = () => {
  if (selectedWork) {
    chooseWork(null);
    return;
  }
  openWorkBoard(
    listing.sessions.find((session) => session.id === selected)?.work_id,
  ).catch(error);
};
export async function locateTask(workId, number) {
  await openWorkBoard(workId);
  taskFilter = "all";
  taskTag = null;
  revealTask(workId, number, taskBoardTasks, taskView);
  drawTaskColumns(true);
  const target = $("task-columns").querySelector(
    `.task-lane[data-story="${number}"] > .task-lane-head, :is(.task-card, .task-row)[data-task="${number}"]`,
  );
  if (!target) return;
  for (let parent = target.parentElement; parent; parent = parent.parentElement)
    if (parent.tagName === "DETAILS") parent.open = true;
  target.scrollIntoView({ block: "center", inline: "nearest" });
  target.classList.add("located");
  setTimeout(() => target.classList.remove("located"), 1600);
}
export async function placeTask(input) {
  try {
    await rpc("task_place", input);
  } finally {
    await refreshTaskBoard();
  }
}
export function refreshTaskBoard() {
  return (taskBoardRefresh = loadTaskBoard());
}
async function loadTaskBoard() {
  const work = taskBoardWork,
    request = ++taskBoardRequest;
  if (!work) return;
  const [result, memos] = await Promise.all([
    rpc("task_list", { work_id: work }),
    rpc("memo_list"),
  ]);
  if (request !== taskBoardRequest) return taskBoardRefresh;
  if (work !== taskBoardWork) return;
  taskBoardTasks = result.tasks;
  setMemoNotes(memos.notes);
  $("work-memos").textContent = t("메모") + " " + memosFor(work).length;
  $("work-memos").dataset.memoWork = work;
  drawTaskColumns();
}
$("work-memos").onclick = () =>
  openMemos({ work_id: taskBoardWork }).catch(error);
$("task-view").setAttribute("aria-label", t("보드·지도·목록 보기"));
for (const choice of $("task-view").children)
  choice.onclick = () => {
    taskDrag.cancel();
    taskView = choice.dataset.view;
    localStorage.setItem("jipsa.task.view", taskView);
    drawTaskColumns();
  };
$("task-filters").setAttribute("aria-label", t("Task 거르기"));
$("task-mark-key").append(
  ...[
    ["🚩", "답변 필요", "task-flag"],
    ["★", "중요", "task-important"],
    ["≡", "비고", "task-caution"],
  ].map(([mark, label, cls]) => {
    const item = element("span");
    item.append(element("span", mark, cls), " " + t(label));
    return item;
  }),
);
export function drawTaskBoardCount() {
  const tasks = taskBoardTasks || [],
    cards = tasks.filter((task) => task.kind === "task");
  $("task-board-count").textContent = [
    t("스토리") + " " + tasks.filter((task) => task.kind === "story").length,
    "Task " + cards.length,
    taskStatusName("done") +
      " " +
      cards.filter((task) => task.status === "done").length,
    taskStatusName("cancelled") +
      " " +
      cards.filter((task) => task.status === "cancelled").length,
    t("업무 문서") +
      " " +
      new Set(
        documentVersions
          .filter((doc) => doc.work_id === taskBoardWork)
          .map((doc) => doc.document_id),
      ).size,
  ].join(" · ");
}
export function drawTaskColumns(force = false) {
  if (taskDrag.active) return;
  drawTaskBoardCount();
  const host = $("task-columns");
  const signature = JSON.stringify([
    taskBoardWork,
    taskBoardTasks,
    uiLanguage,
    taskView,
    taskFilter,
    taskTag,
    taskSort,
    deployMarks(taskBoardWork),
    memosFor(taskBoardWork),
  ]);
  if (!force && host.dataset.signature === signature) return;
  hideTaskPreview();
  host.dataset.signature = signature;
  for (const choice of $("task-view").children)
    choice.setAttribute(
      "aria-pressed",
      String(choice.dataset.view === taskView),
    );
  const tasks = taskBoardTasks || [],
    cards = tasks.filter((task) => task.kind === "task"),
    tags = knownTags(tasks),
    tagged = (tag) => (task) =>
      task.record.tags.includes(tag) ||
      !!tasks
        .find((story) => story.number === task.story)
        ?.record.tags.includes(tag);
  if (!tags.includes(taskTag)) taskTag = null;
  $("task-filters").replaceChildren(
    ...taskFilters.map(({ key, label, matches }) => {
      const choice = button(t(label), () => {
        taskFilter = key;
        drawTaskColumns();
      });
      choice.dataset.filter = key;
      choice.setAttribute("aria-pressed", String(taskFilter === key));
      choice.append(
        element(
          "span",
          " " + cards.filter(matches).length,
          "task-filter-count",
        ),
      );
      return choice;
    }),
    ...tags.map((tag) => {
      const choice = button(
        "#" + tag,
        () => {
          taskTag = taskTag === tag ? null : tag;
          drawTaskColumns();
        },
        "task-tag-filter",
      );
      choice.dataset.tag = tag;
      choice.setAttribute("aria-pressed", String(taskTag === tag));
      choice.append(
        element(
          "span",
          " " + cards.filter(tagged(tag)).length,
          "task-filter-count",
        ),
      );
      return choice;
    }),
  );
  const matches = taskFilters.find(({ key }) => key === taskFilter).matches;
  drawTaskViews(host, tasks, {
    work: taskBoardWork,
    view: taskView,
    matches: taskTag
      ? (task) => matches(task) && tagged(taskTag)(task)
      : matches,
  });
  $("task-board-empty").hidden = !taskBoardTasks || taskBoardTasks.length > 0;
}
const taskDrag = installTaskDrag($("task-columns"), {
  read: () => ({
    work: taskBoardWork,
    view: taskView,
    tasks: taskBoardTasks || [],
  }),
  save: placeTask,
  draw: () => drawTaskColumns(),
  start: hideTaskPreview,
});
export function handoverText(
  task,
  side,
  status = side === "sent" && task.sent_status,
) {
  const link = task.record[side],
    work = (listing.works || []).find((item) => item.id === link.work_id),
    where = (work?.title ?? "") + " #" + link.number,
    to = /[036]$/.test(String(link.number)) ? "으로" : "로";
  return (
    (side === "sent"
      ? "↗ " +
        (uiLanguage === "en" ? "Went to " + where : where + to + " 넘어감")
      : "↙ " +
        (uiLanguage === "en" ? "Came from " + where : where + "에서 넘어옴")) +
    (status ? " · " + taskStatusName(status) : "")
  );
}
function handoverChip(task, side) {
  const link = task.record[side];
  return originChip(handoverText(task, side), () =>
    openWorkTask(link.work_id, link.number).catch(error),
  );
}
function taskStar(task) {
  if (!task.important) return [];
  const mark = element("span", "★", "task-important");
  mark.title = needsConfirmation(task)
    ? t("★ AI는 닫기 전에 나에게 묻습니다")
    : t("중요");
  return [mark];
}
export function taskMarks(task) {
  const marks = taskStar(task);
  const note = task.record?.note ?? task.note;
  if (note) {
    const mark = element("span", "≡", "task-caution");
    mark.title = note;
    marks.push(mark);
  }
  if (task.blocked) marks.push(element("span", "🚩", "task-flag"));
  return marks;
}
export function taskChildren(task) {
  const children = (taskBoardTasks || []).filter(
    (item) => item.parent === task.number,
  );
  return children.length
    ? [
        element(
          "span",
          t("하위 Task") +
            " " +
            taskCount(children).done +
            "/" +
            taskCount(children).total,
          "task-children",
        ),
      ]
    : [];
}
export function taskDue(task) {
  return task.record.due && !taskClosed(task) ? [dueChip(task.record.due)] : [];
}
export function taskPr(task) {
  return prChip(task.work_id, task.number);
}
export function taskCard(task) {
  const card = button("", () => openTaskCard(task), "task-card");
  card.dataset.task = task.number;
  const stuck = memosFor(taskBoardWork, task.number);
  if (stuck.length) card.append(memoBadge(stuck));
  card.dataset.status = taskShownStatus(task);
  if (task.blocked) card.classList.add("blocked");
  const top = element("span", undefined, "task-card-top");
  top.append(element("span", "#" + task.number));
  if (task.record.type !== "general")
    top.append(element("span", taskTypeName(task.record.type), "task-type"));
  top.append(...taskMarks(task), ...taskDue(task), ...taskPr(task));
  card.append(top, element("span", task.title, "task-title"));
  if (task.record.tags.length) card.append(tagChips(task.record.tags));
  if (task.parent)
    card.append(element("span", "↳ #" + task.parent, "task-parent"));
  card.append(...taskChildren(task));
  const subtasks = task.record.subtasks;
  if (subtasks.length)
    card.append(
      element(
        "span",
        t("체크리스트") +
          " " +
          subtasks.filter((item) => item.done).length +
          "/" +
          subtasks.length,
        "task-checklist-count",
      ),
    );
  if (task.status !== "cancelled")
    card.append(
      ...subtasks
        .filter((item) => !item.done)
        .map((item) => element("span", "☐ " + item.title, "task-check-item")),
    );
  if (task.blocked)
    card.append(element("span", "🚩 " + task.blocked, "task-blocked"));
  else if (task.status === "review" && task.evidence)
    card.append(element("span", task.evidence, "task-evidence"));
  if (task.status === "done")
    card.append(
      element(
        "span",
        t(task.done_by === "user" ? "내가 완료" : "AI가 완료") +
          " · " +
          shortTime(task.done_at),
        "task-done",
      ),
    );
  if (task.status === "cancelled") {
    card.classList.add("cancelled");
    card.append(
      ...(task.record.sent
        ? []
        : [element("span", task.evidence, "task-evidence")]),
      task.record.sent
        ? handoverChip(task, "sent")
        : element(
            "span",
            taskStatusName("cancelled") + " · " + shortTime(task.done_at),
            "task-done",
          ),
    );
  }
  if (task.record.received) card.append(handoverChip(task, "received"));
  const chip = task.kind === "task" && deployChip(task.work_id, task.number);
  if (chip) card.append(chip, deployServiceLine(task.work_id, task.number));
  return card;
}
$("task-new").onclick = () => openTaskCard(null);
$("story-new").onclick = () =>
  openTaskCard(null, taskBoardWork, documentVersions, taskBoardTasks, "story");
exposeToScripts(
  { locateTask, openWorkBoard, refreshTaskBoard },
  { taskBoardTasks: () => taskBoardTasks, taskBoardWork: () => taskBoardWork },
);
onPrStates(() => drawTaskColumns(true));
