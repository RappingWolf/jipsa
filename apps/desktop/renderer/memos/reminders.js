import { $, button, element, error, mac } from "../common.js";
import { t } from "../i18n.js";
import { memoStatuses } from "../packages/memos/shared.js";
import {
  changeMemo,
  memoName,
  memoNote,
  memoReminders,
  onMemosLoaded,
  openMemos,
  remindChip,
} from "./index.js";
const [openMemo, doneMemo] = memoStatuses,
  undone = element("div"),
  said = element("span"),
  undo = button(t("되돌리기"), untick);
let last = null;
undone.id = "reminder-undone";
undone.hidden = true;
undone.setAttribute("role", "status");
undone.append(said, undo);
document.body.append(undone);
function forget() {
  clearTimeout(last?.timer);
  last = null;
  undone.hidden = true;
}
function untick() {
  const note = last && memoNote(last.id);
  forget();
  if (note?.status === doneMemo)
    changeMemo(note, { status: openMemo }).catch(error);
}
function tick(note) {
  const list = $("reminders-list").getBoundingClientRect();
  forget();
  last = { id: note.id, timer: setTimeout(forget, 6000) };
  said.replaceChildren(
    element("small", t("처리 완료")),
    " · " + memoName(note),
  );
  undone.hidden = false;
  undone.style.left = list.left + "px";
  undone.style.top = Math.max(8, list.top - undone.offsetHeight - 6) + "px";
  changeMemo(note, { status: doneMemo }).catch(error);
}
function draw() {
  const notes = memoReminders(),
    host = $("reminders"),
    signature = JSON.stringify([
      notes.map((note) => [note.id, note.version]),
      new Date().toDateString(),
    ]);
  if (host.dataset.signature === signature) return;
  host.dataset.signature = signature;
  host.hidden = !notes.length;
  $("reminders-count").textContent = String(notes.length);
  $("reminders-list").replaceChildren(
    ...notes.map((note) => {
      const row = element("div", undefined, "reminder"),
        check = button("", () => tick(note), "reminder-check"),
        text = button(
          "",
          () => openMemos({ note: note.id }).catch(error),
          "reminder-open",
        );
      row.dataset.memo = note.id;
      check.setAttribute("role", "checkbox");
      check.setAttribute("aria-checked", "false");
      check.setAttribute("aria-label", memoName(note));
      text.title = note.content;
      text.append(
        remindChip(note.remind_on),
        element("span", memoName(note), "reminder-text"),
      );
      row.append(check, text);
      return row;
    }),
  );
}
onMemosLoaded(draw);
addEventListener(
  "keydown",
  (event) => {
    if (
      !last ||
      event.code !== "KeyZ" ||
      event.shiftKey ||
      !(mac ? event.metaKey : event.ctrlKey) ||
      event.target.closest?.(
        ".xterm, input, textarea, select, [contenteditable], .drawing-host",
      )
    )
      return;
    event.preventDefault();
    event.stopImmediatePropagation();
    untick();
  },
  true,
);
