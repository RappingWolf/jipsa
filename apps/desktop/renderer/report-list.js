import { button, element, error, listing } from "./common.js";
import { t } from "./i18n.js";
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

function cell(value, type, session) {
  const node = element("span", undefined, "daily-cell");
  node.dataset.type = type;
  const { display, digits } = reportCellRules[type];
  if (digits) node.dataset.digits = digits;
  if (display === "state") {
    const [, mark, text] = new RegExp(
      `^(?:(${reportStates.join("|")}):)?(.*)$`,
      "s",
    ).exec(value);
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
export const typingInList = () =>
  !!document.activeElement?.classList.contains("daily-input");
function inputCell(note, number, hint, place) {
  const node = element("span", undefined, "daily-cell"),
    box = element("input", undefined, "daily-input"),
    saved = note.entered[number]?.value ?? "";
  node.dataset.type = "input";
  box.placeholder = hint;
  box.defaultValue = saved;
  box.ariaLabel = note.columns.find(reportInputColumn).name;
  if (saved) box.dataset.saved = "";
  box.onkeydown = async (event) => {
    if (event.isComposing || box.readOnly) return;
    if (event.key === "Escape") {
      box.value = saved;
      box.blur();
      return;
    }
    if (event.key !== "Enter") return;
    event.preventDefault();
    box.readOnly = true;
    try {
      const updated = await place.enter(reportRow(note, number), box.value);
      box.blur();
      place.show(updated);
    } catch (e) {
      error(e);
    } finally {
      box.readOnly = false;
    }
  };
  node.append(box);
  return node;
}
function passOn(note, place) {
  const entered = Object.keys(note.entered).length,
    session = listing.sessions.find((s) => s.id === place.session),
    send = button(
      t("넘기기") + " · " + t("입력한") + " " + entered,
      () =>
        insertIntoConversation(
          session.work_id || null,
          session.id,
          session.runtime === "running",
          place.pass,
        ).catch(error),
      "daily-pass",
    );
  send.disabled = !entered || !session;
  const foot = element("div", undefined, "daily-pass-row");
  foot.append(
    send,
    element("small", session ? place.hint : t("넣을 대화가 없습니다")),
  );
  return foot;
}
/** @param {import("./packages/contracts/shared.js").ReportList & {done:Record<number,number>,entered:Record<number,{value:string,at:number}>}} note @param {boolean} side */
export function reportListBody(note, side, place) {
  const body = element("div", undefined, "daily-list");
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
            ? inputCell(note, number + 1, value, place)
            : cell(value, note.columns[index].type, place.session),
        ),
        at = note.done[number + 1],
        toggle = () =>
          place.check(reportRow(note, number + 1), !at).then(place.show);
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
  if (note.columns.some(reportInputColumn)) body.append(passOn(note, place));
  return body;
}
