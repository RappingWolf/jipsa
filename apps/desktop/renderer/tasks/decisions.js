import {
  $,
  button,
  element,
  exposeToScripts,
  listing,
  rememberOpen,
  rpc,
} from "../common.js";
import { t, uiLanguage } from "../i18n.js";
import { openTaskCard } from "./card.js";
import { openWorkBoard, taskLabel } from "./index.js";
import { elapsed } from "../time.js";
let myDecisions = [];
const openDecisionWorks = new Set();
export async function refreshMyDecisions() {
  myDecisions = (await rpc("task_attention")).tasks;
  drawMyDecisions();
}
function decisionItem(task) {
  const item = button(
    "",
    () => openWorkTask(task.work_id, task.number),
    "item decision-item",
  );
  const meta = element(
    "span",
    task.answered
      ? t("답 넣음 · AI가 이어갈 차례")
      : t(task.blocked ? "답 기다림" : "확인하면 끝남") + " · ",
    task.blocked ? "decision-ask" : "decision-meta",
  );
  if (!task.answered) {
    const since = element("span", elapsed(task.updated));
    since.dataset.since = task.updated;
    meta.append(since, uiLanguage === "ko" ? "째" : "");
  }
  item.append(element("span", taskLabel(task), "decision-title"), meta);
  item.title = task.blocked || task.criteria;
  return item;
}
export function workGroup(work, title, count, opened) {
  const group = element("details", undefined, "decision-group");
  rememberOpen(group, opened, work);
  const summary = element("summary");
  summary.append(
    element("span", title, "decision-work"),
    button(t("보드로 가기"), () => openWorkBoard(work), "decision-board"),
    element("span", String(count), "folder-count"),
  );
  group.append(summary);
  return group;
}
function drawMyDecisions() {
  const host = $("my-decisions");
  const works = new Map((listing.works || []).map((work) => [work.id, work]));
  const items = myDecisions.filter((task) => works.has(task.work_id));
  const signature = JSON.stringify([
    items,
    items.map((task) => works.get(task.work_id).title),
    uiLanguage,
  ]);
  if (host.dataset.signature === signature) return;
  host.dataset.signature = signature;
  host.hidden = !items.length;
  $("my-decisions-count").textContent = String(items.length);
  const asks = items.filter((task) => task.blocked && !task.answered);
  $("my-decisions-asks").textContent = asks.length
    ? t("답하기") + " " + asks.length
    : "";
  const groups = new Map();
  for (const task of items)
    groups.set(task.work_id, [...(groups.get(task.work_id) || []), task]);
  $("my-decisions-list").replaceChildren(
    ...[...groups].map(([work, tasks]) => {
      const group = workGroup(
          work,
          works.get(work).title,
          tasks.length,
          openDecisionWorks,
        ),
        summary = group.firstChild;
      const waiting = asks.filter((task) => task.work_id === work);
      if (waiting.length)
        summary.append(
          element(
            "span",
            t("답하기") + " " + waiting.length + " · " + waiting[0].title,
            "decision-ask",
          ),
        );
      group.append(...tasks.map(decisionItem));
      return group;
    }),
  );
}
export async function openWorkTask(workId, number) {
  const [{ tasks }, { documents }] = await Promise.all([
    rpc("task_list", { work_id: workId }),
    rpc("document_list", { work_id: workId }),
  ]);
  const task = tasks.find((item) => item.number === number);
  if (task) openTaskCard(task, workId, documents, tasks);
}
exposeToScripts({ openWorkTask, refreshMyDecisions }, {});
