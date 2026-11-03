import { button, element } from "../common.js";
import { t } from "../i18n.js";
import { criteriaLines } from "../packages/tasks/shared.js";
import { taskTextOverflow } from "./reply.js";
import { taskTextArea, taskTitleArea } from "./card-parts.js";
export function editableFields(save) {
  return (
    field,
    value,
    patch = (text) => ({ [field]: text }),
    cls = "",
    empty = "비어 있음",
  ) => {
    const host = element("div", undefined, "paper-edit " + cls);
    host.dataset.field = field;
    let saved = value || "";
    const draw = () => {
      host.classList.remove("expanded");
      const display = element(
        "div",
        saved || t(empty),
        "paper-prose" + (!saved ? " muted" : ""),
      );
      if (field === "criteria" && saved)
        display.replaceChildren(
          ...criteriaLines(saved).map((line, index) =>
            element("div", index + 1 + ". " + line),
          ),
        );
      display.tabIndex = 0;
      display.setAttribute("role", "button");
      display.setAttribute("aria-label", t("수정") + " · " + t(field));
      const edit = () => {
        const area = (field === "title" ? taskTitleArea : taskTextArea)(saved);
        area.setAttribute("aria-label", t(field));
        area.required = field === "title";
        host.replaceChildren(area);
        area.onkeydown = (event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            area.onblur = null;
            draw();
            host.querySelector(".paper-prose").focus();
          }
          if (event.key === "Enter" && area.required && !event.isComposing) {
            event.preventDefault();
            area.blur();
          }
        };
        area.onblur = async () => {
          const value = area.value.trim();
          if (value === saved) {
            draw();
            return;
          }
          if (!value && area.required) {
            area.value = "";
            area.reportValidity();
            return;
          }
          area.disabled = true;
          try {
            await save(() => patch(value), field === "prs");
            saved = value;
            if (host.isConnected) draw();
          } catch {}
        };
        area.focus();
      };
      display.onclick = edit;
      display.onkeydown = (event) => {
        if (["Enter", " "].includes(event.key)) {
          event.preventDefault();
          edit();
        }
      };
      host.replaceChildren(display);
      const expand = button(
        t("펼치기"),
        () => {
          const expanded = host.classList.toggle("expanded");
          display.style.maxHeight = expanded ? display.scrollHeight + "px" : "";
          expand.textContent = t(expanded ? "접기" : "펼치기");
          expand.setAttribute("aria-expanded", String(expanded));
        },
        "paper-expand",
      );
      expand.hidden = true;
      host.append(expand);
      taskTextOverflow(display, expand);
    };
    draw();
    return host;
  };
}
