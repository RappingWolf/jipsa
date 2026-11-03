import { button, element } from "../common.js";
import { t } from "../i18n.js";
import { taskClosed } from "../packages/tasks/shared.js";
import { taskLabel } from "./index.js";
import { taskReplyControls, taskReport } from "./reply.js";
import { taskActivityRow } from "./activity.js";
import { section } from "./card-parts.js";
import { openTaskCard } from "./card.js";
export function taskRecord(card) {
  const {
    task,
    work,
    versions,
    dialog,
    body,
    settle,
    navigate,
    linkCard,
    handover,
    handoverLink,
  } = card;
  if (task?.parent) {
    const parentTask = card.tasks.find((item) => item.number === task.parent);
    if (parentTask) body.append(linkCard(parentTask));
  }
  if (!task) return;
  const last = taskClosed(task)
    ? [...(task.record.history || [])]
        .reverse()
        .find((item) => item.kind === "status")
    : null;
  if (handover || last) {
    const box = element("div", undefined, "paper-record-box");
    if (handover) box.append(handoverLink());
    if (last) {
      const row = taskActivityRow(
        { ...last, source: "history" },
        !!task.record.sent,
      );
      row.classList.add("paper-last-record");
      box.append(row);
    }
    body.append(box);
  }
  const reply = taskReplyControls(task, work, dialog, settle);
  if (reply) body.append(reply);
  if (
    (task.blocked || task.status !== "review") &&
    (task.record.results.length || task.record.see.length)
  )
    body.append(section("작업 결과", taskReport(task)));
  const from = card.tasks.find((item) => item.number === task.record.from);
  if (from)
    body.append(
      button(
        t("이어 온 Task") + " · " + taskLabel(from),
        () => navigate(() => openTaskCard(from, work, versions, card.tasks)),
        "paper-text-button",
      ),
    );
}
