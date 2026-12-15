import { button, element, error, listing } from "./common.js";
import { languageText, t } from "./i18n.js";
import { openLink } from "./links.js";
import { insertIntoConversation } from "./macros/index.js";
import { memoText } from "./memos/index.js";
import {
  reportCellRules,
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
export const typingInList = () =>
  !!document.activeElement?.classList.contains("daily-input");
function inputCell(note, number, hint, place) {
  const node = element("span", undefined, "daily-cell"),
    box = element("input", undefined, "daily-input"),
    saved = note.entered[number]?.value ?? "";
  node.dataset.type = "input";
  box.placeholder = hint;
  box.defaultValue = saved;
  box.ariaLabel = note.columns.find(({ type }) => type === "input").name;
  box.dataset.row = String(number);
  if (saved) box.dataset.saved = "";
  box.oninput = () =>
    box.closest(".daily-list")?.dispatchEvent(new Event("typed"));
  let sent = saved;
  const save = () => {
    if (box.value === sent) return;
    sent = box.value;
    place.enter(number, box.value).catch(error);
  };
  box.onblur = save;
  box.onkeydown = (event) => {
    if (event.isComposing) return;
    if (event.key === "Escape") box.value = saved;
    if (event.key !== "Enter") return;
    event.preventDefault();
    box.blur();
    save();
  };
  node.append(box);
  return node;
}
export function rowQuestion(about, note, cells) {
  const shown = cells
    .map((value, index) =>
      reportCellRules[note.columns[index].type].display === "state"
        ? stateValue(value)[2]
        : value,
    )
    .filter((value, index) => value && note.columns[index].type !== "input")
    .join(" · ");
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
function askButton(label, place, question) {
  return listing.sessions.some((s) => s.id === place.session)
    ? button(label, () => insertInto(place.session, question), "daily-ask")
    : null;
}
function passOn(note, place, body) {
  const boxes = () => [...body.querySelectorAll(".daily-input")],
    count = () =>
      boxes().reduce(
        (sum, box) =>
          sum + Number(!!box.value.trim()) - Number(!!box.defaultValue.trim()),
        Object.keys(note.entered).length,
      ),
    session = listing.sessions.find((s) => s.id === place.session),
    label = () => t("넘기기") + " · " + t("입력한") + " " + count(),
    send = button(
      label(),
      async () => {
        await Promise.all(
          boxes()
            .filter((box) => box.value !== box.defaultValue)
            .map((box) => place.enter(Number(box.dataset.row), box.value)),
        );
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
          note.columns[index].type === "input"
            ? inputCell(note, number + 1, value, place)
            : cell(value, note.columns[index].type, place.session),
        ),
        at = note.done[number + 1],
        toggle = () => place.check(number + 1, !at).catch(error),
        asked = askButton(
          t("묻기"),
          place,
          rowQuestion(place.about, note, cells),
        );
      nodes[0].prepend(button(at ? "✓" : "", toggle, "daily-check"));
      if (asked && !side) nodes[0].children[0].after(asked);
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
      if (asked) line.append(asked);
      row.append(line, ...(rest.childElementCount ? [rest] : []));
      return row;
    }),
  );
  if (place.more) body.append(place.more);
  if (note.columns.some(({ type }) => type === "input"))
    body.append(passOn(note, place, body));
  return body;
}
