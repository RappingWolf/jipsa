import { $ } from "../common.js";
import { sidePanel, sidePanels } from "../side.js";
import { fit } from "../terminal/index.js";
const documentResizer = $("document-resizer");
function sideWidth(width) {
  $("document-split").style.setProperty("--side-width", width + "px");
}
if (localStorage.getItem("jipsa.side.width"))
  sideWidth(Number(localStorage.getItem("jipsa.side.width")));
function documentWidth(width) {
  const side = Math.max(
    240,
    Math.min(width, $("document-split").clientWidth - 220),
  );
  sideWidth(side);
  localStorage.setItem("jipsa.side.width", String(side));
  fit();
}
documentResizer.onpointerdown = (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  documentResizer.setPointerCapture(e.pointerId);
};
documentResizer.onpointermove = (e) => {
  if (documentResizer.hasPointerCapture(e.pointerId))
    documentWidth(
      $("document-split").getBoundingClientRect().right - e.clientX,
    );
};
documentResizer.onpointerup = (e) => {
  if (documentResizer.hasPointerCapture(e.pointerId))
    documentResizer.releasePointerCapture(e.pointerId);
};
documentResizer.onkeydown = (e) => {
  if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
  e.preventDefault();
  documentWidth(
    $(sidePanels[sidePanel()]).clientWidth + (e.key === "ArrowLeft" ? 20 : -20),
  );
};
