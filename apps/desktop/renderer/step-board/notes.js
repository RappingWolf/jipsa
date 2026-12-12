import { $, button, element, error, mac, rpc } from "../common.js";
import { fillMarkdown } from "../documents/markdown.js";
import { languageText, t } from "../i18n.js";
import { memoDeleteAsked, memoSave, memoTools } from "../memos/save.js";
import {
  memoBlank,
  memoMaxLength,
  openMemo,
} from "../packages/memos/shared.js";
import { commandKey, noteColors } from "../packages/contracts/shared.js";
import { stepBoardDraw } from "./index.js";
import {
  stepBoardAgentColor,
  stepBoardCurrent,
  stepBoardIndex,
  stepBoardSentence,
  stepBoardSession,
  stepBoardState,
} from "./model.js";
import { stepBoardGo } from "./panel.js";
import { stepBoardView } from "./view.js";

let marks = new Set(),
  notes = [],
  drawn = "",
  popped = "";
const view = { open: "", draft: null, editing: null, tools: null },
  stored = () =>
    new Set(JSON.parse(localStorage.getItem("jipsa.stepBoard.marks") || "[]")),
  stepKey = (step) => stepBoardState.session + "/" + step.id,
  boardKey = (b) => stepBoardState.session + "/board/" + b.asked,
  boardName = (k) => languageText(`${k + 1}판`, `Board ${k + 1}`),
  question = (b) => b.question || languageText("(질문 없음)", "(no question)"),
  redraw = (change) => {
    Object.assign(view, change);
    stepBoardDraw();
  };
export const stepBoardMarked = (step) => marks.has(stepKey(step));
export const stepBoardTileSign = (items) =>
  (items.some(stepBoardMarked) ? "★" : "") +
  (notes.find((n) => items.some((x) => x.id === n.step))?.color ?? "");
export const stepBoardBoardSign = (b) =>
  (marks.has(boardKey(b)) ? "★" : "") +
  notes
    .filter((n) => n.board === b.asked)
    .map((n) => n.color)
    .join(" ");
function mark(key) {
  marks = stored();
  if (!marks.delete(key)) marks.add(key);
  localStorage.setItem("jipsa.stepBoard.marks", JSON.stringify([...marks]));
  stepBoardState.panel = "";
  stepBoardDraw();
}
export const stepBoardMark = (step) => mark(stepKey(step));
export async function stepBoardNotesLoad() {
  marks = stored();
  notes = stepBoardState.agent
    ? []
    : (await rpc("memo_list")).notes.filter(
        (n) =>
          n.session_id === stepBoardState.session &&
          n.board !== null &&
          openMemo(n),
      );
}
async function saved(run) {
  await run();
  await stepBoardNotesLoad();
  stepBoardDraw();
}
function spot(n) {
  const k = stepBoardState.boards.findIndex((b) => b.asked === n.board);
  return {
    k,
    i:
      k < 0 || !n.step
        ? -1
        : stepBoardState.boards[k].steps.findIndex((s) => s.id === n.step),
  };
}
function when(seconds) {
  const date = new Date(seconds * 1000);
  return date.toLocaleString(
    languageText("ko-KR", "en-US"),
    date.toDateString() === new Date().toDateString()
      ? { hour: "numeric", minute: "2-digit" }
      : { month: "numeric", day: "numeric" },
  );
}
function number(i) {
  const badge = element("span", String(i + 1), "step-board-n");
  badge.style.background = stepBoardAgentColor(stepBoardSession()?.agent);
  return badge;
}
function field(paper, value, save) {
  const area = element("textarea", undefined, "step-board-note-field");
  area.value = value;
  area.rows = 3;
  area.maxLength = memoMaxLength;
  paper.querySelector(".step-board-note-text")?.remove();
  paper.append(area);
  paper.onclick = null;
  area.onkeydown = (event) => {
    if (event.key === "Escape") area.value = value;
    if (
      event.key === "Escape" ||
      (event.key === "Enter" && commandKey(event, mac))
    )
      area.blur();
  };
  area.onblur = () => {
    area.onblur = null;
    save(area.value.trim()).catch(error);
  };
  return area;
}
function paper(n, whole, run) {
  const { k, i } = spot(n),
    card = element("div", undefined, "step-board-note"),
    head = element("div", undefined, "step-board-note-where");
  card.dataset.color = n.color;
  card.dataset.note = n.id;
  card.tabIndex = 0;
  if (i >= 0)
    head.append(
      number(i),
      element(
        "span",
        stepBoardSentence(stepBoardState.boards[k].steps[i], false),
      ),
    );
  else head.append(element("span", k < 0 || n.step ? n.place : whole));
  head.append(
    element(
      "span",
      (n.author === "ai" ? languageText("AI가 남김 · ", "by AI · ") : "") +
        when(n.created),
    ),
  );
  const text = element("div", undefined, "step-board-note-text");
  fillMarkdown(text, n.content, stepBoardSession()?.work_id);
  card.append(head, text);
  card.onclick = run;
  card.onkeydown = (event) => {
    if (event.key === "Enter" && event.target === card) run();
  };
  return card;
}
function stuck(n, whole) {
  const card = paper(n, whole, () => redraw({ editing: n.id, tools: null }));
  card.oncontextmenu = (event) => {
    event.preventDefault();
    redraw({ tools: view.tools === n.id ? null : n.id });
  };
  const area =
    view.editing === n.id &&
    field(card, n.content, (text) =>
      saved(async () => {
        view.editing = null;
        if (text && text !== n.content) await memoSave(n, { content: text });
      }),
    );
  if (view.tools === n.id || area)
    card.append(
      memoTools(
        element("div", undefined, "step-board-note-tools"),
        card,
        n.color,
        (color) =>
          saved(async () => {
            view.tools = null;
            Object.assign(n, await memoSave(n, { color }));
          }),
        button(t("지우기"), () => {
          if (!memoDeleteAsked()) return;
          if (area) {
            area.onblur = null;
            area.blur();
          }
          return saved(async () => {
            view.tools = view.editing = null;
            await rpc("memo_delete", { id: n.id });
          });
        }),
      ),
    );
  return card;
}
function compose(b, step) {
  const k = stepBoardState.boards.indexOf(b),
    i = step ? b.steps.findIndex((s) => s.id === step.id) : -1;
  redraw({
    editing: null,
    tools: null,
    draft: {
      board: b.asked,
      step: step?.id ?? null,
      color: noteColors[0],
      place:
        `${boardName(k)} · ${question(b).slice(0, 60)}` +
        (step ? ` · ${i + 1}. ${stepBoardSentence(step, false)}` : ""),
    },
  });
}
const favorites = () =>
  stepBoardState.boards.flatMap((b, k) => [
    ...(marks.has(boardKey(b)) ? [[k, null, null]] : []),
    ...b.steps.flatMap((step, i) =>
      marks.has(stepKey(step)) ? [[k, i, step]] : [],
    ),
  ]);
