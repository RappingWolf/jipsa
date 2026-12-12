import { button, element, error, rememberOpen } from "../common.js";
import { storyDeploys } from "../deploys/index.js";
import { t } from "../i18n.js";
import { openTaskCard } from "./card.js";
import { taskLinkButton } from "./card-header.js";
import {
  drawTaskColumns,
  handoverText,
  placeTask,
  taskBoardTasks,
  taskCard,
  taskCaution,
  taskDue,
  taskPr,
  taskStatusName,
  taskStatusText,
  taskTypeName,
} from "./index.js";
import {
  criteriaLines,
  taskBlockedOpen,
  taskClosed,
  taskCount,
  taskListRank,
  taskStatuses,
} from "../packages/tasks/shared.js";
import { linkedText, taskResultNames } from "./reply.js";
import { memoBadge, memoStuck, memosFor } from "../memos/index.js";
import { shortTime } from "../time.js";

export function taskColumnStatus(task) {
  return task.status === "cancelled" ? "done" : task.status;
}
export const taskSort = { by: "status", direction: 1 };
const statuses = taskStatuses.filter(
  (status) => taskColumnStatus({ status }) === status,
);
const folds = new Map(),
  openClosedStories = new Set();
const position = (task) => task.position ?? task.number;
const foldKey = (work, view, number) => [work, view, number].join(":");

