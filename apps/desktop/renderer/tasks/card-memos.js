import { button, dragStarted, element, error } from "../common.js";
import { fillMarkdown } from "../documents/markdown.js";
import { t } from "../i18n.js";
import {
  deleteMemo,
  memoPlace,
  memoWork,
  memosFor,
  memoNote,
  memoTargets,
  openMemos,
  refreshMemos,
  saveMemo,
  takePictures,
} from "../memos/index.js";
import { memoPosition, placeMemo } from "../memos/position.js";
import { memoTools } from "../memos/save.js";
import { noteColors } from "../packages/contracts/shared.js";
import { taskTextArea } from "./card-parts.js";
import { withTyping } from "./typing.mjs";
export function cardMemos(card, layout) {
  const { task, work, navigate } = card;
  const stack = element("div", undefined, "memo-on-card");
  const settle = () => {
    if (!stack.children.length) stack.remove();
  };
  const put = (paper, note) => {
    if (note.card_x === null || note.card_x === undefined) {
      if (!stack.isConnected) layout.append(stack);
      stack.append(paper);
      return;
    }
    placeMemo(paper, note);
    layout.append(paper);
  };
  const drag = (paper, down, place) => {
    down.preventDefault();
    down.stopPropagation();
    const rect = paper.getBoundingClientRect(),
      dx = down.clientX - rect.left,
      dy = down.clientY - rect.top;
    let moved = false;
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
        layout.append(paper);
        settle();
      }
      const box = layout.getBoundingClientRect();
      paper.style.left =
        Math.max(
          0,
          Math.min(
            next.clientX - dx - box.left,
            layout.clientWidth - paper.offsetWidth,
          ),
        ) + "px";
      paper.style.top =
        Math.max(
          0,
          Math.min(
            next.clientY - dy - box.top,
            layout.clientHeight - paper.offsetHeight,
          ),
        ) + "px";
    };
    const up = async () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      if (!moved) return;
      paper.classList.remove("dragging");
      const suppress = (click) => {
        click.preventDefault();
        click.stopImmediatePropagation();
      };
      document.addEventListener("click", suppress, true);
      setTimeout(() => document.removeEventListener("click", suppress, true));
      const position = memoPosition(
        layout,
        paper,
        parseFloat(paper.style.left),
        parseFloat(paper.style.top),
      );
      placeMemo(paper, position);
      await place(position);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
  };
  const paperFor = (stuck) => {
    let note = stuck;
    const paper = element("div", undefined, "memo-paper memo-card-note"),
      head = element("div", undefined, "memo-top"),
      grip = element("span", "⠿", "memo-grip"),
      text = element("p", undefined, "memo-text");
    fillMarkdown(text, note.content, memoWork(note));
    paper.dataset.color = note.color;
    paper.dataset.memo = note.id;
    grip.title = t("끌어서 옮기기");
    grip.onpointerdown = (event) =>
      drag(paper, event, async (spot) => {
        try {
          note = (await saveMemo(note, spot)) || note;
        } catch (e) {
          paper.classList.remove("placed");
          paper.style.translate = paper.style.left = paper.style.top = "";
          put(paper, note);
          error(e);
        }
      });
    head.append(
      grip,
      element(
        "small",
        "#" + task.number + t("에 붙인 메모"),
        "memo-card-label",
      ),
      button(
        "↗",
        () => navigate(() => openMemos({ note: note.id })),
        "memo-open",
      ),
    );
    paper.onclick = (event) => {
      if (
        event.target.closest("button, a") ||
        paper.classList.contains("expanded")
      )
        return;
      const area = taskTextArea(note.content),
        place = memoTargets(note),
        where = element("label", undefined, "memo-target"),
        tools = memoTools(
          element("div", undefined, "memo-colors memo-card-tools"),
          paper,
          note.color,
          async (color) => {
            note = (await saveMemo(note, { color })) || note;
          },
          button(t("지우기"), async () => {
            if (!(await deleteMemo(note))) return;
            area.onblur = place.onblur = null;
            paper.remove();
            settle();
          }),
          "memo-dot",
        );
      where.append(element("span", t("붙일 곳")), place);
      paper.classList.add("expanded");
      text.replaceWith(area);
      area.after(tools, where);
      area.focus();
      area.onkeydown = place.onkeydown = (event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        area.value = note.content;
        event.target.blur();
      };
      area.onblur = place.onblur = async (blur) => {
        if (paper.contains(blur.relatedTarget)) return;
        if (area.value.trim() !== note.content.trim())
          try {
            note =
              (await saveMemo({ ...note, content: area.value }, {})) || note;
          } catch (e) {
            error(e);
            await refreshMemos();
            const latest = memoNote(note.id);
            if (latest) {
              const kept = withTyping(
                latest.content,
                area.defaultValue,
                area.value,
              );
              area.defaultValue = latest.content;
              area.value = kept;
              note = latest;
              area.focus();
              return;
            }
          }
        paper.classList.remove("expanded");
        tools.remove();
        where.remove();
        fillMarkdown(text, note.content, memoWork(note));
        area.replaceWith(text);
      };
      place.onchange = async () => {
        area.onblur = place.onblur = null;
        try {
          await saveMemo(
            { ...note, content: area.value },
            memoPlace(place.value),
          );
        } catch (e) {
          paper.classList.remove("expanded");
          tools.remove();
          where.remove();
          fillMarkdown(text, note.content, memoWork(note));
          area.replaceWith(text);
          error(e);
          return;
        }
        paper.remove();
        settle();
      };
    };
    const hint = element("small", t("눌러서 펼치고 수정"), "memo-card-hint");
    paper.append(head, text, hint);
    takePictures(paper, note, hint);
    return paper;
  };
  for (const note of memosFor(work, task.number)) put(paperFor(note), note);
  card.header.append(
    button(
      t("메모"),
      () => {
        const draft = element("div", undefined, "memo-paper memo-card-note"),
          area = taskTextArea(""),
          drop = () => {
            const leave = area.onblur;
            area.onblur = null;
            if (
              area.value.trim() &&
              !confirm(t("저장하지 않은 변경을 버릴까요?"))
            ) {
              area.onblur = leave;
              return;
            }
            draft.remove();
            settle();
          };
        draft.dataset.color = noteColors[0];
        draft.append(
          area,
          memoTools(
            element("div", undefined, "memo-colors memo-card-tools"),
            draft,
            noteColors[0],
            () => {},
            button(t("취소"), drop),
            "memo-dot",
          ),
        );
        if (!stack.isConnected) layout.append(stack);
        stack.prepend(draft);
        area.focus();
        area.onkeydown = (event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          drop();
        };
        area.onblur = async function stick() {
          area.onblur = null;
          let note;
          try {
            note = await saveMemo(
              { content: area.value.trim() },
              { work_id: work, task: task.number, color: draft.dataset.color },
            );
          } catch (e) {
            area.onblur = stick;
            error(e);
            return;
          }
          draft.remove();
          settle();
          if (note) put(paperFor(note), note);
        };
      },
      "paper-reply paper-memo-add icon icon-plus",
    ),
  );
}
