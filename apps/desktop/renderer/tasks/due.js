import {
  $,
  button,
  element,
  exposeToScripts,
  listing,
  rpc,
} from "../common.js";
import { uiLanguage } from "../i18n.js";
import { viewChoice } from "../settings/choices.js";
import { openWorkTask } from "./decisions.js";
import { taskLabel } from "./index.js";
import { dueChip, dueDays } from "../time.js";
let dueTasks = [];
export async function refreshDueSoon() {
  dueTasks = (await rpc("task_due")).tasks;
  const host = $("due-soon");
  const works = new Map((listing.works || []).map((work) => [work.id, work]));
  const period = Number(viewChoice("jipsa.view.duePeriod")),
    items = dueTasks.filter(
      (task) => works.has(task.work_id) && dueDays(task.due) <= period,
    );
  const signature = JSON.stringify([
    items,
    items.map((task) => works.get(task.work_id).title),
    uiLanguage,
    period,
    new Date().toDateString(),
  ]);
  if (host.dataset.signature === signature) return;
  host.dataset.signature = signature;
  host.hidden = !items.length;
  $("due-soon-count").textContent = String(items.length);
  $("due-soon-list").replaceChildren(
    ...items.map((task) => {
      const line = element("span", undefined, "decision-title");
      line.append(
        dueChip(task.due),
        " · " + taskLabel(task) + " · " + works.get(task.work_id).title,
      );
      const item = button(
        "",
        () => openWorkTask(task.work_id, task.number),
        "item decision-item",
      );
      item.append(line);
      return item;
    }),
  );
}
exposeToScripts({ refreshDueSoon }, {});
