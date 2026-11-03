import { $, button, element } from "../common.js";
import { t } from "../i18n.js";

const key = "jipsa.documents.scroll";
const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(key) || "{}");
  } catch {
    return {};
  }
})();
let shown = null,
  frame = null,
  fit = () => {};

function remember(top) {
  if (!shown) return;
  saved[shown] = Math.round(top);
  try {
    localStorage.setItem(key, JSON.stringify(saved));
  } catch {}
}
export function leaveDocumentPosition() {
  shown = null;
  frame = null;
}
export function attachDocumentPosition(doc) {
  const content = $("document-content"),
    pane = $("documents-pane"),
    box = content.querySelector(".document-html"),
    id = doc.document_id,
    top = saved[id] || 0;
  frame = box?.querySelector("iframe") || null;
  const page = frame;
  if (page)
    page.addEventListener(
      "load",
      () => page.contentWindow.postMessage({ jipsaScrollTo: [0, top] }, "*"),
      { once: true },
    );
  else pane.scrollTop = top;
  shown = id;
  const jump = element("div", undefined, "document-jump"),
    go = (end) =>
      page
        ? page.contentWindow.postMessage(
            { jipsaScrollTo: [0, end ? 1e9 : 0] },
            "*",
          )
        : pane.scrollTo({ top: end ? pane.scrollHeight : 0 }),
    up = button("↑", () => go(false)),
    down = button("↓", () => go(true));
  up.title = t("맨 위로");
  down.title = t("맨 아래로");
  up.setAttribute("aria-label", up.title);
  down.setAttribute("aria-label", down.title);
  jump.append(up, down);
  (box || content).append(jump);
  fit = () => {
    jump.hidden = !page && content.scrollHeight < pane.clientHeight * 1.5;
  };
  fit();
}
$("documents-pane").addEventListener("scroll", (event) => {
  if (!frame && event.target === $("documents-pane"))
    remember(event.target.scrollTop);
});
addEventListener("message", (event) => {
  if (
    frame &&
    event.source === frame.contentWindow &&
    Array.isArray(event.data?.jipsaScroll)
  )
    remember(Number(event.data.jipsaScroll[1]) || 0);
});
new ResizeObserver(() => fit()).observe($("document-content"));
