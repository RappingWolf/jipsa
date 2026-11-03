import { button, element } from "../common.js";
import { t } from "../i18n.js";
import {
  taskCount,
  taskStatuses,
  taskTitleMaxLength,
} from "../packages/tasks/shared.js";
import { taskStatusName } from "./index.js";
import { reorder, section } from "./card-parts.js";
import { openTaskCard } from "./card.js";
function progressBar(done, total) {
  const bar = element("span", undefined, "paper-progress");
  bar.style.setProperty("--done", total ? done / total : 0);
  return bar;
}
export function taskChildren(card) {
  const { task, kind, work, versions, body, save, navigate, linkCard } = card;
  const children = card.tasks.filter(
    (item) =>
      item.kind === "task" &&
      (kind === "story"
        ? item.story === task.number
        : item.parent === task.number),
  );
  const childList = element("div", undefined, "paper-children");
  childList.append(...children.map((item) => linkCard(item)));
  const childCount = taskCount(children);
  const childSection = section(
    kind === "story" ? "이 스토리의 Task" : "하위 Task",
    childList,
    "paper-divider",
  );
  if (kind === "story") {
    const counted = taskCount(children);
    childSection.firstChild.append(
      element("small", t("완료") + " " + counted.done + "/" + counted.total),
      progressBar(counted.done, counted.total),
    );
    const counts = element("div", undefined, "paper-status-counts");
    for (const status of taskStatuses) {
      const count = element("span", taskStatusName(status) + " ");
      count.append(
        element(
          "b",
          String(children.filter((item) => item.status === status).length),
        ),
      );
      counts.append(count);
    }
    childSection.insertBefore(counts, childList);
  } else {
    childSection.firstChild.append(
      element("small", childCount.done + "/" + childCount.total),
      element(
        "span",
        t("모두 닫혀야 이 Task를 검토·완료로 바꿀 수 있습니다"),
        "paper-head-hint",
      ),
    );
    const add = element("div", undefined, "paper-children-add");
    if (!children.length)
      add.append(element("span", t("연결된 하위 Task 없음"), "muted"));
    add.append(
      button(
        t("＋ 하위 Task"),
        () =>
          navigate(() =>
            openTaskCard(null, work, versions, card.tasks, "task", task.number),
          ),
        "paper-text-button",
      ),
    );
    childList.append(add);
  }
  body.append(childSection);
  const checks = element("div", undefined, "paper-checklist"),
    checkCount = element("small", "", "paper-checklist-count"),
    checkBar = progressBar(0, 0);
  const saveChecks = async (patch) => {
    checks.inert = true;
    try {
      await save(patch);
      drawChecks();
    } finally {
      checks.inert = false;
    }
  };
  const add = element("input");
  add.placeholder = t("＋ 체크 항목 추가");
  add.setAttribute("aria-label", t("체크 항목 추가"));
  add.maxLength = taskTitleMaxLength;
  add.dataset.draft = "check";
  add.onkeydown = async (event) => {
    if (event.key !== "Enter" || event.isComposing || !add.value.trim()) return;
    event.preventDefault();
    add.disabled = true;
    try {
      await saveChecks({
        subtasks: [
          ...card.current.record.subtasks,
          { title: add.value.trim(), done: false },
        ],
      });
      add.value = "";
      add.disabled = false;
      add.focus();
    } catch {}
  };
  const addRow = element("div", undefined, "paper-check-add");
  addRow.append(add, element("span", "↵", "paper-enter-hint"));
  const drawChecks = () => {
    const items = card.current.record.subtasks;
    checks.replaceChildren();
    const list = element("div");
    items.forEach((item, index) => {
      const row = element("div", undefined, "paper-check-row"),
        check = element("input");
      check.type = "checkbox";
      check.checked = item.done;
      check.onchange = () => {
        const next = card.current.record.subtasks.map((entry, at) =>
          at === index ? { ...entry, done: check.checked } : entry,
        );
        saveChecks({ subtasks: next }).catch(() => {});
      };
      const label = element("label");
      label.append(check, document.createTextNode(item.title));
      row.append(
        label,
        button(
          "×",
          () =>
            saveChecks({
              subtasks: card.current.record.subtasks.filter(
                (_, at) => at !== index,
              ),
            }),
          "paper-remove",
        ),
      );
      list.append(row);
    });
    reorder(list, items, (subtasks) =>
      saveChecks({ subtasks }).catch(() => {}),
    );
    const done = items.filter((item) => item.done).length;
    checkCount.textContent = done + "/" + items.length;
    checkBar.hidden = !items.length;
    checkBar.style.setProperty(
      "--done",
      items.length ? done / items.length : 0,
    );
    checks.append(list, addRow);
  };
  drawChecks();
  if (kind === "task") {
    const checkSection = section("체크리스트", checks);
    checkSection.firstChild.append(checkCount, checkBar);
    body.append(checkSection);
  }
}
