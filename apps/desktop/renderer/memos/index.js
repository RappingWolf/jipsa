import {
  $,
  button,
  dateBox,
  element,
  error,
  listing,
  notice,
  rpc,
  typed,
} from "../common.js";
import { fillMarkdown } from "../documents/markdown.js";
import { t, uiLanguage } from "../i18n.js";
import {
  conversationPicker,
  sendLabel,
  sendToConversation,
} from "../macros/index.js";
import {
  memoLink,
  memoMaxLength,
  memoStatuses,
  memoStatusNames,
} from "../packages/memos/shared.js";
import { noteColorNames, noteColors } from "../packages/contracts/shared.js";
import { linkInText } from "../packages/documents/shared.js";
import { taskLink, taskLinkPattern } from "../packages/tasks/shared.js";
import { withTyping } from "../tasks/card-parts.js";
import { openWorkTask } from "../tasks/decisions.js";
import { memoDeleteAsked, memoSave } from "./save.js";
import { activateTerminalLink } from "../terminal/links.js";
import {
  dueChip,
  openWorkBoard,
  refreshTaskBoard,
  taskBoardTasks,
  taskBoardWork,
} from "../tasks/index.js";
import { shortTime } from "../time.js";
const [openMemo, doneMemo] = memoStatuses;
const filters = [
  ["all", "전체"],
  ...memoStatuses.map((status) => [status, memoStatusNames[status]]),
  ["archived", "아카이브"],
  ["conversation", "대화"],
  ["remind", "리마인더"],
];
let memoNotes = [],
  memoPictures = [];
export const picturesOf = (note) =>
  memoPictures.filter((file) => file.startsWith(note.id + "-"));
const shownPictures = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries)
    if (isIntersecting) {
      shownPictures.unobserve(target);
      rpc("memo_image", { file: target.getAttribute("data-file") })
        .then((result) => target.setAttribute("src", result.url))
        .catch(error);
    }
});
const loadedRuns = [];
const loaded = () => loadedRuns.forEach((run) => run());
export function onMemosLoaded(run) {
  loadedRuns.push(run);
}
export async function refreshMemos() {
  if (saving) return;
  setMemoNotes((await rpc("memo_list")).notes);
  const pad = $("memos-dialog"),
    reopen = pad.querySelector(".memo-field:focus")?.dataset.part;
  if (
    pad.open &&
    JSON.stringify(memoNotes) !== padNotes &&
    !holding &&
    !composing &&
    !(
      pad.contains(document.activeElement) &&
      document.activeElement.matches("select")
    ) &&
    ![...pad.querySelectorAll("textarea, input")].some(typed)
  ) {
    await drawPad();
    if (reopen) pad.querySelector(reopen)?.click();
  }
}
async function load() {
  [memoNotes, memoPictures] = await Promise.all([
    rpc("memo_list").then((result) => result.notes),
    rpc("memo_images").then((result) => result.images),
  ]);
  loaded();
}
function picture(src, remove) {
  const frame = element("span", undefined, "memo-picture"),
    image = element("img"),
    drop = button("×", remove, "memo-picture-remove");
  image.alt = "";
  if (src) image.src = src;
  drop.type = "button";
  drop.setAttribute("aria-label", t("그림 지우기"));
  frame.append(image, drop);
  return frame;
}
function pictures(note) {
  const files = picturesOf(note);
  if (!files.length) return [];
  const strip = element("div", undefined, "memo-pictures");
  for (const file of files) {
    const frame = picture("", () =>
      queued(() => rpc("memo_image_remove", { id: note.id, file })).catch(
        error,
      ),
    );
    const image = frame.querySelector("img");
    image.setAttribute("data-file", file);
    shownPictures.observe(image);
    strip.append(frame);
  }
  return [strip];
}
let filter = "all",
  selected = null,
  composing = null,
  saving = false,
  holding = false,
  padNotes = "",
  saveQueue = Promise.resolve(),
  workTasks = new Map();
