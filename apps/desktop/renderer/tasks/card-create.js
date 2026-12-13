import { element, error, rpc } from "../common.js";
import { t } from "../i18n.js";
import { taskTextArea, taskTitleArea } from "./card-parts.js";
export function taskCreateForm(card, plan, entries, draft) {
  const { work, kind, parent, dialog, refreshAll } = card;
  const form = element("form", undefined, "paper-create");
  const story = kind === "story";
  const title = taskTitleArea("");
  title.name = "title";
  title.required = true;
  title.placeholder = t(story ? "스토리 제목" : "Task 제목");
  title.setAttribute("aria-label", t("제목"));
  draft.title = title;
  const field = (name, label, hint) => {
    const row = element("label"),
      area = taskTextArea("");
    area.name = name;
    area.placeholder = hint;
    draft[name] = area;
    row.append(element("span", label), area);
    return row;
  };
  /** @type {Partial<Record<string, string>>} */
  const hints = {
    "할 것": t(story ? "사용자가 할 수 있게 될 일" : "이번에 할 작업"),
    "범위 밖": t("이번에 다루지 않을 내용"),
  };
  for (const [index, entry] of entries.entries()) {
    const hint = hints[entry.heading];
    if (hint) draft["plan" + index].placeholder = hint;
  }
  const footer = element("footer", undefined, "paper-footer");
  const create = element("button", t("만들기"), "primary");
  create.type = "submit";
  footer.append(element("small", t("제목만 먼저 적어도 됩니다.")), create);
  form.append(
    title,
    field(
      "why",
      t("배경"),
      t(story ? "해결하려는 문제" : "이 작업이 필요한 이유"),
    ),
    plan,
    field(
      "criteria",
      t("완료 조건"),
      t("확인할 결과를 한 줄에 하나씩 적어 주세요"),
    ),
    footer,
  );
  let createdNumber = null;
  form.onkeydown = (event) => {
    if (event.key === "Escape") event.stopPropagation();
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    create.disabled = true;
    try {
      if (createdNumber === null) {
        const result = await rpc("task_add", {
          work_id: work,
          title: draft.title.value,
          why: draft.why.value,
          criteria: draft.criteria.value,
          kind,
          parent,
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
