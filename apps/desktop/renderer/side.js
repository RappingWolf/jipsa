import { $, error } from "./common.js";
import { refreshDaily } from "./daily.js";
import { dockOpen } from "./dock.js";
import { documentView } from "./documents/index.js";
import { stepBoardOpen } from "./step-board/pane.js";
export const sidePanels = {
  documents: "documents-pane",
  terminal: "dock-pane",
  "step-board": "step-board-pane",
  daily: "daily-pane",
};
export function sidePanel() {
  const pane = $("document-split").dataset.pane;
  return Object.hasOwn(sidePanels, pane) ? pane : "documents";
}
export function sideShow(pane) {
  $("document-split").dataset.pane = pane;
  documentView("both");
}
async function sideOpen(pane) {
  if (pane === "terminal") await dockOpen();
  else if (pane === "step-board") stepBoardOpen();
  else if (pane === "daily") {
    sideShow("daily");
    await refreshDaily(true);
  } else sideShow("documents");
}
for (const item of document.querySelectorAll(".side-switch button"))
  item.onclick = () => sideOpen(item.dataset.side).catch(error);
$("daily-close").onclick = () => documentView("conversation");
$("conversation-dock").onclick = () => {
  const split = $("document-split");
  if (split.dataset.view !== "conversation") documentView("conversation");
  else sideOpen(split.dataset.pane || "terminal").catch(error);
};
