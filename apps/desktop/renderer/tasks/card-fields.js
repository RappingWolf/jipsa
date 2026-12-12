import { element } from "../common.js";
import { t } from "../i18n.js";
import { taskPlanHeadings } from "../packages/tasks/shared.js";
import { section, taskTextArea } from "./card-parts.js";
export function taskPlan(card, draft) {
  const { task, editable } = card;
  const plan = element("div", undefined, "paper-plan");
  const headings = taskPlanHeadings[task?.record.type || "general"];
  const entries = [...(task?.record.plan || [])];
  for (const heading of headings)
    if (!entries.some((entry) => entry.heading === heading))
      entries.push({ heading, text: "" });
  for (const [index, entry] of entries.entries()) {
    const row = element(task ? "div" : "label", undefined, "paper-plan-row");
    let control;
    if (task) {
      control = editable("plan", entry.text, (text) => {
        const next = [...(card.current.record.plan || [])];
        const at = next.findIndex((item) => item.heading === entry.heading);
        if (at < 0) next.push({ heading: entry.heading, text });
        else next[at] = { ...next[at], text };
        return { plan: next };
      });
      control.dataset.item = entry.heading;
    } else {
      control = taskTextArea("");
      control.name = "plan" + index;
      draft[control.name] = control;
    }
    row.append(element(task ? "h3" : "span", t(entry.heading)), control);
    plan.append(row);
  }
  return { plan, entries };
}
export function taskFields(card, plan) {
  const { task, editable } = card;
  return [
    section("배경", editable("why", task.record.why)),
    section("한 일", editable("did", task.record.did)),
    section("작업 내용", plan),
    section(
      "완료 조건",
      editable("criteria", task.criteria, undefined, "", "완료 조건 없음"),
      "paper-criteria",
    ),
    section("비고", editable("note", task.record.note), "paper-note"),
  ];
}
