import { button, element, mac } from "../common.js";
import { commandKey } from "../packages/contracts/shared.js";
import { t } from "../i18n.js";
import { agents } from "../packages/agents/shared.js";
import { conversationFind } from "./find.js";

const color = (name) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();
function findOptions() {
  return {
    decorations: {
      matchBackground: color("--attention-soft"),
      matchOverviewRuler: color("--attention-line"),
      activeMatchBorder: color("--attention-mark"),
      activeMatchColorOverviewRuler: color("--attention-mark"),
    },
  };
}

export function attachTerminalSearch(term, send, agent, session) {
  const kind = typeof agent === "function" ? agent : () => agent;
  const search = new SearchAddon.SearchAddon();
  term.loadAddon(search);
  const bar = element("div", undefined, "terminal-find");
  bar.hidden = true;
  bar.onmousedown = (event) => event.stopPropagation();
  const input = element("input");
  input.placeholder = t("터미널에서 찾기");
  input.setAttribute("aria-label", input.placeholder);
  const count = element("span", "", "terminal-find-count");
  let found = "";
  const mark = (hit) => {
    found = JSON.stringify(term.getSelectionPosition());
    return hit;
  };
  const find = (up) =>
    mark(
      up
        ? search.findPrevious(input.value, findOptions())
        : search.findNext(input.value, findOptions()),
    );
  let theme = null;
  const close = () => {
    if (JSON.stringify(term.getSelectionPosition()) === found)
      term.clearSelection();
    bar.hidden = true;
    term.options.theme = theme;
    search.clearDecorations();
    count.textContent = "";
    term.focus();
  };
  const up = button("", () => find(true), "icon icon-chev-up");
  up.title = t("위로 찾기") + " · Enter";
  const down = button("", () => find(false), "icon icon-chev-down");
  down.title = t("아래로 찾기") + " · ⇧Enter";
  const shut = button("×", close, "terminal-find-close");
  shut.title = t("닫기") + " · Esc";
  bar.append(input, count, up, down, shut);
  search.onDidChangeResults(({ resultIndex, resultCount }) => {
    count.textContent = input.value ? resultIndex + 1 + "/" + resultCount : "";
  });
  input.oninput = () => find(true);
  bar.onkeydown = (event) => {
    if (event.key === "Escape" && !event.isComposing) close();
  };
  input.onkeydown = (event) => {
    if (event.isComposing || event.key !== "Enter") return;
    event.preventDefault();
    find(!event.shiftKey);
  };
  term.attachCustomKeyEventHandler((event) => {
    const command = commandKey(event, mac);
    if (event.type !== "keydown" || !command) return true;
    if (!mac && event.code === "KeyV") return false;
    if (!mac && event.code === "KeyC" && term.hasSelection()) {
      void navigator.clipboard.writeText(term.getSelection());
      term.clearSelection();
      return false;
    }
    const agent = agents[kind()];
    if (
      event.code === "KeyZ" &&
      agent?.undo &&
      (mac || agent.cli) &&
      !event.shiftKey
    ) {
      event.preventDefault();
      send(agent.undo);
      return false;
    }
    if (event.code !== "KeyF") return true;
    if (agents[kind()]?.cli && bar.hidden) record.open();
    else show();
    return false;
  });
  function show() {
    if (bar.hidden) {
      theme = term.options.theme;
      term.options.theme = {
        ...theme,
        selectionInactiveBackground: color("--attention-line"),
      };
    }
    bar.hidden = false;
    input.focus();
    input.select();
  }
  term.textarea.addEventListener("paste", (event) => event.preventDefault());
  term.element.after(bar);
  const record = conversationFind(term, session);
  term.loadAddon({
    activate() {},
    dispose: () => {
      bar.remove();
      record.dispose();
    },
  });
}
