import {
  $,
  button,
  dragStarted,
  element,
  error,
  mac,
  rpc,
  selected,
} from "../common.js";
import { fillMarkdown } from "../documents/markdown.js";
import { languageText, t } from "../i18n.js";
import { menuAt } from "../menu-at.js";
import { navigationAction } from "../navigation.js";
import {
  memoBlank,
  memoOpacityMin,
  memoDone,
} from "../packages/memos/shared.js";
import { cliName, noteColors } from "../packages/contracts/shared.js";
import { askMenu, reportListBody, typingInList } from "../report-list.js";
import { memoPosition, placeMemo } from "./position.js";
import { memoColorDots } from "./save.js";
import { viewChoice } from "../settings/choices.js";
import {
  changeMemo,
  conversationMemos,
  dayLabel,
  deleteMemo,
  keepTyping,
  memoWork,
  onMemosLoaded,
  picturesOf,
  saveMemo,
  setMemoNotes,
  pastedPictures,
  addPictures,
  takePictures,
} from "./index.js";

function memoPlace(note) {
  const title =
      note.name ||
      note.content
        .split("\n")[0]
        .replace(/[*_`#]/g, "")
        .trim(),
    write = (call, data) => rpc(call, { id: note.id, ...data });
  return {
    session: note.session_id,
    show: (result) => setMemoNotes(result.notes),
    check: (row, done) => write("memo_check", { row, done }),
    enter: (row, value) => write("memo_enter", { row, value }),
    hint: t("이 대화 입력칸에 넣음 · Enter는 직접"),
    about: languageText(`메모 '${title}'`, `the memo '${title}'`),
    pass: languageText(
      `메모 '${title}'에 입력한 값을 ${cliName} memo list로 읽고 처리해 주세요.`,
      `Read what I typed in the memo '${title}' with ${cliName} memo list and handle it.`,
    ),
  };
}
const foldKey = "jipsa.view.conversationMemoFold",
  orderKey = "jipsa.conversationMemos.order",
  shutKey = "jipsa.conversationMemos.shut",
  kept = (key) => JSON.parse(localStorage.getItem(key) || "[]"),
  area = $("terminal-area"),
  layer = element("div"),
  stack = element("div", undefined, "conversation-memo-stack"),
  fold = button(
    "",
    () => {
      const here = conversationMemos(selected).map((note) => note.id),
        rest = kept(shutKey).filter((id) => !here.includes(id));
      localStorage.setItem(
        shutKey,
        JSON.stringify(
          rest.length < kept(shutKey).length ? rest : [...rest, ...here],
        ),
      );
      draw();
    },
    "conversation-memo-fold",
  ),
  menu = element("div", undefined, "session-menu navigation-menu"),
  foldChoice = navigationAction(menu, "", () => {
    localStorage.setItem(foldKey, foldShown() ? "off" : "on");
    draw();
  });
let busy = false,
  drawn = "";
layer.id = "conversation-memos";
area.append(layer);
menu.setAttribute("popover", "auto");
menu.setAttribute("role", "menu");
document.body.append(menu);
const on = () =>
    viewChoice("jipsa.view.conversationMemos") === "on" &&
    !!selected &&
    !area.hasAttribute("data-work"),
  foldShown = () => viewChoice(foldKey) === "on";
function drag(paper, down, place) {
  down.preventDefault();
  const rect = paper.getBoundingClientRect(),
    dx = down.clientX - rect.left,
    dy = down.clientY - rect.top,
    box = layer.getBoundingClientRect(),
    wide = Math.max(1, layer.clientWidth - paper.offsetWidth),
    tall = Math.max(1, layer.clientHeight - paper.offsetHeight);
  let moved = false;
  busy = true;
  const move = (next) => {
    if (
      !moved &&
      !dragStarted(next.clientX - down.clientX, next.clientY - down.clientY)
    )
      return;
    if (!moved) {
      moved = true;
      paper.classList.add("placed", "dragging");
      paper.style.translate = "";
      layer.append(paper);
    }
    paper.style.left =
      Math.max(0, Math.min(next.clientX - dx - box.left, wide)) + "px";
    paper.style.top =
      Math.max(0, Math.min(next.clientY - dy - box.top, tall)) + "px";
  };
  const up = async () => {
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", up);
    paper.classList.remove("dragging");
    if (moved)
      await place(
        memoPosition(
          layer,
          paper,
          parseFloat(paper.style.left),
          parseFloat(paper.style.top),
        ),
      );
    busy = false;
    draw();
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", up);
  addEventListener("pointercancel", up);
}
function resize(paper, down, side, place) {
  down.preventDefault();
  const box = layer.getBoundingClientRect(),
    start = paper.getBoundingClientRect(),
    within = (value, low, high) => Math.max(low, Math.min(value, high)),
    tall = /[ns]/.test(side) || !!paper.style.height;
  let left = start.left - box.left,
    top = start.top - box.top,
    width = start.width,
    height = start.height,
    moved = false;
  const set = () =>
    Object.assign(paper.style, {
      translate: "",
      left: left + "px",
      top: top + "px",
      width: width + "px",
      ...(tall ? { height: height + "px" } : {}),
    });
  const move = (next) => {
    const dx = next.clientX - down.clientX,
      dy = next.clientY - down.clientY;
    if (!moved && !dragStarted(dx, dy)) return;
    if (!moved) {
      moved = true;
      busy = true;
      paper.classList.add("placed", "sized", "dragging");
      layer.append(paper);
      paper.querySelector(".memo-field")?.focus();
    }
    if (side.includes("e"))
      width = within(start.width + dx, 180, box.right - start.left);
    if (side.includes("w")) {
      width = within(start.width - dx, 180, start.right - box.left);
      left = start.right - box.left - width;
    }
    if (side.includes("s"))
      height = within(start.height + dy, 80, box.bottom - start.top);
    if (side.includes("n")) {
      height = within(start.height - dy, 80, start.bottom - box.top);
      top = start.bottom - box.top - height;
    }
    set();
  };
  const up = async () => {
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", up);
    if (!moved) return;
    paper.querySelector(".memo-field")?.focus();
    paper.classList.remove("dragging");
    await place({
      width: Math.round(width),
      ...(tall ? { height: Math.round(height) } : {}),
      ...memoPosition(layer, paper, left, top),
    });
    if (paper.classList.contains("expanded")) return;
    busy = false;
    draw();
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", up);
  addEventListener("pointercancel", up);
}
function ranked(notes) {
  const order = kept(orderKey);
  return [...notes].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}
function reorder(note, front) {
  const others = ranked(conversationMemos(selected))
      .map((other) => other.id)
      .filter((id) => id !== note.id),
    here = front ? [...others, note.id] : [note.id, ...others];
  localStorage.setItem(
    orderKey,
    JSON.stringify([
      ...kept(orderKey).filter((id) => !here.includes(id)),
      ...here,
    ]),
  );
}
function layerUp() {
  ranked(conversationMemos(selected)).forEach((note, rank) => {
    const paper = layer.querySelector(`:scope > [data-memo="${note.id}"]`);
    if (paper) paper.style.zIndex = String(rank + 1);
  });
}
function paperFor(stuck) {
  let note = stuck,
    saves = Promise.resolve(true);
  const save = (patch) =>
    (saves = saves.then(async () => {
      try {
        note = (await saveMemo(note, patch)) || note;
        return true;
      } catch (e) {
        error(e);
        return false;
      }
    }));
  const paper = element("div", undefined, "memo-paper conversation-memo"),
    band = element("span", undefined, "conversation-memo-band"),
    text = element("p", undefined, "memo-text"),
    foot = element("div", undefined, "conversation-memo-foot"),
    act = (label, run) => {
      const action = button(label, () => {
        run();
        draw();
      });
      action.onpointerdown = (event) => event.stopPropagation();
      band.append(action);
    };
  paper.dataset.color = note.color;
  paper.dataset.memo = note.id;
  paper.dataset.version = String(note.version);
  paper.tabIndex = -1;
  paper.style.setProperty("--memo-opacity", String(note.opacity ?? 1));
  paper.addEventListener("pointerdown", () => {
    reorder(note, true);
    layerUp();
    drawn = shown();
  });
  act(t("앞으로"), () => reorder(note, true));
  act(t("뒤로"), () => reorder(note, false));
  act(t("접기"), () =>
    localStorage.setItem(shutKey, JSON.stringify([...kept(shutKey), note.id])),
  );
  const ask = askMenu(memoPlace(note), note.list ?? null, paper);
  if (ask) {
    ask.open.onpointerdown = (event) => event.stopPropagation();
    band.append(ask.open);
    if (ask.menu) paper.append(ask.menu);
  }
  fillMarkdown(text, note.content, memoWork(note));
  if (note.width) {
    paper.style.width = note.width + "px";
    paper.classList.add("sized");
  }
  if (note.height) paper.style.height = note.height + "px";
  band.onpointerdown = (event) => {
    if (event.button === 0 && !paper.classList.contains("expanded"))
      drag(paper, event, save);
  };
  foot.append(
    element(
      "small",
      (note.author === "ai" ? "AI" : t("나")) +
        " · " +
        dayLabel(note.updated_at),
    ),
    button(t("처리 완료"), () => {
      busy = false;
      paper.classList.add("leaving");
      setTimeout(
        () => changeMemo(note, { status: memoDone }).catch(error),
        180,
      );
    }),
    button(t("지우기"), () => deleteMemo(note)),
  );
  text.onclick = (event) => {
    if (event.target.closest("a")) return;
    const field = element("textarea", undefined, "memo-field"),
      palette = element("div", undefined, "memo-colors"),
      opacity = element("input"),
      fade = element("label", t("투명도"), "conversation-memo-opacity");
    busy = true;
    field.value = note.content;
    palette.append(
      ...memoColorDots(note.color, (color) => {
        paper.dataset.color = color;
        save({ color });
      }),
    );
    opacity.type = "range";
    opacity.min = String(memoOpacityMin * 100);
    opacity.max = "100";
    opacity.value = String(Math.round((note.opacity ?? 1) * 100));
    const percent = element("span", opacity.value + "%");
    opacity.oninput = () => {
      percent.textContent = opacity.value + "%";
      paper.classList.add("fading");
      paper.style.setProperty(
        "--memo-opacity",
        String(Number(opacity.value) / 100),
      );
    };
    opacity.onblur = () => paper.classList.remove("fading");
    opacity.onchange = () => save({ opacity: Number(opacity.value) / 100 });
    fade.append(opacity, percent);
    paper.style.width = paper.offsetWidth + "px";
    paper.classList.add("expanded");
    text.replaceWith(field);
    field.after(palette, fade);
    field.focus();
    let closed = false;
    field.onkeydown = (event) => {
      if (event.isComposing || event.key !== "Escape") return;
      event.stopPropagation();
      closed = true;
      busy = false;
      draw();
    };
    paper.addEventListener("focusout", async (blur) => {
      if (
        closed ||
        paper.contains(blur.relatedTarget) ||
        paper.classList.contains("dragging")
      )
        return;
      closed = true;
      const saved =
        field.value.trim() === note.content.trim() ||
        (await save({ content: field.value }));
      await saves;
      busy = false;
      draw();
      if (saved) return;
      const again = layer.querySelector(`[data-memo="${note.id}"]`);
      again?.querySelector(".memo-text").click();
      const reopened = again?.querySelector(".memo-field");
      if (reopened) keepTyping(reopened, note.content, field.value);
    });
  };
  const table = note.list && reportListBody(note.list, false, memoPlace(note));
  if (table) paper.classList.add("conversation-memo-listed");
  paper.append(band, text, ...(table ? [table] : []), foot);
  takePictures(paper, note, foot);
  for (const side of ["n", "s", "e", "w", "nw", "ne", "sw", "se"]) {
    const grip = element("span", undefined, "conversation-memo-grip");
    grip.dataset.side = side;
    grip.onpointerdown = (event) => {
      if (event.button === 0) resize(paper, event, side, save);
    };
    grip.ondblclick = () => save({ width: null, height: null }).then(draw);
    paper.append(grip);
  }
  return paper;
}
function put(note) {
  const paper = paperFor(note);
  if (note.card_x === null) stack.append(paper);
  else {
    layer.append(paper);
    placeMemo(paper, note);
  }
}
function draw() {
  $("conversation-memo").hidden = !on();
  if (busy || typingInList()) return;
  drawn = shown();
  const notes = on() ? conversationMemos(selected) : [];
  stack.replaceChildren();
  layer.replaceChildren(stack);
  if (!notes.length) return;
  const out = notes.filter((note) => !kept(shutKey).includes(note.id));
  if (foldShown() || out.length < notes.length) {
    fold.textContent =
      t("메모") +
      " " +
      notes.length +
      (out.length && out.length < notes.length
        ? " · " + t("접힘") + " " + (notes.length - out.length)
        : "") +
      (out.length < notes.length ? " ⌄" : " ⌃");
    layer.append(fold);
  }
  out.forEach(put);
  layerUp();
}
function shown() {
  return JSON.stringify([
    on() && selected,
    foldShown(),
    localStorage.getItem(orderKey),
    localStorage.getItem(shutKey),
    on() &&
      conversationMemos(selected).map((note) => [
        note.id,
        note.version,
        picturesOf(note),
      ]),
  ]);
}
function watch() {
  if (shown() === drawn) return;
  if (!busy) return draw();
  for (const note of conversationMemos(selected)) {
    const paper = layer.querySelector(`[data-memo="${note.id}"]`);
    if (
      kept(shutKey).includes(note.id) ||
      paper?.matches(`[data-version="${note.version}"], .expanded, .dragging`)
    )
      continue;
    if (!paper) put(note);
    else {
      const next = paperFor(note);
      paper.replaceWith(next);
      if (note.card_x !== null) placeMemo(next, note);
    }
  }
  layerUp();
}
$("conversation-memo").textContent = t("메모");
$("conversation-memo").title = t("이 대화 화면에 포스트잇을 붙입니다");
$("conversation-memo").onclick = () => {
  if (busy) return;
  const draft = element("div", undefined, "memo-paper conversation-memo"),
    field = element("textarea", undefined, "memo-field"),
    session = selected,
    pasted = [];
  field.addEventListener("paste", (event) =>
    pasted.push(...pastedPictures(event)),
  );
  draft.dataset.color = noteColors[0];
  field.placeholder = t("바깥을 누르면 붙습니다");
  draft.append(field);
  stack.prepend(draft);
  busy = true;
  field.focus();
  field.onkeydown = (event) => {
    if (event.isComposing || event.key !== "Escape") return;
    event.stopPropagation();
    const stick = field.onblur;
    field.onblur = null;
    if (field.value.trim() && !confirm(t("저장하지 않은 변경을 버릴까요?"))) {
      field.onblur = stick;
      return;
    }
    busy = false;
    draw();
  };
  field.onblur = async () => {
    try {
      if (!memoBlank(field.value)) {
        const note = await saveMemo(
          { content: field.value.trim() },
          { session_id: session },
        );
        if (pasted.length) await addPictures(note.id, pasted);
      }
    } catch (e) {
      error(e);
    }
    busy = false;
    draw();
  };
};
area.addEventListener("contextmenu", (event) => {
  if (
    !on() ||
    event.defaultPrevented ||
    event.target.closest(".conversation-memo, #task-board") ||
    (!mac && event.target.closest("#terminal"))
  )
    return;
  foldChoice.textContent = t(
    foldShown() ? "메모 접기 버튼 숨기기" : "메모 접기 버튼 보이기",
  );
  menuAt(menu, event);
});
onMemosLoaded(watch);
new ResizeObserver(watch).observe(layer);
setInterval(watch, 300);
