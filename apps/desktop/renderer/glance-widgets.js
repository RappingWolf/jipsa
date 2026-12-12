import { element } from "./common.js";
import { t } from "./i18n.js";
import { prStateName } from "./tasks/pr-state.js";

export function pressable(node, run) {
  node.setAttribute("role", "button");
  node.tabIndex = 0;
  node.onclick = (event) => {
    event.preventDefault();
    event.stopPropagation();
    run();
  };
  node.onkeydown = (event) => {
    if (event.key === "Enter") node.onclick(event);
  };
  return node;
}
export function cardsFold(count, open, toggle) {
  const fold = pressable(element("span", undefined, "glance-cards"), toggle),
    stack = element("span", undefined, "glance-cards-stack");
  stack.append(element("b"), element("b"));
  fold.append(stack, t("카드") + " " + count, element("em", open ? "⌃" : "⌄"));
  fold.setAttribute("aria-expanded", String(open));
  return fold;
}
export function storyTag() {
  return element("span", t("스토리"), "task-type story");
}
export function prLine(card, run) {
  const line = pressable(
      element("span", undefined, "glance-tray-line pr"),
      run,
    ),
    state = element("span", t(prStateName(card)), "pr-state");
  state.dataset.state = card.state;
  line.append(
    state,
    element("small", "#" + card.number),
    element("span", card.title),
  );
  line.title = [t(prStateName(card)), ...card.prs].join("\n");
  return line;
}
