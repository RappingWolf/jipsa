import { button, element, error, listing } from "./common.js";
import { languageText, t } from "./i18n.js";
import { openLink } from "./links.js";
import { insertIntoConversation } from "./macros/index.js";
import { memoText } from "./memos/index.js";
import {
  reportCellRules,
  reportInputColumn,
  reportRow,
  reportLinkIcon,
  reportStates,
} from "./packages/contracts/shared.js";

const stateValue = (value) =>
  new RegExp(`^(?:(${reportStates.join("|")}):)?(.*)$`, "s").exec(value);
function cell(value, type, session) {
  const node = element("span", undefined, "daily-cell");
  node.dataset.type = type;
  const { display, digits } = reportCellRules[type];
  if (digits) node.dataset.digits = digits;
  if (display === "state") {
    const [, mark, text] = stateValue(value);
    if (text) {
      const pill = element("span", text, "daily-state");
      if (mark) pill.dataset.state = mark;
      node.append(pill);
    }
  } else if (display === "link" && value) {
    const link = element("a", reportLinkIcon);
    link.href = value;
    link.title = value;
    link.onclick = (event) => {
      event.preventDefault();
      openLink(value, session);
    };
    node.append(link);
  } else memoText(node, value, session);
  return node;
}
// A blur save can finish between mousedown and click, or just after Tab.
const nextControls = new WeakSet();
let saving = 0;
export const typingInList = () => {
  const box = document.activeElement;
  return (
    saving > 0 ||
    nextControls.has(box) ||
    (box instanceof HTMLInputElement &&
      box.classList.contains("daily-input") &&
      box.value !== box.defaultValue)
  );
};
function inputCell(note, number, hint, place, saves) {
  const node = element("span", undefined, "daily-cell"),
    box = element("input", undefined, "daily-input"),
    saved = note.entered[number]?.value ?? "";
  node.dataset.type = "input";
  box.placeholder = hint;
  box.defaultValue = saved;
  box.ariaLabel = note.columns.find(reportInputColumn).name;
  if (saved) box.dataset.saved = "";
  box.oninput = () =>
    box.closest(".daily-list")?.dispatchEvent(new Event("typed"));
  let pending;
  const save = () => {
    if (pending || box.value === box.defaultValue) return pending;
    box.readOnly = true;
    saving++;
    pending = place
      .enter(reportRow(note, number), box.value)
      .finally(() => {
        saving--;
        pending = undefined;
        box.readOnly = false;
      })
      .then(
        (updated) => {
          box.defaultValue = box.value = box.value.trim();
          box.toggleAttribute("data-saved", !!box.value);
          box.blur();
          place.show(updated);
        },
        (cause) => {
          box.focus();
          throw cause;
        },
      );
    return pending;
  };
  saves.push(save);
  box.onblur = ({ relatedTarget }) => {
    if (relatedTarget?.closest?.(".daily-list button"))
      nextControls.add(relatedTarget);
    save()?.catch(error);
  };
  box.onkeydown = (event) => {
    if (event.isComposing || box.readOnly) return;
    if (event.key === "Escape") {
      box.value = box.defaultValue;
      box.oninput();
      box.blur();
      return;
    }
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (box.value === box.defaultValue) box.blur();
    else save().catch(error);
  };
  node.append(box);
  return node;
}
function rowText(note, cells) {
  return cells
    .map((value, index) =>
      reportCellRules[note.columns[index].type].display === "state"
        ? stateValue(value)[2]
        : value,
    )
    .filter((value, index) => value && !reportInputColumn(note.columns[index]))
    .join(" · ");
}
export function rowQuestion(about, note, cells) {
  const shown = rowText(note, cells);
  return languageText(
    `${about}의 이 줄이 무엇인지 설명해 주세요: ${shown}`,
    `Explain what this row of ${about} is: ${shown}`,
  );
}
function insertInto(id, value) {
  const session = listing.sessions.find((s) => s.id === id);
  return insertIntoConversation(
    session?.work_id || null,
    id,
    session?.runtime === "running",
    value,
  );
}
const picksKey = "jipsa.askPicks",
  allPicks = () => JSON.parse(localStorage.getItem(picksKey) || "{}");
