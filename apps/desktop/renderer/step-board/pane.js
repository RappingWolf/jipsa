import { $, error, exposeToScripts, selected } from "../common.js";
import { documentView, selectedDocument } from "../documents/index.js";
import { sideShow } from "../side.js";
import { stepBoardStart } from "./index.js";
export function stepBoardOpen() {
  sideShow("step-board");
  stepBoardStart();
}
export function stepBoardClose() {
  if (selectedDocument) sideShow("documents");
  else documentView("conversation");
}
$("step-board-close").onclick = () => documentView("conversation");
$("step-board-expand").onclick = () =>
  documentView(
    $("document-split").dataset.view === "document" ? "both" : "document",
  );
$("step-board-window").onclick = async () => {
  try {
    await window.jipsa.openStepBoard(selected);
    stepBoardClose();
  } catch (e) {
    error(e);
  }
};
exposeToScripts({ stepBoardClose, stepBoardOpen }, {});