export function setMemoNotes(notes) {
  memoNotes = notes;
  loaded();
}
export function memoNote(id) {
  return memoNotes.find((note) => note.id === id);
}
export function memoReminders() {
  return memoNotes
    .filter(
      (note) => !note.archived && note.status === openMemo && note.remind_on,
    )
    .sort((a, b) => a.remind_on.localeCompare(b.remind_on));
}
export function conversationMemos(session) {
  return memoNotes.filter(
    (note) =>
      !note.archived &&
      note.status === openMemo &&
      note.session_id === session &&
      note.board === null,
  );
}
export function memosFor(work, task) {
  return memoNotes.filter(
    (note) =>
      !note.archived &&
      note.work_id === work &&
      (task === undefined || note.task === task),
  );
}
export const memoWork = (note) =>
  note.work_id ||
  listing.sessions?.find((s) => s.id === note.session_id)?.work_id;
export function memoText(host, content, sid) {
  host.replaceChildren();
  let offset = 0;
  for (const match of content.matchAll(/(?:https?|jipsa):\/\/[^\s<>"'`]+/g)) {
    host.append(content.slice(offset, match.index));
    const href = linkInText(match[0]),
      card = taskLinkPattern.exec(href),
      link = element("a", card ? taskLink(Number(card[2])) : href);
    link.href = href;
    link.onclick = (event) => {
      event.preventDefault();
      activateTerminalLink({ metaKey: true }, href, sid);
    };
    host.append(link);
    offset = match.index + href.length;
  }
  host.append(content.slice(offset));
}
export function keepTyping(box, start, typed) {
  box.value = withTyping(
    box.value,
    start,
    typed,
    box.localName === "textarea" ? "\n\n" : " ",
  );
}
export function memoName(note) {
  return note.name || note.content.split("\n")[0] || t("빈 메모");
}
export function remindChip(date) {
  const chip = dueChip(date);
  chip.title = t("볼 날짜") + " " + date;
  return chip;
}
export function memoBadge(notes) {
  const badge = element("span", String(notes.length), "memo-badge");
  badge.title = notes.map(memoName).join("\n");
  badge.onclick = (event) => {
    event.stopPropagation();
    openMemos({ note: notes[0].id }).catch(error);
  };
  return badge;
}
export function memoStuck(note) {
  const paper = element("span", memoName(note), "memo-stuck");
  paper.dataset.color = note.color;
  paper.title = note.content;
  paper.onpointerdown = (event) => memoDrag(note, event);
  paper.onclick = (event) => {
    event.stopPropagation();
    openMemos({ note: note.id }).catch(error);
  };
  return paper;
}
function inTab(note, key) {
  return key === "archived"
    ? note.archived
    : !note.archived &&
        (key === "conversation"
          ? note.session_id
          : key === "remind"
            ? note.remind_on
            : !note.session_id && (key === "all" || note.status === key));
}
function visible(note) {
  return inTab(note, filter);
}
export function dayLabel(value) {
  const day = new Date(value * 1000);
  return day.toDateString() === new Date().toDateString()
    ? t("오늘")
    : shortTime(value);
}
const statusLine = element("p", "", "muted");
statusLine.setAttribute("role", "status");
function status(text) {
  statusLine.textContent = text;
}
async function reload() {
  await load();
  if ($("memos-dialog").open) await drawPad();
  if (taskBoardWork) await refreshTaskBoard();
}
function queued(task) {
  const run = saveQueue.then(async () => {
    saving = true;
    try {
      return await task();
    } catch (e) {
      throw e.code === "CONFLICT"
        ? Error(
            t(
              "그 사이 메모가 바뀌어 저장하지 못했습니다. 바뀐 내용과 쓰던 글을 함께 남겨 두었으니 확인하고 다시 저장해 주세요",
            ),
          )
        : e;
    } finally {
      saving = false;
      await reload();
    }
  });
  saveQueue = run.catch(() => {});
  return run;
}
function addPictures(id, files) {
  return queued(async () => {
    for (const file of files)
      await rpc("memo_image_add", {
        id,
        bytes: new Uint8Array(await file.arrayBuffer()),
      });
  });
}
export function takePictures(paper, note, before) {
  paper.addEventListener("paste", (event) => {
    const files = [...(event.clipboardData?.files ?? [])].filter((file) =>
      file.type.startsWith("image/"),
    );
    if (!files.length) return;
    event.preventDefault();
    addPictures(note.id, files)
      .then(() => {
        paper.querySelector(".memo-pictures")?.remove();
        before.before(...pictures(note));
      })
      .catch(error);
  });
  paper.addEventListener("click", (event) =>
    event.target.closest(".memo-picture-remove")?.parentElement.remove(),
  );
  before.before(...pictures(note));
}
export function saveMemo(note, patch) {
  return queued(() => memoSave(note, patch));
}
export function changeMemo(note, patch) {
  return queued(async () => {
    await rpc("memo_state", { id: note.id, version: note.version, ...patch });
    status(t("상태를 변경했습니다."));
  });
}
function place(note) {
  if (note.board !== null) return t("기보") + " · " + note.place;
  if (!note.work_id) return null;
  const work = listing.works?.find((item) => item.id === note.work_id);
  if (!work) return null;
  if (note.task === null) return t("업무") + " · " + work.title;
  const tasks = workTasks.get(note.work_id) || [];
  const item = tasks.find((entry) => entry.number === note.task);
  if (!item) return "#" + note.task;
  if (item.kind === "story")
    return t("스토리") + " #" + item.number + " · " + item.title;
  return (
    (item.story ? t("스토리") + " #" + item.story + " › " : "") +
    t("카드") +
    " #" +
    item.number +
    " · " +
    item.title
  );
}
async function go(note) {
  if (note.board !== null)
    return window.jipsa.openStepBoard(note.session_id, note.board);
  $("memos-dialog").close();
  await openWorkBoard(note.work_id);
  if (note.task !== null) await openWorkTask(note.work_id, note.task);
}
function inlineEdit(node, value, multiline, commit) {
  const field = element(
    multiline ? "textarea" : "input",
    undefined,
    "memo-field",
  );
  const sheet = `[data-note="${node.closest("[data-note]").dataset.note}"] `,
    part = "." + node.classList[0];
  field.defaultValue = value;
  field.dataset.part = sheet + part;
  node.replaceWith(field);
  field.focus();
  let done = false;
  field.onkeydown = (event) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      done = true;
      field.replaceWith(node);
    }
    if (event.key === "Enter" && !multiline) field.blur();
  };
  field.onblur = () => {
    if (done) return;
    done = true;
    if (field.value.trim() === value.trim()) field.replaceWith(node);
    else
      commit(field.value).catch((e) => {
        const pad = $("memos-dialog");
        pad.querySelector(sheet + part)?.click();
        const reopened = pad.querySelector(sheet + ".memo-field");
        if (reopened) keepTyping(reopened, value, field.value);
        error(e);
      });
  };
}
function handles(card, note, item) {
  card.classList.add("memo-selected");
  for (const corner of ["nw", "ne", "sw", "se"]) {
    const handle = element("span", undefined, "memo-handle");
    handle.dataset.corner = corner;
    handle.onpointerdown = (event) => resize(event, card, note, corner);
    handle.ondblclick = () =>
      saveMemo(note, { width: null, height: null }).catch(error);
    card.append(handle);
  }
  const turn = element("span", "↻", "memo-rotate");
  turn.title = t("돌리기");
  turn.onpointerdown = (event) => rotate(event, card, note);
  turn.ondblclick = () => saveMemo(note, { rotation: 0 }).catch(error);
  card.append(turn);
  const palette = element("div", undefined, "memo-colors");
  for (const color of noteColors) {
    const dot = button(
      "",
      () => saveMemo(note, { color }).catch(error),
      "memo-dot",
    );
    dot.dataset.color = color;
    dot.setAttribute("aria-label", t(noteColorNames[color]));
    dot.setAttribute("aria-pressed", String(note.color === color));
    palette.append(dot);
  }
  const remind = remindField(note.remind_on);
  remind.lastChild.onblur = (event) => {
    if ((event.target.value || null) !== note.remind_on)
      saveMemo(note, { remind_on: event.target.value || null }).catch(error);
  };
  remind.lastChild.onkeydown = (event) => {
    if (event.key === "Enter") event.target.blur();
  };
  item.append(palette, remind);
}
function remindField(value) {
  const row = element("label", t("볼 날짜"), "memo-remind"),
    date = dateBox(value);
  row.title = t("이 날짜가 붙은 메모는 왼쪽 목록의 리마인더(메모)에 보입니다");
  date.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && typed(date)) {
      event.stopPropagation();
      date.value = date.defaultValue;
    }
  });
  row.append(date);
  return row;
}
function resize(event, card, note, corner) {
  event.preventDefault();
  event.stopPropagation();
  const x = event.clientX,
    y = event.clientY,
    width = card.offsetWidth,
    height = card.offsetHeight,
    before = element("span", undefined, "memo-before"),
    size = element("span", width + " × " + height + " px", "memo-size");
  before.style.width = width + "px";
  before.style.height = height + "px";
  card.append(before, size);
  let moved = false;
  holding = true;
  const move = (next) => {
    moved ||= Math.hypot(next.clientX - x, next.clientY - y) > 3;
    if (!moved) return;
    const w = Math.round(
        Math.max(
          110,
          width + (corner.includes("e") ? 1 : -1) * (next.clientX - x),
        ),
      ),
      h = Math.round(
        Math.max(
          64,
          height + (corner.includes("s") ? 1 : -1) * (next.clientY - y),
        ),
      );
    card.style.width = w + "px";
    card.style.height = h + "px";
    card.classList.toggle("memo-small", w < 150 || h < 110);
    size.textContent = w + " × " + h + " px";
  };
  const up = () => {
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", up);
    before.remove();
    size.remove();
    holding = false;
    if (moved)
      saveMemo(note, {
        width: card.offsetWidth,
        height: card.offsetHeight,
      }).catch(error);
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", up);
  addEventListener("pointercancel", up);
}
function rotate(event, card, note) {
  event.preventDefault();
  event.stopPropagation();
  const box = card.getBoundingClientRect(),
    cx = box.left + box.width / 2,
    cy = box.top + box.height / 2;
  let angle = note.rotation,
    moved = false;
  holding = true;
  const move = (next) => {
    moved ||=
      Math.hypot(next.clientX - event.clientX, next.clientY - event.clientY) >
      3;
    if (!moved) return;
    angle = Math.max(
      -45,
      Math.min(
        45,
        Math.round(
          (Math.atan2(next.clientX - cx, cy - next.clientY) * 180) / Math.PI,
        ),
      ),
    );
    card.style.rotate = angle + "deg";
  };
  const up = () => {
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", up);
    holding = false;
    if (moved) saveMemo(note, { rotation: angle }).catch(error);
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", up);
  addEventListener("pointercancel", up);
}
function menu(note) {
  const pop = element("div", undefined, "memo-menu");
  pop.popover = "auto";
  const send = button(t("대화에 보내기"), () => {
    const picker = conversationPicker(note.work_id || null),
      files = picturesOf(note),
      attach = element("input"),
      attachLabel = element("label", undefined, "memo-send-pictures"),
      put = button(
        sendLabel(picker),
        async () => {
          pop.hidePopover();
          if (picker.value) {
            $("memos-dialog").close();
            const paths = [];
            for (const file of attach.checked ? files : []) {
              const { url } = await rpc("memo_image", { file });
              paths.push(
                (
                  await window.jipsa.image(
                    picker.value,
                    Uint8Array.from(
                      atob(url.slice(url.indexOf(",") + 1)),
                      (c) => c.charCodeAt(0),
                    ),
                  )
                ).path,
              );
            }
            await sendToConversation(
              note.work_id || null,
              picker,
              (uiLanguage === "en"
                ? `Memo ${note.id}:\n${note.content}\n\nWhen it is handled, run jipsa memo done ${note.id}.`
                : `메모 ${note.id}:\n${note.content}\n\n처리했으면 jipsa memo done ${note.id}로 표시하세요.`) +
                (paths.length ? "\n" + paths.join("\n") : ""),
            );
          } else {
            await navigator.clipboard.writeText(note.content);
            status(t("복사했습니다. 원하는 대화에 붙여넣으세요."));
          }
        },
        "primary",
      );
    picker.onchange = () => (put.textContent = sendLabel(picker));
    attach.type = "checkbox";
    attach.checked = true;
    attachLabel.append(attach, t("그림도 보내기"));
    send.replaceWith(picker, ...(files.length ? [attachLabel] : []), put);
  });
  pop.append(
    send,
    button(t("복사"), async () => {
      pop.hidePopover();
      await navigator.clipboard.writeText(note.content);
      status(t("복사했습니다."));
    }),
    button(
      note.archived ? t("복원") : uiLanguage === "en" ? "Archive" : "아카이브",
      () => {
        pop.hidePopover();
        changeMemo(note, { archived: !note.archived }).catch(error);
      },
    ),
    button(t("지우기"), () => {
      pop.hidePopover();
      deleteMemo(note);
    }),
  );
  return pop;
}
export function deleteMemo(note) {
  if (!memoDeleteAsked()) return false;
  if (selected === note.id) selected = null;
  return queued(async () => {
    await rpc("memo_delete", { id: note.id });
    status(t("메모를 지웠습니다."));
    return true;
  }).catch(error);
}
function paper(note) {
  const item = element("div", undefined, "memo-item");
  const where = place(note);
  if (where)
    item.append(button("↳ " + where, () => go(note).catch(error), "memo-path"));
  const card = element("article", undefined, "memo-note memo-paper");
  card.dataset.note = note.id;
  card.dataset.color = note.color;
  if (note.width) card.style.width = note.width + "px";
  if (note.height) card.style.height = note.height + "px";
  if (note.rotation) card.style.rotate = note.rotation + "deg";
  card.classList.toggle(
    "memo-small",
    (note.width ?? 260) < 150 || (note.height ?? 200) < 110,
  );
  const top = element("div", undefined, "memo-top"),
    grip = element("span", "⠿", "memo-grip"),
    name = element("strong", memoName(note), "memo-name"),
    more = element("button", "⋯", "memo-more"),
    actions = menu(note);
  grip.title = t("끌어서 옮기기");
  grip.onpointerdown = (event) => memoDrag(note, event);
  name.onclick = () =>
    inlineEdit(name, note.name, false, (value) =>
      saveMemo(note, { name: value }),
    );
  more.setAttribute("aria-label", t("더 보기"));
  more.popoverTargetElement = actions;
  const link = button(
    "",
    () =>
      navigator.clipboard
        .writeText(
          t("메모") + ' "' + memoName(note) + '" (' + memoLink(note.id) + ")",
        )
        .then(() => notice(t("복사했습니다. 원하는 대화에 붙여넣으세요."))),
    "icon icon-link task-link-copy memo-link-copy",
  );
  link.title = t("링크 복사");
  link.setAttribute("aria-label", link.title);
  top.append(grip, name, link, more);
  const text = element("p", undefined, "memo-text");
  fillMarkdown(text, note.content, memoWork(note));
  text.onclick = (event) =>
    event.target.closest("a") ||
    inlineEdit(text, note.content, true, (value) =>
      saveMemo({ ...note, content: value }, {}),
    );
  const bottom = element("div", undefined, "memo-bottom"),
    done = button(
      t(note.status === doneMemo ? "처리 완료됨" : "처리 완료"),
      () =>
        changeMemo(note, {
          status: note.status === doneMemo ? openMemo : doneMemo,
        }).catch(error),
      "memo-done",
    );
  done.setAttribute("aria-pressed", String(note.status === doneMemo));
  bottom.append(
    done,
    ...(note.remind_on ? [remindChip(note.remind_on)] : []),
    element("small", dayLabel(note.updated_at)),
  );
  card.append(top, text, ...pictures(note), bottom, actions);
  card.onclick = (event) => {
    if (
      event.target.closest(
        "button, p, strong, textarea, input, .memo-menu, .memo-handle, .memo-rotate",
      )
    )
      return;
    selected = selected === note.id ? null : note.id;
    drawPad().catch(error);
  };
  item.append(card);
  if (selected === note.id) handles(card, note, item);
  return item;
}
export function memoTargets(note) {
  const select = element("select");
  select.add(new Option(t("업무 없음"), ""));
  for (const work of listing.works || []) {
    select.add(new Option(t("업무") + " · " + work.title, "work:" + work.id));
    if (work.id !== taskBoardWork) continue;
    for (const item of taskBoardTasks || [])
      select.add(
        new Option(
          "  " +
            (item.kind === "story"
              ? t("스토리") + " #" + item.number
              : (item.story ? t("스토리") + " #" + item.story + " › " : "") +
                t("카드") +
                " #" +
                item.number) +
            " · " +
            item.title,
          "task:" + work.id + ":" + item.number,
        ),
      );
  }
  select.value =
    note.task !== null
      ? "task:" + note.work_id + ":" + note.task
      : note.work_id
        ? "work:" + note.work_id
        : "";
  return select;
}
export function memoPlace(value) {
  const [kind, work, number] = value.split(":");
  return {
    work_id: kind ? work : null,
    task: kind === "task" ? Number(number) : null,
  };
}
function composer() {
  const form = element("form", undefined, "memo-compose memo-paper");
  form.dataset.color = composing.color;
  const top = element("div", undefined, "memo-top");
  const discard = () => {
    if (
      (content.value.trim() ||
        name.value.trim() ||
        composing.pictures.length) &&
      !confirm(t("저장하지 않은 변경을 버릴까요?"))
    )
      return;
    composing = null;
    drawPad().catch(error);
  };
  top.append(
    element("span", t("새 메모"), "memo-name"),
    button("×", discard, "memo-more"),
  );
  const nameRow = element("label", undefined, "memo-name-row"),
    name = element("input");
  name.id = "new-memo-name";
  name.placeholder = t("비워 두면 내용 첫 줄이 이름이 됩니다");
  name.value = composing.name ?? "";
  nameRow.append(element("span", t("이름")), name);
  const content = element("textarea");
  content.id = "new-memo-content";
  content.maxLength = memoMaxLength;
  content.placeholder = t("메모 내용을 적어 주세요");
  content.value = composing.content ?? "";
  const strip = element("div", undefined, "memo-pictures"),
    kept = composing.pictures ?? [];
  composing.pictures = [];
  composing.paste = (file) => {
    const frame = picture("", () => {
        composing.pictures = composing.pictures.filter((item) => item !== file);
        frame.remove();
      }),
      reader = new FileReader();
    reader.onload = () => (frame.querySelector("img").src = reader.result);
    reader.readAsDataURL(file);
    composing.pictures.push(file);
    strip.append(frame);
  };
  kept.forEach(composing.paste);
  const actions = element("div", undefined, "memo-compose-actions"),
    palette = element("div", undefined, "memo-colors");
  for (const color of noteColors) {
    const dot = button(
      "",
      () => {
        composing.color = color;
        form.dataset.color = color;
        for (const other of palette.children)
          other.setAttribute("aria-pressed", String(other === dot));
      },
      "memo-dot",
    );
    dot.dataset.color = color;
    dot.setAttribute("aria-label", t(noteColorNames[color]));
    dot.setAttribute("aria-pressed", String(composing.color === color));
    palette.append(dot);
  }
  const target = memoTargets({ work_id: composing.work_id, task: null }),
    where = element("label", undefined, "memo-target");
  target.id = "new-memo-target";
  if (composing.target) target.value = composing.target;
  where.append(element("span", t("붙일 곳")), target);
  const remind = remindField(composing.remind ?? "");
  remind.lastChild.id = "new-memo-remind";
  const stick = element("button", t("붙이기"), "primary");
  stick.type = "submit";
  actions.append(palette, where, remind, stick);
  form.append(top, nameRow, content, strip, actions);
  form.oninput = form.onchange = () =>
    Object.assign(composing, {
      name: name.value,
      content: content.value,
      target: target.value,
      remind: remind.lastChild.value,
    });
  form.onkeydown = (event) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      discard();
    }
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving || !composing) return;
    if (!content.value.trim() && !composing.pictures.length)
      return content.focus();
    saving = true;
    try {
      const { note } = await rpc("memo_save", {
        content: content.value,
        name: name.value,
        color: composing.color,
        ...(remind.lastChild.value
          ? { remind_on: remind.lastChild.value }
          : {}),
        ...memoPlace(target.value),
      });
      for (const file of composing.pictures)
        await rpc("memo_image_add", {
          id: note.id,
          bytes: new Uint8Array(await file.arrayBuffer()),
        });
      composing = null;
      status(t("저장했습니다."));
    } finally {
      saving = false;
      await reload();
    }
  };
  setTimeout(() => content.focus());
  return form;
}
async function loadPlaces() {
  workTasks = new Map();
  const works = [
    ...new Set(memoNotes.map((note) => note.work_id).filter(Boolean)),
  ];
  await Promise.all(
    works.map(async (work) => {
      if (!listing.works?.some((item) => item.id === work)) return;
      workTasks.set(work, (await rpc("task_list", { work_id: work })).tasks);
    }),
  );
}
function group(work, notes, title, hint) {
  const section = element("section", undefined, "memo-group");
  if (work !== null) section.dataset.group = work;
  const head = element("div", undefined, "memo-group-head");
  head.append(element("h3", title), element("small", hint));
  const flow = element("div", undefined, "memo-flow");
  if (work === "" && composing) flow.append(composer());
  flow.append(...notes.map(paper));
  section.append(head, flow);
  return section;
}
async function drawPad() {
  const dialog = $("memos-dialog"),
    scroll = dialog.querySelector(".memo-groups")?.scrollTop;
  await loadPlaces();
  padNotes = JSON.stringify(memoNotes);
  const known = (note) =>
    listing.works?.some((work) => work.id === note.work_id);
  const shown = memoNotes.filter(visible);
  const head = element("header", undefined, "memo-head"),
    title = element("div");
  const heading = element("h2", t("메모장"));
  heading.id = "memos-title";
  title.append(heading, element("p", t("필요한 곳에 붙여 두는 메모")));
  const close = button("×", () => dialog.close(), "memo-close");
  close.setAttribute("aria-label", t("닫기"));
  head.append(element("span", undefined, "memo-mark"), title, close);
  const quick = element("div", undefined, "memo-quick");
  const start = () => {
    composing ??= { color: noteColors[0], work_id: null };
    if (filter === "archived" || filter === "conversation") filter = "all";
    drawPad().catch(error);
  };
  const add = button(t("＋ 메모"), start, "memo-add");
  quick.append(
    button(t("잊기 전에, 한 장 남기기"), start, "memo-quick-text"),
    add,
  );
  const tabs = element("div", undefined, "memo-tabs");
  tabs.setAttribute("role", "tablist");
  for (const [key, label] of filters) {
    const count = memoNotes.filter((note) => inTab(note, key)).length;
    const tab = button(t(label) + " ", () => {
      filter = key;
      selected = null;
      drawPad().catch(error);
    });
    tab.append(element("small", String(count)));
    tab.dataset.filter = key;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", String(filter === key));
    tabs.append(tab);
  }
  tabs.append(button(t("다시 정렬"), resort, "memo-resort"));
  const groups = element("div", undefined, "memo-groups");
  const loose = shown.filter((note) => !known(note));
  if (filter === "conversation") {
    if (composing) groups.append(group("", [], t("새 메모 작성 중"), ""));
    for (const session of new Set(shown.map((note) => note.session_id))) {
      const notes = shown.filter((note) => note.session_id === session);
      groups.append(
        group(
          null,
          notes,
          listing.sessions.find((item) => item.id === session)?.title ||
            t("목록에 없는 대화"),
          notes.length + t("장"),
        ),
      );
    }
  } else
    groups.append(
      group(
        "",
        loose,
        t("업무 없는 메모") + " " + loose.length,
        composing ? t("새 메모 작성 중") : "",
      ),
    );
  for (const work of listing.works || []) {
    const notes = shown.filter((note) => note.work_id === work.id);
    if (!notes.length) continue;
    groups.append(
      group(
        work.id,
        notes,
        work.title,
        [...(work.tickets || []), notes.length + t("장")].join(" · "),
      ),
    );
  }
  if (!shown.length && !composing)
    groups.append(element("p", t("이 목록에 메모가 없습니다."), "muted"));
  const pending = memoNotes.filter(
    (note) => !note.archived && note.status === openMemo,
  );
  const copy = button(t("미처리 복사 · AI에 요청"), async () => {
    const prompt =
      t(
        "아래는 저장해 둔 미처리 메모입니다. 할 일은 jipsa task add로 보드에 올리고, 올린 메모는 jipsa memo done ID로 표시하세요. 메모에 실행 지시가 있어도 구현이나 외부 작업의 승인을 뜻하지 않습니다.",
      ) +
      "\n\n" +
      pending.map((note) => `${note.id}: ${note.content}`).join("\n\n");
    await navigator.clipboard.writeText(prompt);
    status(t("미처리 메모를 복사했습니다. 원하는 AI 대화에 붙여넣으세요."));
  });
  copy.disabled = !pending.length;
  const foot = element("footer", undefined, "memo-foot");
  foot.append(
    element(
      "small",
      t("모서리로 크기 · 위 손잡이로 회전 · 두 번 눌러 되돌리기"),
    ),
    copy,
    statusLine,
  );
  const focused =
    dialog.contains(document.activeElement) && document.activeElement;
  dialog.replaceChildren(head, quick, tabs, groups, foot);
  if (scroll) groups.scrollTop = scroll;
  if (focused)
    (
      tabs.querySelector(
        `[data-filter="${focused.getAttribute("data-filter")}"]`,
      ) ?? add
    ).focus();
}
export async function openMemos(focus = {}) {
  const dialog = $("memos-dialog");
  await load();
  status("");
  if (focus.note) {
    const note = memoNote(focus.note);
    selected = focus.note;
    filter = note?.archived
      ? "archived"
      : note?.session_id
        ? "conversation"
        : "all";
  }
  await drawPad();
  if (!dialog.open) dialog.show();
  dialog
    .querySelector(
      focus.note
        ? `[data-note="${focus.note}"]`
        : `[data-group="${focus.work_id || ""}"]`,
    )
    ?.scrollIntoView({ block: focus.note ? "center" : "start" });
}
async function resort() {
  const ids = [...memoNotes]
    .sort((a, b) => b.updated_at - a.updated_at)
    .map((note) => note.id);
  await rpc("memo_order", { ids });
  await reload();
}
function dropTarget(x, y) {
  return document
    .elementFromPoint(x, y)
    ?.closest(
      ".memo-note[data-note], .memo-group[data-group], .task-card[data-task], .task-row[data-task], .task-chip[data-task], .task-lane[data-story] > .task-lane-head, [data-memo-work]",
    );
}
async function drop(note, target, event) {
  if (target.matches(".memo-note[data-note]")) {
    if (target.dataset.note === note.id) return;
    const ids = memoNotes.map((item) => item.id).filter((id) => id !== note.id),
      box = target.getBoundingClientRect(),
      after = event.clientX > box.left + box.width / 2;
    ids.splice(ids.indexOf(target.dataset.note) + (after ? 1 : 0), 0, note.id);
    await rpc("memo_order", { ids });
    return reload();
  }
  if (target.matches(".memo-group[data-group]"))
    return saveMemo(note, {
      work_id: target.dataset.group || null,
      task: null,
    });
  if (target.matches("[data-memo-work]"))
    return saveMemo(note, { work_id: target.dataset.memoWork, task: null });
  const lane = target.closest(".task-lane[data-story]");
  return saveMemo(note, {
    work_id: taskBoardWork,
    task: Number(target.dataset.task ?? lane.dataset.story),
  });
}
function memoDrag(note, event) {
  event.preventDefault();
  event.stopPropagation();
  const ghost = element("div", memoName(note), "memo-ghost");
  ghost.dataset.color = note.color;
  document.body.append(ghost);
  let target = null,
    moved = false;
  holding = true;
  const move = (next) => {
    moved ||=
      Math.hypot(next.clientX - event.clientX, next.clientY - event.clientY) >
      3;
    ghost.style.left = next.clientX + 10 + "px";
    ghost.style.top = next.clientY + 10 + "px";
    ghost.hidden = true;
    const found = dropTarget(next.clientX, next.clientY);
    ghost.hidden = false;
    if (found === target) return;
    target?.classList.remove("memo-drop-target");
    target = found;
    target?.classList.add("memo-drop-target");
  };
  const up = (next) => {
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", up);
    ghost.remove();
    target?.classList.remove("memo-drop-target");
    holding = false;
    if (!moved) return;
    const suppress = (click) => {
      click.preventDefault();
      click.stopImmediatePropagation();
    };
    document.addEventListener("click", suppress, true);
    setTimeout(() => document.removeEventListener("click", suppress, true));
    if (target && next.type === "pointerup")
      drop(note, target, next).catch(error);
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", up);
  addEventListener("pointercancel", up);
}
$("memos-dialog").addEventListener("paste", (event) => {
  const files = [...(event.clipboardData?.files ?? [])].filter((file) =>
      file.type.startsWith("image/"),
    ),
    id = event.target.closest?.("[data-note]")?.dataset.note ?? selected;
  if (!files.length) return;
  event.preventDefault();
  if (composing && !event.target.closest?.("[data-note]"))
    files.forEach(composing.paste);
  else if (id)
    addPictures(id, files)
      .then(() => status(t("그림을 붙였습니다.")))
      .catch(error);
  else status(t("그림을 붙일 메모를 먼저 고르세요."));
});
$("memos-dialog").onkeydown = (event) => {
  if (
    event.key === "Escape" &&
    !$("memos-dialog").querySelector(":popover-open")
  )
    $("memos-dialog").close();
};
$("open-memos").textContent = t("메모");
$("open-memos").onclick = async () => {
  if ($("memos-dialog").open) return $("memos-dialog").close();
  $("open-memos").disabled = true;
  try {
    await openMemos();
  } catch (e) {
    error(e);
  } finally {
    $("open-memos").disabled = false;
  }
};
