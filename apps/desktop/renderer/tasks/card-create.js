import { element, error, rpc } from "../common.js";
import { t } from "../i18n.js";
import { section, taskTextArea, taskTitleArea } from "./card-parts.js";
export function taskCreateForm(card, plan, entries, draft) {
  const { work, kind, parent, dialog, refreshAll } = card;
  const form = element("form", undefined, "paper-create");
  const draftField = (name, label, required = false) => {
    const area = (name === "title" ? taskTitleArea : taskTextArea)("");
    area.name = name;
    area.required = required;
    draft[name] = area;
    return section(label, area);
  };
  form.append(
    draftField("title", "제목", true),
    draftField("why", "배경"),
    section("작업 내용", plan),
    draftField("criteria", "완료 조건"),
  );
  const create = element("button", t("만들기"), "primary");
  create.type = "submit";
  form.append(create);
  let createdNumber = null;
  form.onkeydown = (event) => {
    if (event.key === "Escape") event.stopPropagation();
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    create.disabled = true;
    try {
      const parentTask = card.tasks.find((item) => item.number === parent);
      if (createdNumber === null) {
        const result = await rpc("task_add", {
          work_id: work,
          title: draft.title.value,
          why: draft.why.value,
          criteria: draft.criteria.value,
          kind,
          parent,
          story: parentTask?.story ?? null,
          status: "todo",
        });
        createdNumber = result.task.number;
        for (const name of ["title", "why", "criteria"])
          draft[name].readOnly = true;
      }
      const plan = entries
        .map((entry, index) => ({
          ...entry,
          text: draft["plan" + index].value,
        }))
        .filter((entry) => entry.text.trim());
      if (plan.length) {
        const result = await rpc("task_list", { work_id: work });
        const created = result.tasks.find(
          (item) => item.number === createdNumber,
        );
        await rpc("task_edit", {
          work_id: work,
          number: createdNumber,
          version: created.version,
          plan,
        });
      }
      dialog.close();
      await refreshAll();
    } catch (e) {
      error(e);
    } finally {
      create.disabled = false;
    }
  };
  return form;
}
