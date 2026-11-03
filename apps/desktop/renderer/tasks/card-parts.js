import { button, element } from "../common.js";
import { t } from "../i18n.js";
import { taskStatusText } from "./index.js";
import {
  taskTextMaxLength,
  taskTitleMaxLength,
} from "../packages/tasks/shared.js";
export function taskTextArea(value) {
  const area = element("textarea");
  area.defaultValue = area.value = value || "";
  area.maxLength = taskTextMaxLength;
  return area;
}
export function withTyping(stored, start, typed, gap = "\n\n") {
  if (stored === start) return typed;
  return (
    stored +
    gap +
    (typed.startsWith(start) ? typed.slice(start.length).trim() : typed)
  );
}
export function taskTitleArea(value) {
  const area = taskTextArea(value);
  area.maxLength = taskTitleMaxLength;
  area.addEventListener("beforeinput", (event) => {
    if (event.inputType === "insertLineBreak") event.preventDefault();
  });
  area.addEventListener("input", () => {
    if (!area.value.includes("\n")) return;
    const caret = area.selectionStart;
    area.value = area.value.replace(/\n/g, " ");
    area.setSelectionRange(caret, caret);
  });
  return area;
}
export function taskField(label, control) {
  const field = element("label", t(label));
  field.append(control);
  return field;
}
export function statusChip(item) {
  const chip = element(
    "span",
    item.record.sent ? "↗ " + t("넘어감") : taskStatusText(item.status),
    "paper-status",
  );
  chip.dataset.status = item.record.sent ? "sent" : item.status;
  return chip;
}
export function section(name, content, cls = "") {
  const node = element("section", undefined, "paper-section " + cls);
  node.append(element("h2", t(name)), content);
  return node;
}
export function reorder(list, items, save) {
  let source = null;
  for (const [index, row] of [...list.children].entries()) {
    const handle = button("⠿", () => {}, "paper-drag");
    handle.setAttribute("aria-label", t("끌어서 항목 순서 바꾸기"));
    handle.draggable = true;
    handle.ondragstart = (event) => {
      source = index;
      event.dataTransfer.setData("text/plain", String(index));
      event.dataTransfer.effectAllowed = "move";
    };
    handle.ondragend = () => {
      source = null;
    };
    handle.onkeydown = (event) => {
      if (!["ArrowUp", "ArrowDown"].includes(event.key)) return;
      event.preventDefault();
      const to = index + (event.key === "ArrowUp" ? -1 : 1);
      if (to < 0 || to >= items.length) return;
      const next = [...items];
      next.splice(to, 0, next.splice(index, 1)[0]);
      save(next);
    };
    row.ondragover = (event) => {
      if (source !== null) event.preventDefault();
    };
    row.ondrop = (event) => {
      if (source === null) return;
      event.preventDefault();
      const next = [...items];
      next.splice(index, 0, next.splice(source, 1)[0]);
      source = null;
      save(next);
    };
    row.prepend(handle);
  }
}