function rememberFold(details, key, initial) {
  details.dataset.fold = key;
  details.open = folds.get(key) ?? initial;
  details.ontoggle = () => {
    if (details.isConnected) folds.set(key, details.open);
  };
}
export function revealTask(work, number, tasks, view) {
  const task = tasks?.find((item) => item.number === number);
  if (!task) return;
  const story = task.kind === "story" ? task.number : task.story;
  folds.set(foldKey(work, view, story), false);
  openClosedStories.add(work);
}
function storyHead(story, tasks, lane, context) {
  const head = element("header", undefined, "task-lane-head");
  if (!story) {
    head.append(element("h3", t("스토리 없음"), "task-title"));
    if (context.view !== "map") storyCounts(head, tasks, null, context);
    return head;
  }
  const key = foldKey(context.work, context.view, story.number),
    top = element("div", undefined, "task-story-kicker"),
    tools = element("div", undefined, "task-story-tools"),
    handle = element("span", "⠿", "task-story-handle");
  handle.setAttribute(
    "aria-label",
    t("스토리 순서 끌기") + " · #" + story.number,
  );
  handle.title = t("끌어서 스토리 순서 바꾸기");
  top.append(
    handle,
    element(
      "span",
      t("스토리") + " #" + story.number + " · " + taskStatusName(story.status),
    ),
  );
  if (story.important) top.append(element("span", "★", "task-important"));
  if (story.record.note) top.append(taskCaution(story));
  top.append(...taskDue(story), ...taskPr(story));
  const title = button(
      story.title,
      () => openTaskCard(story),
      "task-title task-story-title",
    ),
    counted = taskCount(tasks),
    progress = element(
      "span",
      t("완료") + " " + counted.done + "/" + counted.total,
      "task-lane-progress",
    );
  const stuck = memosFor(story.work_id, story.number);
  if (stuck.length) {
    const papers = element("div", undefined, "memo-stuck-row");
    papers.append(...stuck.map(memoStuck));
    tools.append(papers);
  }
  tools.append(...storyDeploys(story.work_id, story.number));
  tools.append(taskLinkButton(story.work_id, story.number));
  head.onclick = (event) => {
    if (!event.target.closest("button, a, select, .task-story-handle"))
      openTaskCard(story);
  };
  if (context.view === "map") {
    tools.append(
      button(t("완료 조건"), () => openTaskCard(story), "task-criteria-link"),
    );
    head.append(top, title, progress, tools);
    return head;
  }
  const fold = button(
    "",
    () => {
      folds.set(key, !lane.classList.contains("collapsed"));
      updateFold();
    },
    "task-story-fold",
  );
  const updateFold = () => {
    const collapsed = folds.get(key) ?? false;
    lane.classList.toggle("collapsed", collapsed);
    fold.textContent = collapsed ? "›" : "⌄";
    fold.setAttribute("aria-expanded", String(!collapsed));
    fold.setAttribute(
      "aria-label",
      t(collapsed ? "스토리 펼치기" : "스토리 접기") + " · #" + story.number,
    );
  };
  updateFold();
  tools.append(fold);
  head.append(top, tools, title, progress);
  if (story.record.why) {
    const why = element("p", undefined, "task-story-why");
    why.append(element("span", t("왜 하는지")), " " + story.record.why);
    head.append(why);
  }
  storyCounts(head, tasks, story.number, context);
  return head;
}
function storyCounts(head, tasks, story, context) {
  const counts = element("div", undefined, "task-story-counts");
  for (const status of statuses) {
    const count = element(
      "span",
      taskStatusText(status) +
        " " +
        tasks.filter((task) => task.status === status).length,
    );
    count.dataset.status = status;
    counts.append(count);
  }
  head.append(counts);
  const cancelled = tasks.filter((task) => task.status === "cancelled");
  if (!cancelled.length) return;
  const key =
      foldKey(context.work, context.view, story ?? "loose") + ":cancelled",
    list = element("div", undefined, "task-cancelled-list"),
    toggle = button(
      taskStatusName("cancelled") + " " + cancelled.length,
      () => {
        folds.set(key, list.hidden);
        update();
      },
      "task-cancelled-toggle",
    );
  list.id = "task-cancelled-" + (story ?? "loose");
  toggle.setAttribute("aria-controls", list.id);
  toggle.dataset.status = "cancelled";
  const update = () => {
    list.hidden = !(folds.get(key) ?? false);
    toggle.setAttribute("aria-expanded", String(!list.hidden));
  };
  update();
  for (const task of cancelled) {
    const reason = task.record.sent
        ? handoverText(task, "sent", null)
        : task.evidence,
      row = button(
        "#" + task.number + " " + task.title + " — " + reason,
        () => openTaskCard(task),
        "task-cancelled-item",
      );
    row.dataset.cancelledTask = task.number;
    list.append(row);
  }
  counts.append(toggle);
  head.append(list);
}
function attentionGroup(tasks, story, context) {
  const groups = [
    ["blocked", "답변 필요", "🚩", tasks.filter(taskBlockedOpen)],
    [
      "review",
      "검토 대기",
      "★",
      tasks.filter((task) => task.status === "review"),
    ],
    [
      "warn",
      "비고",
      "≡",
      tasks.filter((task) => !taskClosed(task) && task.record.note),
    ],
  ].filter(([, , , items]) => items.length);
  if (!groups.length) return null;
  const group = element("details", undefined, "task-attention"),
    key =
      foldKey(context.work, context.view, story?.number ?? "loose") +
      ":attention";
  rememberFold(group, key, context.view === "board");
  group.append(
    element(
      "summary",
      groups
        .map(([, name, , items]) => t(name) + " " + items.length)
        .join(" · "),
    ),
  );
  const entries = [...new Set(groups.flatMap(([, , , items]) => items))].sort(
    (a, b) => position(a) - position(b) || a.number - b.number,
  );
  for (const task of entries) {
    const kinds = groups.filter(([, , , items]) => items.includes(task)),
      has = (kind) => kinds.some(([name]) => name === kind),
      item = element("details", undefined, "task-attention-item"),
      summary = element("summary"),
      facts = element("dl", undefined, "task-attention-facts"),
      chips = element("span", undefined, "task-attention-kinds"),
      preview = has("blocked")
        ? task.blocked
        : task.record.note || task.evidence || task.record.did;
    summary.title = t("끌어서 항목 순서 바꾸기");
    item.dataset.attention = kinds[0][0];
    item.dataset.attentionTask = task.number;
    rememberFold(item, key + ":" + task.number, false);
    for (const [kind, name, symbol] of kinds) {
      const chip = element(
        "span",
        symbol + " " + t(name),
        "task-attention-kind",
      );
      chip.dataset.attention = kind;
      chips.append(chip);
    }
    summary.append(
      chips,
      element(
        "span",
        "#" + task.number + " " + task.title,
        "task-attention-title",
      ),
      element("span", preview, "task-attention-preview"),
    );
    const fact = (label, value) => {
      if (value) facts.append(element("dt", t(label)), linkedText("dd", value));
    };
    if (has("blocked")) {
      fact("AI 질문", task.blocked);
      fact("왜 하는지", task.record.why);
    }
    if (has("review")) {
      fact("한 일", task.record.did);
      const results = element("dd", undefined, "task-attention-results");
      criteriaLines(task.criteria).forEach((line, index) => {
        results.append(element("p", line));
        const result = task.record.results.find(
          (entry) => entry.line === index + 1,
        );
        if (result) {
          const answer = linkedText("p", result.text);
          answer.prepend(
            element(
              "span",
              "→ " + t(taskResultNames[result.state]) + " · ",
              "task-result " + result.state,
            ),
          );
          results.append(answer);
        }
      });
      facts.append(element("dt", t("완료 조건")), results);
      fact("볼 곳", task.record.see.join("\n"));
      if (task.evidence !== preview) fact("근거", task.evidence);
    }
    fact("비고", task.record.note);
    item.append(
      summary,
      facts,
      button(
        t(has("blocked") ? "답하기" : "카드 열기"),
        () => openTaskCard(task),
        "task-attention-open",
      ),
    );
    group.append(item);
  }
  return group;
}
function taskColumns(host, tasks, map = false) {
  for (const status of statuses) {
    const items = tasks.filter(
        (task) => (map ? task.status : taskColumnStatus(task)) === status,
      ),
      column = element("section", undefined, "task-column");
    column.dataset.status = status;
    const head = element("h3", undefined, "task-column-head");
    head.append(
      element("span", taskStatusText(status)),
      element("span", String(items.length), "task-column-count"),
    );
    column.append(head, ...items.map(map ? taskChip : taskCard));
    host.append(column);
  }
}
function rowOrder(a, b) {
  const primary =
    taskSort.by === "updated"
      ? a.updated - b.updated
      : taskListRank[a.status] - taskListRank[b.status];
  return (
    primary * taskSort.direction ||
    position(a) - position(b) ||
    a.number - b.number
  );
}
function taskRows(host, tasks) {
  const list = element("div", undefined, "task-list"),
    head = element("div", undefined, "task-list-head");
  list.setAttribute("role", "table");
  list.setAttribute("aria-label", t("Task 목록"));
  head.setAttribute("role", "row");
  for (const [label, by] of [
    ["번호"],
    ["제목"],
    ["상태", "status"],
    ["하위 Task"],
    ["마지막 수정", "updated"],
  ]) {
    const cell = element("div");
    cell.setAttribute("role", "columnheader");
    if (by) {
      const sort = button(
        t(label) +
          (taskSort.by === by ? (taskSort.direction === 1 ? " ↑" : " ↓") : ""),
        () => {
          taskSort.direction = taskSort.by === by ? -taskSort.direction : 1;
          taskSort.by = by;
          drawTaskColumns();
        },
      );
      sort.dataset.sort = by;
      cell.setAttribute(
        "aria-sort",
        taskSort.by === by
          ? taskSort.direction === 1
            ? "ascending"
            : "descending"
          : "none",
      );
      cell.append(sort);
    } else cell.textContent = t(label);
    head.append(cell);
  }
  list.append(head, ...[...tasks].sort(rowOrder).map(taskRow));
  host.append(list);
}
function taskRow(task) {
  const row = element("div", undefined, "task-row"),
    title = element("span", undefined, "task-row-title"),
    copy = element("span", undefined, "task-row-copy"),
    statusCell = element("span"),
    subtasks = (taskBoardTasks || []).filter(
      (item) => item.parent === task.number,
    );
  row.dataset.task = task.number;
  row.dataset.status = task.status;
  row.setAttribute("role", "row");
  row.tabIndex = 0;
  if (task.status === "cancelled") row.classList.add("cancelled");
  if (task.important) copy.append(element("span", "★", "task-important"));
  if (task.record.note) copy.append(taskCaution(task));
  if (task.blocked) copy.append(element("span", "🚩", "task-flag"));
  copy.append(...taskDue(task), ...taskPr(task));
  if (task.record.type !== "general")
    copy.append(element("span", taskTypeName(task.record.type), "task-type"));
  copy.append(element("span", task.title, "task-title"));
  title.append(copy);
  const rowMemos = memosFor(task.work_id, task.number);
  if (rowMemos.length) title.append(memoBadge(rowMemos));
  if (task.parent)
    title.append(element("span", "↳ #" + task.parent, "task-parent"));
  if (task.blocked) title.append(element("span", task.blocked, "task-blocked"));
  const status = button(
    taskStatusText(task.status) + " ⌄",
    () => {
      const select = element("select", undefined, "task-row-status");
      select.setAttribute("aria-label", t("상태") + " · #" + task.number);
      if (task.status === "cancelled") {
        const current = new Option(
          taskStatusName("cancelled"),
          "cancelled",
          true,
          true,
        );
        current.disabled = true;
        select.add(current);
      }
      for (const choice of statuses)
        select.add(new Option(taskStatusName(choice), choice));
      select.value = task.status;
      select.onchange = async () => {
        select.disabled = true;
        try {
          await placeTask({
            work_id: task.work_id,
            number: task.number,
            status: select.value,
          });
        } catch (e) {
          error(e);
        } finally {
          if (select.isConnected) statusCell.replaceChildren(status);
        }
      };
      select.onblur = () => {
        if (!select.disabled) statusCell.replaceChildren(status);
      };
      select.onkeydown = (event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          statusCell.replaceChildren(status);
          status.focus();
        }
      };
      statusCell.replaceChildren(select);
      select.focus();
    },
    "task-row-status",
  );
  statusCell.append(status);
  row.append(
    element("span", "#" + task.number, "task-row-number"),
    title,
    statusCell,
    element(
      "span",
      subtasks.length
        ? taskCount(subtasks).done + "/" + taskCount(subtasks).total
        : "",
      "task-subtask",
    ),
    element("span", shortTime(task.updated), "task-row-time"),
  );
  for (const cell of row.children) cell.setAttribute("role", "cell");
  row.onclick = (event) => {
    if (!event.target.closest("button, select, a")) openTaskCard(task);
  };
  row.onkeydown = (event) => {
    if (event.target === row && ["Enter", " "].includes(event.key)) {
      event.preventDefault();
      openTaskCard(task);
    }
  };
  return row;
}
function taskLane(story, all, context) {
  const tasks = all.filter(
      (task) => task.kind === "task" && task.story === (story?.number ?? null),
    ),
    visible = tasks.filter(context.matches),
    lane = element("section", undefined, "task-lane");
  if (story) lane.dataset.story = story.number;
  if (story && taskClosed(story)) lane.dataset.closed = "true";
  lane.append(storyHead(story, tasks, lane, context));
  if (context.view !== "map") {
    const attention = attentionGroup(visible, story, context);
    if (attention) lane.append(attention);
  }
  if (context.view === "list") taskRows(lane, visible);
  else {
    const columns = element("div", undefined, "task-lane-columns");
    taskColumns(columns, visible, context.view === "map");
    lane.append(columns);
  }
  return lane;
}
export function drawTaskViews(host, tasks, context) {
  for (const details of host.querySelectorAll("details[data-fold]"))
    folds.set(details.dataset.fold, details.open);
  host.replaceChildren();
  host.className = "task-columns task-lanes";
  host.dataset.view = context.view;
  const stories = tasks
      .filter((task) => task.kind === "story")
      .sort((a, b) => position(a) - position(b) || a.number - b.number),
    lane = (story) => taskLane(story, tasks, context);
  if (context.view === "map") {
    const head = element("div", undefined, "task-map-head");
    head.append(element("span", t("스토리 지도")));
    for (const status of statuses) {
      const cell = element(
        "span",
        taskStatusText(status) +
          " " +
          tasks.filter(
            (task) =>
              task.kind === "task" &&
              context.matches(task) &&
              task.status === status,
          ).length,
      );
      cell.dataset.status = status;
      head.append(cell);
    }
    host.append(head, ...stories.map(lane), lane(null));
    const cancelled = tasks.filter(
      (task) =>
        task.kind === "task" &&
        task.status === "cancelled" &&
        context.matches(task),
    );
    if (cancelled.length) {
      const footer = element("div", undefined, "task-map-cancelled");
      footer.append(
        element("span", taskStatusName("cancelled") + " " + cancelled.length),
        ...cancelled.map(taskChip),
      );
      host.append(footer);
    }
  } else {
    host.append(...stories.filter((story) => !taskClosed(story)).map(lane));
    const done = stories.filter(taskClosed);
    if (done.length) {
      const archive = element("details", undefined, "task-lanes-closed");
      rememberOpen(archive, openClosedStories, context.work);
      if (
        tasks.some(
          (task) =>
            !taskClosed(task) &&
            done.some((story) => story.number === task.story),
        )
      )
        archive.open = true;
      archive.append(
        element("summary", t("닫힌 스토리") + " · " + done.length),
        ...done.map(lane),
      );
      host.append(archive);
    }
    host.append(lane(null));
  }
}
const preview = element("div", undefined, "task-map-preview");
preview.id = "task-map-preview";
preview.setAttribute("popover", "manual");
preview.setAttribute("role", "tooltip");
document.body.append(preview);
let previewTimer;
export function hideTaskPreview() {
  clearTimeout(previewTimer);
  preview.hidePopover();
}
preview.onpointerenter = () => clearTimeout(previewTimer);
preview.onpointerleave = hideTaskPreview;
addEventListener("blur", hideTaskPreview);
document.addEventListener("scroll", hideTaskPreview, true);
function taskChip(task) {
  const chip = button(
      "",
      () => {
        hideTaskPreview();
        return openTaskCard(task);
      },
      "task-card task-map-chip",
    ),
    copy = element("span", undefined, "task-chip-copy"),
    marks = element("span", undefined, "task-chip-marks");
  chip.dataset.task = task.number;
  chip.dataset.status = task.status;
  chip.classList.toggle("cancelled", task.status === "cancelled");
  copy.append(
    element("span", "#" + task.number + " ", "task-chip-number"),
    element("span", task.title, "task-title"),
  );
  if (task.record.type !== "general")
    marks.append(element("span", taskTypeName(task.record.type), "task-type"));
  if (task.important) marks.append(element("span", "★", "task-important"));
  if (task.record.note) marks.append(taskCaution(task));
  if (task.blocked) marks.append(element("span", "🚩", "task-flag"));
  if (task.parent)
    copy.append(element("span", " ↳ #" + task.parent, "task-parent"));
  const children = (taskBoardTasks || []).filter(
    (item) => item.parent === task.number,
  );
  if (children.length)
    copy.append(
      element(
        "span",
        t("하위 Task") +
          " " +
          taskCount(children).done +
          "/" +
          taskCount(children).total,
        "task-subtask",
      ),
    );
  const chipMemos = memosFor(task.work_id, task.number);
  if (chipMemos.length) marks.append(memoBadge(chipMemos));
  chip.append(copy, marks);
  chip.setAttribute("aria-describedby", preview.id);
  const show = () => {
    if (document.body.classList.contains("task-dragging")) return;
    clearTimeout(previewTimer);
    const card = taskCard(task);
    for (const node of card.querySelectorAll(".task-subtask")) node.remove();
    const meta = element(
      "div",
      taskStatusText(task.status) +
        " · " +
        (task.story ? t("스토리") + " #" + task.story : t("스토리 없음")),
      "task-preview-meta",
    );
    preview.replaceChildren(meta, ...card.childNodes);
    if (task.status === "done" && task.evidence) {
      const evidence = linkedText("p", task.evidence);
      evidence.className = "task-evidence";
      preview.append(evidence);
    }
    if (task.record.subtasks.length) {
      const list = element("div", undefined, "task-preview-subtasks");
      list.append(
        element(
          "span",
          t("체크리스트") +
            " " +
            task.record.subtasks.filter((item) => item.done).length +
            "/" +
            task.record.subtasks.length,
        ),
      );
      for (const item of task.record.subtasks)
        list.append(
          element(
            "span",
            (item.done ? "☑ " : "☐ ") + item.title,
            item.done ? "done" : "",
          ),
        );
      preview.append(list);
    }
    if (task.record.note)
      preview.append(
        element("p", t("비고") + " · " + task.record.note, "task-preview-warn"),
      );
    preview.showPopover();
    const rect = chip.getBoundingClientRect(),
      box = preview.getBoundingClientRect();
    preview.style.left =
      Math.max(
        8,
        Math.min(
          innerWidth - box.width - 8,
          rect.left + (rect.width - box.width) / 2,
        ),
      ) + "px";
    preview.style.top =
      Math.max(
        8,
        rect.bottom + box.height + 12 > innerHeight
          ? rect.top - box.height - 8
          : rect.bottom + 8,
      ) + "px";
  };
  chip.onpointerenter = show;
  chip.onfocus = show;
  chip.onpointerleave = () => {
    previewTimer = setTimeout(hideTaskPreview, 160);
  };
  chip.onblur = hideTaskPreview;
  chip.onpointerdown = hideTaskPreview;
  return chip;
}
