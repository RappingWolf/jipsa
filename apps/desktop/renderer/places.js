import {
  $,
  documentWindow,
  error,
  listing,
  mac,
  rpc,
  selected,
} from "./common.js";
import { readWorkDocument, selectedDocument } from "./documents/index.js";
import { glanceShown, showGlance } from "./glance.js";
import { stepBoardRefresh, stepBoardShowAgent } from "./step-board/index.js";
import { stepBoardState, stepBoardVisible } from "./step-board/model.js";
import { stepBoardClose, stepBoardOpen } from "./step-board/pane.js";
import { openWorkTask } from "./tasks/decisions.js";
import { openWorkBoard, taskView } from "./tasks/index.js";
import { selectSession } from "./terminal/index.js";
import { selectedWork } from "./works/index.js";

const past = [],
  ahead = [];
let current = null,
  seen = null,
  moving = false,
  moved = false,
  moves = Promise.resolve();
function here() {
  const split = $("document-split").dataset,
    doc =
      selectedDocument &&
      split.view !== "conversation" &&
      !["terminal", "step-board"].includes(split.pane);
  return {
    glance: glanceShown(),
    work: selectedWork || null,
    session: selectedWork ? null : selected || null,
    view: selectedWork ? taskView : null,
    doc: doc
      ? [
          selectedDocument.work_id,
          selectedDocument.document_id,
          selectedDocument.version,
        ]
      : null,
    card: ($("task-dialog").open && $("task-dialog").dataset.card) || null,
    board: !stepBoardVisible()
      ? null
      : stepBoardState.agent
        ? [stepBoardState.agent.id, stepBoardState.agent.name]
        : "main",
  };
}
function arrive(now) {
  if (now === current) return;
  if (current) past.push(current);
  if (past.length > 50) past.shift();
  ahead.length = 0;
  current = now;
}
function watch() {
  if (moving) return;
  const now = JSON.stringify(here());
  if (now === seen) arrive(now);
  seen = now;
}
const documentWorkNow = (document) =>
  rpc("document_locate", { document_id: document }).then(
    (found) => found.work_id,
    () => null,
  );
const cardThere = ([work, number]) =>
  rpc("task_list", { work_id: work }).then(
    ({ tasks }) => tasks.some((task) => task.number === number),
    () => false,
  );
const alive = async (place) =>
  (!!place.glance ||
    ((place.work
      ? (listing.works || []).some((work) => work.id === place.work)
      : listing.sessions.some(
          (session) => session.id === place.session && !session.hidden,
        )) &&
      (!place.doc ||
        (await documentWorkNow(place.doc[1])) === place.doc[0]))) &&
  (!place.card || (await cardThere(JSON.parse(place.card))));
async function show(place) {
  showGlance(place.glance);
  if (!place.glance) {
    if (place.work) {
      await openWorkBoard(place.work);
      [...$("task-view").children]
        .find((choice) => choice.dataset.view === place.view)
        ?.click();
    } else await selectSession(place.session);
    if (place.board) {
      if (!stepBoardVisible()) stepBoardOpen();
      await stepBoardRefresh();
      const [id, name] = place.board === "main" ? [] : place.board;
      if (stepBoardState.agent?.id !== id)
        stepBoardShowAgent(id ? { id, name } : null);
    } else if (here().board) stepBoardClose();
    if (place.doc) await readWorkDocument(...place.doc).catch(() => {});
    else if (here().doc) $("document-back").click();
  }
  if (place.card) await openWorkTask(...JSON.parse(place.card));
  else if ($("task-dialog").open) $("task-dialog").close();
}
async function goPlace(from, to) {
  arrive(JSON.stringify(here()));
  let target = from.pop();
  while (target && !(await alive(JSON.parse(target)))) target = from.pop();
  if (!target) return;
  moving = true;
  try {
    if (current) to.push(current);
    await show(JSON.parse(target));
  } finally {
    current = seen = JSON.stringify(here());
    moving = false;
    moved = true;
  }
}
const go = (from, to) =>
  (moves = moves.then(() => goPlace(from, to)).catch(error));
if (!documentWindow) setInterval(watch, 300);
addEventListener(
  "keydown",
  (event) => {
    const field = event.target.closest?.("input, textarea, select"),
      typing = field && !field.closest(".xterm"),
      free = !field || moved,
      back = mac
        ? event.metaKey && event.key === "["
        : event.altKey && event.key === "ArrowLeft" && free,
      forward = mac
        ? event.metaKey && event.key === "]"
        : event.altKey && event.key === "ArrowRight" && free;
    if (typing || (!back && !forward)) {
      if (event.key !== "Alt") moved = false;
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (back) go(past, ahead);
    else go(ahead, past);
  },
  true,
);
addEventListener("pointerdown", () => (moved = false), true);
addEventListener("mouseup", (event) => {
  if (event.button === 3) go(past, ahead);
  if (event.button === 4) go(ahead, past);
});
addEventListener("message", (event) => {
  const move = event.data?.jipsaMove;
  if (
    (move !== -1 && move !== 1) ||
    ![...document.querySelectorAll("iframe")].some(
      (frame) => frame.contentWindow === event.source,
    )
  )
    return;
  if (move < 0) go(past, ahead);
  else go(ahead, past);
});
window.jipsa.onMove((step) => (step < 0 ? go(past, ahead) : go(ahead, past)));
