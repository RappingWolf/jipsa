import { taskActivityGroups } from "./activity-model.mjs";
import { button, element, error } from "../common.js";
import { t } from "../i18n.js";
import { taskStatusName, taskStatusText, taskShownStatus } from "./index.js";
import { taskLongText } from "./reply.js";
import { taskReplyMoves, taskReplyNames } from "../packages/tasks/shared.js";
import { shortTime } from "../time.js";
function taskLogLink(session, at) {
  return session
    ? button(
        t("기보 ↗"),
        () => window.jipsa.openStepBoard(session, at).catch(error),
        "paper-log-link",
      )
    : null;
}
function activityLabel(entry, sent) {
  if (entry.source === "answer") return t("AI 답");
  if (entry.source === "reply")
    return t(taskReplyNames[entry.kind] || entry.kind);
  if (entry.kind === "question") return t("질문");
  return (
    (entry.from ? taskStatusName(entry.from) + " → " : t("만듦") + " · ") +
    taskStatusText(taskShownStatus({ record: { sent }, status: entry.to }))
  );
}
export function taskActivityRow(entry, sent = false) {
  const row = element("div", undefined, "paper-activity-row");
  const head = element("div", undefined, "paper-activity-head");
  head.append(
    element("span", t(entry.by === "user" ? "나" : "AI"), "paper-actor"),
    element("span", activityLabel(entry, sent), "paper-activity-label"),
    element("time", shortTime(entry.at)),
  );
  const link = taskLogLink(entry.session, entry.at);
  if (link) head.append(link);
  row.append(head, taskLongText("p", entry.text || ""));
  return row;
}
export function taskActivity(record) {
  const section = element("section", undefined, "paper-activity");
  const roots = taskActivityGroups(record, taskReplyMoves);
  const count = (items) =>
    items.reduce((sum, item) => sum + 1 + count(item.children), 0);
  const heading = element("h2", t("활동") + " ");
  heading.append(
    element("span", String(count(roots)), "paper-count-pill"),
    element("small", t("최신 묶음순"), "paper-head-hint"),
  );
  section.append(heading);
  const draw = (entry) => {
    const row = taskActivityRow(entry, !!record.sent);
    if (!entry.children.length) return row;
    const group = element("details", undefined, "paper-activity-group");
    group.open = true;
    group.dataset.fold = [entry.source, entry.kind, entry.at].join(" ");
    group.dataset.activityKind = entry.kind;
    const head = row.querySelector(".paper-activity-head"),
      summary = element("summary", undefined, "paper-activity-head");
    summary.append(...head.childNodes);
    summary
      .querySelector(".paper-activity-label")
      .append(
        element(
          "span",
          " · " + t("답") + " " + count(entry.children),
          "paper-activity-count",
        ),
      );
    const children = element("div", undefined, "paper-activity-thread");
    children.append(...entry.children.map(draw));
    group.append(summary, ...[...row.children].slice(1), children);
    return group;
  };
  section.append(...roots.slice().reverse().map(draw));
  return section;
}
