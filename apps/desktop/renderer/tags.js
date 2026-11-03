import { button, element } from "./common.js";
import { t } from "./i18n.js";

let editors = 0;
export function tagChips(tags, pick) {
  const row = element("span", undefined, "tag-chips");
  for (const tag of tags) {
    const chip = element("span", "#" + tag, "tag-chip");
    if (pick)
      chip.onclick = (event) => {
        event.stopPropagation();
        pick(tag);
      };
    row.append(chip);
  }
  return row;
}
export function originChip(text, open) {
  const chip = element("span", text, "origin-chip");
  if (open) {
    chip.dataset.open = "";
    chip.onclick = (event) => {
      event.stopPropagation();
      open();
    };
  }
  return chip;
}
export function knownTags(...lists) {
  return [
    ...new Set(
      lists.flat().flatMap((item) => item?.record?.tags ?? item?.tags ?? []),
    ),
  ].sort((a, b) => a.localeCompare(b));
}
export function tagEditor(tags, known, change) {
  const host = element("div", undefined, "tag-editor"),
    input = element("input"),
    options = element("datalist");
  options.id = "tag-options-" + ++editors;
  for (const tag of known.filter((tag) => !tags.includes(tag))) {
    const option = element("option");
    option.value = tag;
    options.append(option);
  }
  input.setAttribute("list", options.id);
  input.placeholder = t("태그 추가");
  input.setAttribute("aria-label", t("태그 추가"));
  const add = () => {
    const tag = input.value.trim().replace(/^#+/, "").trim();
    if (tag && !tags.includes(tag)) change(tag, true);
    else input.value = "";
  };
  input.onkeydown = (event) => {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    add();
  };
  input.oninput = (event) => {
    if (event.inputType === "insertReplacementText" || !event.inputType)
      if (known.includes(input.value)) add();
  };
  host.append(
    ...tags.map((tag) => {
      const chip = element("span", "#" + tag, "tag-chip");
      const remove = button("×", () => change(tag, false), "tag-remove");
      remove.setAttribute("aria-label", t("태그 빼기") + " · " + tag);
      chip.append(remove);
      return chip;
    }),
    input,
    options,
  );
  return host;
}