function keepPicks(about, rows) {
  const all = allPicks();
  if (rows.length) all[about] = rows;
  else delete all[about];
  localStorage.setItem(picksKey, JSON.stringify(all));
}
export function askMenu(place, note, paper) {
  if (!listing.sessions.some((s) => s.id === place.session)) return null;
  const go = (question) => insertInto(place.session, question).catch(error);
  if (!note)
    return {
      open: button(
        t("묻기"),
        () =>
          go(
            languageText(
              `${place.about}에 적힌 내용을 설명해 주세요.`,
              `Explain what ${place.about} says.`,
            ),
          ),
        "ask-open",
      ),
      menu: null,
    };
  const rows = note.rows.map((cells) => rowText(note, cells)),
    menu = element("div", undefined, "session-menu ask-menu"),
    picked = () =>
      (allPicks()[place.about] ?? []).filter((row) => rows.includes(row)),
    open = button(
      "",
      () => {
        fill();
        const at = open.getBoundingClientRect(),
          sheet = paper.getBoundingClientRect();
        menu.showPopover();
        const width = menu.offsetWidth + 8;
        menu.style.left =
          (sheet.left - width >= 8
            ? sheet.left - width
            : sheet.right + width <= innerWidth - 8
              ? sheet.right + 8
              : Math.max(8, Math.min(at.left, innerWidth - width))) + "px";
        menu.style.top =
          Math.max(8, Math.min(at.top, innerHeight - menu.offsetHeight - 8)) +
          "px";
      },
      "ask-open",
    ),
    label = () =>
      (open.textContent =
        t("묻기") + " ▾" + (picked().length ? " · " + picked().length : "")),
    lit = (index, on) => {
      if (on && !menu.matches(":popover-open")) return;
      paper
        .querySelector(`.daily-row[data-row="${index + 1}"]`)
        ?.classList.toggle("ask-lit", on);
      menu.querySelectorAll(".ask-row")[index]?.classList.toggle("ask-lit", on);
    };
  menu.setAttribute("popover", "auto");
  menu.addEventListener("toggle", (event) => {
    if (event.newState === "closed")
      for (const row of paper.querySelectorAll(".ask-lit"))
        row.classList.remove("ask-lit");
  });
  const send = (question) => {
    menu.hidePopover();
    go(question);
  };
  function fill() {
    const chosen = new Set(picked()),
      all = button(
        "",
        () =>
          send(
            languageText(
              `${place.about}의 각 줄이 무엇인지, 왜 그 제안인지 줄마다 짧게 설명해 주세요.`,
              `Explain briefly, row by row, what each row of ${place.about} is and why it is suggested.`,
            ),
          ),
        "ask-all",
      ),
      many = button(
        "",
        () => {
          const asked = rows.filter((row) => chosen.has(row));
          send(
            languageText(
              `${place.about}의 이 줄들이 무엇인지 줄마다 설명해 주세요: ${asked.join(" / ")}`,
              `Explain each of these rows of ${place.about}: ${asked.join(" / ")}`,
            ),
          );
        },
        "ask-send",
      ),
      sync = () => {
        many.textContent = t("선택한 " + chosen.size + "줄 묻기");
        many.disabled = !chosen.size;
        keepPicks(place.about, [...chosen]);
        label();
      };
    all.textContent = t("표 전체 묻기");
    const foot = element("div", undefined, "ask-foot");
    foot.append(many, all);
    menu.replaceChildren(
      element("small", t("골라서 묻기"), "ask-section"),
      ...rows.map((text, index) => {
        const item = element("label", undefined, "ask-row"),
          box = element("input");
        box.type = "checkbox";
        box.checked = chosen.has(text);
        box.onchange = () => {
          if (box.checked) chosen.add(text);
          else chosen.delete(text);
          sync();
        };
        const only = button(
          t("이 줄만") + " →",
          () => send(rowQuestion(place.about, note, note.rows[index])),
          "ask-only",
        );
        item.append(box, element("span", note.rows[index][0]), only);
        item.onpointerenter = () => lit(index, true);
        item.onpointerleave = () => lit(index, false);
        return item;
      }),
      element("hr"),
      foot,
    );
    for (const row of paper.querySelectorAll(".daily-row[data-row]")) {
      row.onpointerenter = () => lit(Number(row.dataset.row) - 1, true);
      row.onpointerleave = () => lit(Number(row.dataset.row) - 1, false);
    }
    sync();
  }
  label();
  return { open, menu };
}
function passOn(note, place, body, saves) {
  const boxes = [...body.querySelectorAll(".daily-input")],
    hidden = Object.keys(note.entered).filter(
      (row) => Number(row) > boxes.length,
    ).length,
    count = () => hidden + boxes.filter((box) => box.value.trim()).length,
    session = listing.sessions.find((s) => s.id === place.session),
    label = () => t("넘기기") + " · " + t("입력한") + " " + count(),
    send = button(
      label(),
      async () => {
        await Promise.all(saves.map((save) => save()));
        await insertInto(session.id, place.pass);
      },
      "daily-pass",
    );
  send.onmousedown = (event) => event.preventDefault();
  send.disabled = !count() || !session;
  body.addEventListener("typed", () => {
    send.textContent = label();
    send.disabled = !count() || !session;
  });
  const foot = element("div", undefined, "daily-pass-row");
  foot.append(
    send,
    element("small", session ? place.hint : t("넣을 대화가 없습니다")),
  );
  return foot;
}
const firstColumnMin = 120,
  fits = new ResizeObserver((entries) => {
    for (const { target, borderBoxSize } of entries) {
      const width = String(Math.round(borderBoxSize[0].inlineSize));
      if (width === "0" || target.dataset.width === width) continue;
      target.dataset.width = width;
      target.classList.remove("daily-stacked");
      target.classList.add("daily-measured");
      const narrow = [
        ...target.querySelectorAll(".daily-row > .daily-cell:first-child"),
      ].some(
        (first) =>
          first.clientWidth < Math.min(firstColumnMin, first.scrollWidth),
      );
      target.classList.remove("daily-measured");
      target.classList.toggle("daily-stacked", narrow);
    }
  });
