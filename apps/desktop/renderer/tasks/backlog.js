import {
  $,
  button,
  element,
  exposeToScripts,
  listing,
  rpc,
} from "../common.js";
import { uiLanguage } from "../i18n.js";
import { openWorkTask, workGroup } from "./decisions.js";
import { changedTime } from "../time.js";
import { taskLabel } from "./index.js";
const openBacklogWorks = new Set();
export async function refreshBacklog() {
  const { tasks } = await rpc("task_backlog"),
    host = $("backlog"),
    works = new Map((listing.works || []).map((work) => [work.id, work])),
    items = tasks.filter((task) => works.has(task.work_id)),
    signature = JSON.stringify([
      items,
      items.map((task) => works.get(task.work_id).title),
      uiLanguage,
      new Date().toDateString(),
    ]);
  if (host.dataset.signature === signature) return;
  host.dataset.signature = signature;
  host.hidden = !items.length;
  $("backlog-count").textContent = String(items.length);
  const groups = new Map();
  for (const task of items)
    groups.set(task.work_id, [...(groups.get(task.work_id) || []), task]);
  $("backlog-list").replaceChildren(
    ...[...groups].map(([work, tasks]) => {
      const group = workGroup(
        work,
        works.get(work).title,
        tasks.length,
        openBacklogWorks,
      );
      group.append(
        ...tasks.map((task) => {
          const item = button(
            "",
            () => openWorkTask(task.work_id, task.number),
            "item decision-item backlog-item",
          );
          item.append(
            element("span", taskLabel(task), "decision-title"),
            element("span", changedTime(task.updated), "decision-meta"),
          );
          return item;
        }),
      );
      return group;
    }),
  );
}
exposeToScripts({ refreshBacklog }, {});