function finds(b, k) {
  const tab = (key, label, count, piece) => {
    const item = button(label, () =>
      redraw({ open: view.open === key ? "" : key }),
    );
    item.dataset.find = key;
    item.setAttribute("aria-pressed", String(view.open === key));
    item.append(
      element(
        piece ? "span" : "small",
        String(count),
        piece ? "step-board-piece" : undefined,
      ),
    );
    return item;
  };
  const host = $("step-board-finds");
  host.hidden = !stepBoardState.boards.length;
  host.replaceChildren(
    tab(
      "questions",
      languageText("내 질문", "My questions"),
      stepBoardState.boards.length,
    ),
    tab("favorites", languageText("즐겨찾기", "Favorites"), favorites().length),
  );
  if (!b || stepBoardState.agent) return;
  const on = marks.has(boardKey(b)),
    star = button(
      languageText(`${k + 1}판 즐겨찾기`, `Favorite board ${k + 1}`),
      () => mark(boardKey(b)),
      "step-board-star",
    );
  star.prepend(element("span", on ? "★ " : "☆ "));
  star.setAttribute("aria-pressed", String(on));
  host.append(
    tab("notes", languageText("메모", "Notes"), notes.length, true),
    star,
    button(
      languageText("+ 메모", "+ Note"),
      () => compose(b, null),
      "step-board-add",
    ),
  );
}
function found() {
  const host = $("step-board-found"),
    boards = stepBoardState.boards;
  host.hidden = !view.open || !boards.length;
  host.dataset.find = view.open;
  if (view.open === "questions")
    host.replaceChildren(
      ...boards.map((b, k) =>
        button(
          `${boardName(k)} · ${question(b)}`,
          () => stepBoardGo(k),
          "step-board-found-row",
        ),
      ),
    );
  else if (view.open === "favorites") {
    const rows = favorites().map(([k, i, step]) => {
      const row = button("", () => stepBoardGo(k, i), "step-board-found-row");
      row.append(element("span", "★", "step-board-star-mark"));
      if (step)
        row.append(number(i), element("b", stepBoardSentence(step, false)));
      else
        row.append(
          element("b", boardName(k) + languageText(" 전체", " (whole)")),
        );
      row.append(
        element(
          "small",
          (step ? boardName(k) + " · " : "") + question(boards[k]),
        ),
      );
      return row;
    });
    host.replaceChildren(
      ...(rows.length
        ? rows
        : [
            element(
              "p",
              languageText(
                "아직 없습니다. 판은 오른쪽의 ☆, 단계는 칸을 누르면 나오는 ☆ 즐겨찾기로 넣습니다.",
                "Nothing yet. Star a board with the ☆ on the right, or a step with the ☆ that appears when you pick its tile.",
              ),
              "muted",
            ),
          ]),
    );
  } else if (view.open === "notes") {
    const groups = new Map();
    for (const n of notes) {
      const { k } = spot(n);
      groups.set(k, [...(groups.get(k) ?? []), n]);
    }
    host.replaceChildren(
      ...(notes.length
        ? [...groups]
            .sort(([a], [b]) => Number(a < 0) - Number(b < 0) || a - b)
            .flatMap(([k, list]) => {
              const head = element("h5"),
                grid = element("div", undefined, "step-board-found-notes");
              head.append(
                element(
                  "b",
                  k < 0
                    ? languageText("기보에 없는 판", "Boards no longer kept")
                    : boardName(k),
                ),
                element("span", k < 0 ? "" : question(boards[k])),
              );
              grid.append(
                ...list
                  .sort((x, y) => spot(x).i - spot(y).i)
                  .map((n) =>
                    paper(n, languageText("판 전체", "Whole board"), () => {
                      const { i } = spot(n);
                      if (k >= 0) stepBoardGo(k, i < 0 ? null : i);
                    }),
                  ),
              );
              return [head, grid];
            })
        : [
            element(
              "p",
              languageText(
                "아직 없습니다. '+ 메모'로 보고 있는 판에, 칸을 누르면 나오는 '+ 메모'로 그 단계에 붙입니다.",
                "Nothing yet. '+ Note' sticks one on this board; pick a tile and use its '+ Note' for a step.",
              ),
              "muted",
            ),
          ]),
    );
  }
}
function shelf(b, k) {
  const host = $("step-board-shelf"),
    whole = boardName(k) + languageText(" 전체", " (whole)"),
    mine = notes
      .filter((n) => n.board === b.asked)
      .sort((x, y) => spot(x).i - spot(y).i),
    writing = view.draft?.board === b.asked;
  host.hidden = !!stepBoardState.agent || (!mine.length && !writing);
  host.dataset.gathered = String(view.open === "notes");
  host.replaceChildren(...mine.map((n) => stuck(n, whole)));
  if (writing) {
    const card = paper(
      {
        ...view.draft,
        content: "",
        author: "user",
        created: Date.now() / 1000,
      },
      whole,
      null,
    );
    const area = field(card, "", (text) =>
      saved(async () => {
        const { board, step, place, color } = view.draft;
        view.draft = null;
        if (!memoBlank(text))
          await rpc("memo_save", {
            content: text,
            session_id: stepBoardState.session,
            board,
            step,
            place,
            color,
          });
      }),
    );
    card.append(
      memoTools(
        element("div", undefined, "step-board-note-tools"),
        card,
        view.draft.color,
        (color) => (view.draft.color = color),
        button(t("취소"), () => {
          area.value = "";
          area.blur();
        }),
      ),
    );
    host.append(card);
  }
  host.append(
    button(
      languageText(`+ ${k + 1}판에 메모`, `+ Note on board ${k + 1}`),
      () => compose(b, null),
      "step-board-note-ghost",
    ),
  );
  host.querySelector(".step-board-note-field")?.focus();
}
export function stepBoardNotes() {
  if (
    (view.editing || view.draft) &&
    document.activeElement?.classList.contains("step-board-note-field")
  )
    return;
  const b = stepBoardCurrent(),
    k = stepBoardIndex(),
    sign = JSON.stringify([
      stepBoardState.session,
      stepBoardState.agent?.id,
      k,
      view,
      [...marks].filter((key) => key.startsWith(stepBoardState.session + "/")),
      notes.map((n) => [n.id, n.version]),
      stepBoardState.boards.map((x) => [x.asked, x.question, x.steps.length]),
    ]);
  if (sign === drawn) return;
  drawn = sign;
  finds(b, k);
  found();
  if (b) shelf(b, k);
  else $("step-board-shelf").hidden = true;
}
export function stepBoardPop(step) {
  const pop = $("step-board-pop"),
    sign = step
      ? [
          step.id,
          stepBoardMarked(step),
          $("step-board-svg").clientWidth,
          stepBoardState.pick.tile,
        ].join("|")
      : "";
  if (sign === popped) return;
  popped = sign;
  pop.hidden = !step;
  if (!step) return;
  const b = stepBoardCurrent(),
    star = button(languageText("즐겨찾기", "Favorite"), () =>
      stepBoardMark(step),
    );
  star.prepend(element("span", stepBoardMarked(step) ? "★ " : "☆ "));
  star.setAttribute("aria-pressed", String(stepBoardMarked(step)));
  pop.replaceChildren(
    star,
    button(languageText("+ 메모", "+ Note"), () => compose(b, step)),
  );
  const tile = stepBoardView
      .tile(stepBoardState.pick.tile)
      .getBoundingClientRect(),
    box = pop.parentElement.getBoundingClientRect(),
    center = tile.left + tile.width / 2 - box.left,
    edge = pop.offsetWidth / 2 + 4;
  pop.style.left = Math.max(edge, Math.min(box.width - edge, center)) + "px";
  pop.style.top = tile.bottom - box.top + 6 + "px";
}