/** @param {import("./packages/contracts/shared.js").ReportList & {done:Record<number,number>,entered:Record<number,{value:string,at:number}>}} note @param {boolean} side */
export function reportListBody(note, side, place) {
  const body = element("div", undefined, "daily-list"),
    saves = [];
  body.addEventListener("focusout", (event) =>
    nextControls.delete(event.target),
  );
  body.addEventListener(
    "click",
    () => nextControls.delete(document.activeElement),
    true,
  );
  body.style.setProperty(
    "--columns",
    note.columns
      .map(({ type }, index) =>
        !index
          ? "minmax(0, 1fr)"
          : reportCellRules[type].main
            ? "fit-content(40%)"
            : "auto",
      )
      .join(" "),
  );
  if (note.columns.length > 1 && !side) {
    const head = element("div", undefined, "daily-row daily-columns");
    head.append(...note.columns.map(({ name }) => element("span", name)));
    body.append(head);
  }
  const main = Math.max(
    0,
    note.columns.findIndex(({ type }) => reportCellRules[type].main),
  );
  body.append(
    ...(place.rows ?? note.rows).map((cells, number) => {
      const row = element("div", undefined, "daily-row"),
        nodes = cells.map((value, index) =>
          reportInputColumn(note.columns[index])
            ? inputCell(note, number + 1, value, place, saves)
            : cell(value, note.columns[index].type, place.session),
        ),
        at = note.done[number + 1],
        toggle = () =>
          place.check(reportRow(note, number + 1), !at).then(place.show);
      row.dataset.row = String(number + 1);
      nodes[0].prepend(button(at ? "✓" : "", toggle, "daily-check"));
      if (at) {
        const by = element(
          "small",
          t("내가 완료") +
            " · " +
            new Date(at * 1000).toTimeString().slice(0, 5) +
            " · ",
          "daily-by",
        );
        by.append(button(t("되돌리기"), toggle, "daily-undo"));
        nodes[0].append(by);
        row.classList.add("daily-done");
      }
      const entry = note.entered[number + 1];
      if (entry)
        nodes[0].append(
          element(
            "small",
            t("내가 입력") +
              " · " +
              new Date(entry.at * 1000).toTimeString().slice(0, 5),
            "daily-by",
          ),
        );
      if (!side) {
        nodes.forEach((node, index) => {
          node.dataset.name = note.columns[index].name;
        });
        row.append(...nodes);
        return row;
      }
      const line = element("div", undefined, "daily-line"),
        rest = element("div", undefined, "daily-rest");
      nodes[main].classList.add("daily-main");
      nodes.forEach((node, index) => {
        if (index <= main || reportCellRules[note.columns[index].type].inline)
          line.append(node);
        else if (cells[index]) rest.append(node);
      });
      row.append(line, ...(rest.childElementCount ? [rest] : []));
      return row;
    }),
  );
  if (place.more) body.append(place.more);
  if (note.columns.some(reportInputColumn))
    body.append(passOn(note, place, body, saves));
  if (!side) fits.observe(body);
  return body;
}
