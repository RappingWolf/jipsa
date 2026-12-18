import { $, button, element, mac } from "../common.js";
import { commandKey } from "../packages/contracts/shared.js";
import { t } from "../i18n.js";
import { documentFinder } from "../packages/documents/shared.js";

const finder = documentFinder(
  () => $("document-content"),
  ".note-anchor, style, details:not([open]) > :not(summary)",
);
const bar = element("div", undefined, "document-find");
bar.hidden = true;
const input = element("input");
input.placeholder = t("문서에서 찾기");
input.setAttribute("aria-label", input.placeholder);
const count = element("span", "", "document-find-count");
let back = null;
const page = () => $("document-content").querySelector(".document-html iframe");
const show = ([at, total]) => {
  count.textContent = input.value ? Number(at) + "/" + Number(total) : "";
};
function findColors() {
  const root = document.documentElement;
  const all = getComputedStyle(root, "::highlight(document-find)");
  const current = getComputedStyle(root, "::highlight(document-find-now)");
  return {
    all: all.backgroundColor,
    current: current.backgroundColor,
    text: current.color,
  };
}
new MutationObserver(() => {
  if (!bar.hidden)
    page()?.contentWindow.postMessage({ jipsaFindColors: findColors() }, "*");
}).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ["data-theme", "data-mode"],
});
function find(step) {
  const frame = page();
  if (frame)
    frame.contentWindow.postMessage(
      { jipsaFind: [input.value, step], jipsaFindColors: findColors() },
      "*",
    );
  else show(finder(input.value, step));
}
function clear() {
  bar.hidden = true;
  count.textContent = "";
  page()?.contentWindow.postMessage({ jipsaFindClear: true }, "*");
  finder("", 0);
}
function close() {
  clear();
  input.blur();
  if (back?.isConnected) back.focus();
}
export function resetDocumentFind() {
  clear();
  input.value = "";
}
function open() {
  if (bar.hidden) {
    back = document.activeElement;
    bar.hidden = false;
    if (input.value) find(0);
  }
  input.focus();
  input.select();
}
const up = button("", () => find(-1), "icon icon-chev-up");
up.title = t("위로 찾기") + " · ⇧Enter";
const down = button("", () => find(1), "icon icon-chev-down");
down.title = t("아래로 찾기") + " · Enter";
const shut = button("×", close, "document-find-close");
shut.title = t("닫기") + " · Esc";
bar.append(input, count, up, down, shut);
input.oninput = () => find(0);
bar.onkeydown = (event) => {
  if (event.key === "Escape" && !event.isComposing) close();
};
input.onkeydown = (event) => {
  if (event.isComposing || event.key !== "Enter") return;
  event.preventDefault();
  find(event.shiftKey ? -1 : 1);
};
document.querySelector("#documents-pane .document-heading").append(bar);
addEventListener("keydown", (event) => {
  if (
    event.code !== "KeyF" ||
    !commandKey(event, mac) ||
    event.target.closest?.(".xterm, .terminal-find") ||
    event.target.closest?.("dialog") ||
    document.querySelector("dialog:modal") ||
    !$("document-content").firstElementChild?.checkVisibility()
  )
    return;
  event.preventDefault();
  open();
});
addEventListener("message", (event) => {
  if (!page() || event.source !== page().contentWindow) return;
  if (Array.isArray(event.data?.jipsaFound)) show(event.data.jipsaFound);
  if (event.data?.jipsaFindOpen && document.activeElement === page()) open();
});
