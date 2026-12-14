import {
  $,
  button,
  element,
  error,
  exposeToScripts,
  listing,
  rpc,
} from "./common.js";
import { agentName, conversationPlace } from "./conversations/names.js";
import { languageText, t, uiLanguage } from "./i18n.js";
import { insertIntoConversation } from "./macros/index.js";
import { memoText } from "./memos/index.js";
import {
  cliName,
  dailyWidthNames,
  dailyWidths,
  reportCalendarWeekLines,
  reportCellRules,
  reportLinkIcon,
  reportStates,
} from "./packages/contracts/shared.js";
import { documentLink } from "./packages/documents/shared.js";
import { openWorkTask } from "./tasks/decisions.js";
import { statusChip } from "./tasks/card-parts.js";
import { taskClosed } from "./packages/tasks/shared.js";
import { selectSession } from "./terminal/index.js";
import { openLink } from "./links.js";
import { ago, dueChip, localDate } from "./time.js";

const hosts = () =>
    [
      [
        $("glance"),
        false,
        !$("glance").hidden && $("glance").dataset.mode === "daily",
      ],
      [
        $("daily-side"),
        true,
        $("document-split").dataset.view !== "conversation" &&
          $("document-split").dataset.pane === "daily",
      ],
    ].filter(([, , shown]) => shown),
  open = new Set();
let report = { written: null, agent: null, writer: null, notes: [] },
  drawn = "",
  dragged = null;
function when(value) {
  const at = new Date(value * 1000),
    locale = uiLanguage === "en" ? "en-US" : "ko-KR";
  return [
    at.toLocaleDateString(locale, {
      year: "numeric",
      month: "numeric",
      day: "numeric",
      weekday: "short",
    }),
    at.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" }),
  ];
}
/** @param {string} value @param {import("./packages/contracts/shared.js").ReportCell} type */
function cell(value, type) {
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
      openLink(value, report.writer);
    };
    node.append(link);
  } else memoText(node, value, report.writer);
  return node;
}
function inputCell(note, number, hint) {
  const node = element("span", undefined, "daily-cell"),
    box = element("input", undefined, "daily-input"),
    saved = note.entered[number]?.value ?? "";
  node.dataset.type = "input";
  box.placeholder = hint;
  box.value = saved;
  box.ariaLabel = note.columns.find(({ type }) => type === "input").name;
  if (saved) box.dataset.saved = "";
  box.onkeydown = (event) => {
    if (event.isComposing) return;
    if (event.key === "Escape") box.value = saved;
    if (event.key !== "Enter") return;
    event.preventDefault();
    rpc("daily_enter", { id: note.id, row: number, value: box.value })
      .then(show)
      .catch(error);
  };
  node.append(box);
  return node;
}
function passOn(note) {
  const entered = Object.keys(note.entered).length,
    session = listing.sessions.find((s) => s.id === report.writer),
    send = button(
      t("넘기기") + " · " + t("입력한") + " " + entered,
      () =>
        insertIntoConversation(
          session.work_id || null,
          session.id,
          session.runtime === "running",
          languageText(
            `당일 보고 '${note.title}' 포스트잇에 입력한 값을 ${cliName} daily로 읽고 처리해 주세요.`,
            `Read what I typed in the '${note.title}' post-it of the daily report with ${cliName} daily and handle it.`,
          ),
        ).catch(error),
      "daily-pass",
    );
  send.disabled = !entered || !session;
  const foot = element("div", undefined, "daily-pass-row");
  foot.append(
    send,
    element(
      "small",
      session
        ? t("보고를 쓴 대화 입력칸에 넣음 · Enter는 직접")
        : t("보고를 쓴 대화가 없습니다"),
    ),
  );
  return foot;
}
/** @param {import("./packages/contracts/shared.js").ReportList & {id:string,done:Record<number,number>,entered:Record<number,{value:string,at:number}>}} note @param {boolean} side */
function listBody(note, side) {
  const body = element("div", undefined, "daily-list"),
    shown =
      note.show && !open.has(note.id)
        ? note.rows.slice(0, note.show)
        : note.rows;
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
    ...shown.map((cells, number) => {
      const row = element("div", undefined, "daily-row"),
        nodes = cells.map((value, index) =>
          note.columns[index].type === "input"
            ? inputCell(note, number + 1, value)
            : cell(value, note.columns[index].type),
        ),
        at = note.done[number + 1],
        toggle = () =>
          rpc("daily_check", { id: note.id, row: number + 1, done: !at }).then(
            show,
          );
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
  if (note.show && note.rows.length > note.show)
    body.append(
      button(
        open.has(note.id)
          ? t("접기")
          : t("더 보기") + " " + (note.rows.length - note.show),
        () => {
          if (!open.delete(note.id)) open.add(note.id);
          draw(true);
        },
        "daily-more",
      ),
    );
  if (note.columns.some(({ type }) => type === "input"))
    body.append(passOn(note));
  if (note.doc) {
    const all = button(
      t("전체 내역") + " ↗",
      () => openLink(documentLink(note.doc)),
      "daily-more",
    );
    body.append(all);
  }
  return body;
}
function boardBody(note) {
  const body = element("div", undefined, "daily-board");
  body.style.setProperty("--columns", note.columns.length);
  body.append(
    ...note.columns.map((name) => {
      const column = element("div", undefined, "daily-column");
      column.append(
        element("b", name),
        ...note.items
          .filter((item) => item.column === name)
          .map((item) => {
            if (!item.number) {
              const line = element("div", undefined, "daily-card");
              memoText(line, item.text, report.writer);
              return line;
            }
            const card = button(
              "",
              () => openWorkTask(item.work_id, item.number).catch(error),
              "daily-card",
            );
            card.append(
              element("i", "#" + item.number),
              item.title,
              ...(taskClosed(item)
                ? [statusChip({ ...item, record: { sent: item.sent } })]
                : item.due
                  ? [dueChip(item.due)]
                  : []),
              element("small", item.work),
            );
            return card;
          }),
      );
      return column;
    }),
  );
  return body;
}
function timesBody(note) {
  const minutes = (value) =>
      Number(value.slice(0, 2)) * 60 + Number(value.slice(3)),
    first = Math.floor(
      Math.min(...note.slots.map((slot) => minutes(slot.from))) / 60,
    ),
    last = Math.ceil(
      Math.max(...note.slots.map((slot) => minutes(slot.to))) / 60,
    ),
    body = element("div", undefined, "daily-times"),
    shortest = 0.5,
    today = new Date(),
    now =
      new Date(report.written * 1000).toDateString() === today.toDateString()
        ? today.getHours() * 60 + today.getMinutes()
        : -1;
  for (let hour = first; hour <= last; hour++) {
    const line = element(
      "span",
      String(hour).padStart(2, "0") + ":00",
      "daily-time-hour",
    );
    line.style.setProperty("--at", String(hour - first));
    if (Math.abs(now - hour * 60) < 15) line.dataset.now = "true";
    body.append(line);
  }
  let free = 0;
  for (const slot of note.slots) {
    const box = element("div", undefined, "daily-time-box"),
      text = element("span"),
      at = Math.max(minutes(slot.from) / 60 - first, free),
      long = Math.max(minutes(slot.to) / 60 - first - at, shortest);
    box.style.setProperty("--at", String(at));
    box.style.setProperty("--long", String(long));
    free = at + long;
    if (now >= minutes(slot.to)) box.dataset.past = "true";
    if (now >= minutes(slot.from) && now < minutes(slot.to))
      box.dataset.now = "true";
    memoText(text, slot.text, report.writer);
    box.append(element("small", slot.from + "–" + slot.to), text);
    body.append(box);
  }
  body.style.setProperty("--hours", String(Math.max(last - first, free)));
  if (now >= first * 60 && now <= last * 60) {
    const line = element("span", undefined, "daily-time-now");
    line.append(element("small", t("지금")));
    line.style.setProperty("--at", String(now / 60 - first));
    body.append(line);
  }
  return body;
}
function calendarBody(note, side) {
  const body = element("div", undefined, "daily-calendar"),
    [year, month] = note.month.split("-").map(Number),
    first = new Date(year, month - 1, 1).getDay(),
    last = new Date(year, month, 0).getDate(),
    two = (value) => String(value).padStart(2, "0"),
    date = (day) => note.month + "-" + two(day),
    today = localDate(),
    names = [...Array(7)].map((_, index) =>
      new Date(2023, 0, 1 + index).toLocaleDateString(
        uiLanguage === "en" ? "en-US" : "ko-KR",
        { weekday: "short" },
      ),
    ),
    wide = note.width === "wide" && !side,
    all = open.has(note.id),
    cap = all ? Infinity : reportCalendarWeekLines,
    toggle = () => {
      if (!open.delete(note.id)) open.add(note.id);
      draw(true);
    },
    days = note.days.map((day) => ({
      ...day,
      a: day.from < date(1) ? 1 : Number(day.from.slice(8)),
      b: day.to > date(last) ? last : Number(day.to.slice(8)),
    })),
    dot = (tone) => {
      const mark = element("u");
      mark.dataset.tone = tone;
      return mark;
    },
    words = (day) => {
      const text = element("span");
      memoText(text, day.text, report.writer);
      return text;
    },
    head = element("div", undefined, "daily-week");
  head.dataset.head = "true";
  head.append(...names.map((name) => element("b", name)));
  body.append(head);
  for (let start = 1 - first; start <= last; start += 7) {
    const week = element("div", undefined, "daily-week"),
      end = start + 6,
      lanes = [],
      hidden = {};
    for (const day of days
      .filter(
        (day) => (wide || day.a !== day.b) && day.a <= end && day.b >= start,
      )
      .sort((x, y) => y.key - x.key || y.b - y.a - (x.b - x.a) || x.a - y.a)) {
      let lane = 0;
      while (lanes[lane]?.some((other) => other.a <= day.b && other.b >= day.a))
        lane++;
      (lanes[lane] ??= []).push(day);
      const from = Math.max(day.a, start),
        to = Math.min(day.b, end);
      if (lane >= cap) {
        for (let at = from; at <= to; at++) hidden[at] = (hidden[at] ?? 0) + 1;
        continue;
      }
      const mark = element(day.a === day.b ? "p" : "em");
      mark.dataset.tone = day.color;
      mark.style.gridRow = String(lane + 2);
      mark.style.gridColumn = from - start + 1 + " / " + (to - start + 2);
      if (day.key) mark.dataset.key = "true";
      if (date(day.b) < today) mark.dataset.past = "true";
      if (day.a < start) mark.dataset.from = "true";
      if (day.b > end) mark.dataset.on = "true";
      if (!wide) mark.title = day.text;
      else if (day.a === day.b && !day.key)
        mark.append(dot(day.color), words(day));
      else mark.append(words(day));
      week.append(mark);
    }
    for (const [at, count] of Object.entries(hidden)) {
      const more = button("+" + count, toggle, "daily-day-more");
      more.style.gridRow = String(cap + 2);
      more.style.gridColumn = String(Number(at) - start + 1);
      week.append(more);
    }
    for (let column = 0; column < 7; column++) {
      const at = start + column,
        cell = element("div");
      cell.style.gridColumn = String(column + 1);
      if (at >= 1 && at <= last) {
        const own = days.filter((day) => day.a === at && day.b === at),
          key = own.find((day) => day.key);
        cell.append(element("i", String(at)));
        if (date(at) < today) cell.dataset.past = "true";
        if (date(at) === today) cell.dataset.today = "true";
        if (key) Object.assign(cell.dataset, { key: "true", tone: key.color });
        if (!wide && own.length) {
          const marks = element("span");
          marks.append(...own.map((day) => dot(day.color)));
          cell.append(marks);
        }
      }
      week.append(cell);
    }
    body.append(week);
  }
  if (!wide) {
    const list = element("ul", undefined, "daily-days"),
      name = (at) => names[(first + at - 1) % 7];
    list.append(
      ...(all ? days : days.slice(0, 6)).map((day) => {
        const line = element("li");
        line.dataset.tone = day.color;
        if (day.key) line.dataset.key = "true";
        if (date(day.b) < today) line.dataset.past = "true";
        if (date(day.a) <= today && today <= date(day.b))
          line.dataset.today = "true";
        line.append(
          element(
            "small",
            day.a === day.b
              ? day.a + " " + name(day.a)
              : day.a + "–" + day.b + " " + name(day.a) + "–" + name(day.b),
          ),
          dot(day.color),
          words(day),
        );
        return line;
      }),
    );
    body.append(list);
  }
  if (all || (!wide && days.length > 6))
    body.append(
      button(
        all ? t("접기") : t("더 보기") + " " + (days.length - 6),
        toggle,
        "daily-more",
      ),
    );
  return body;
}
export const reportBodies = {
  note: (note) => {
    const nodes = note.big ? [element("div", note.big, "daily-big")] : [];
    if (note.text) {
      const text = element("p");
      memoText(text, note.text, report.writer);
      nodes.push(text);
    }
    return nodes;
  },
  list: (note, side) => [listBody(note, side)],
  board: (note) => [boardBody(note)],
  times: (note) => [timesBody(note)],
  calendar: (note, side) => [calendarBody(note, side)],
};
function paper(note, side) {
  const node = element("section", undefined, "daily-note"),
    head = element("header");
  Object.assign(node.dataset, {
    id: note.id,
    kind: note.kind,
    color: note.color,
    width: note.width,
  });
  head.draggable = true;
  head.title = t("끌어서 옮기기");
  const title = element("span", note.title);
  if (note.marker) title.dataset.color = note.marker;
  head.append(title);
  if (note.kind === "list")
    head.append(element("em", String(note.rows.length)));
  if (report.written && note.updated > report.written + 60)
    head.append(element("em", when(note.updated)[1] + " " + t("고침")));
  if (!side) {
    const width = button(
      t(dailyWidthNames[note.width]),
      () =>
        rpc("daily_width", {
          id: note.id,
          width:
            dailyWidths[
              (dailyWidths.indexOf(note.width) + 1) % dailyWidths.length
            ],
        })
          .then(show)
          .catch(error),
      "daily-width",
    );
    width.title = t("너비 바꾸기");
    head.append(width);
  }
  node.append(head);
  node.append(...reportBodies[note.kind](note, side));
  head.ondragstart = (event) => {
    dragged = note.id;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", note.id);
    node.dataset.dragging = "true";
  };
  head.ondragend = () => {
    dragged = null;
    delete node.dataset.dragging;
  };
  node.ondragover = (event) => {
    if (!dragged || dragged === note.id) return;
    event.preventDefault();
    const at = node.getBoundingClientRect();
    node.dataset.drop = (
      side
        ? event.clientY < at.top + at.height / 2
        : event.clientX < at.left + at.width / 2
    )
      ? "before"
      : "after";
  };
  node.ondragleave = () => delete node.dataset.drop;
  node.ondrop = (event) => {
    event.preventDefault();
    const ids = ordered(side)
      .map((other) => other.id)
      .filter((id) => id !== dragged);
    ids.splice(
      ids.indexOf(note.id) + (node.dataset.drop === "after" ? 1 : 0),
      0,
      dragged,
    );
    delete node.dataset.drop;
    rpc("daily_order", { ids, side }).then(show).catch(error);
  };
  return node;
}
function ordered(side) {
  return side
    ? [...report.notes].sort((a, b) => a.side_position - b.side_position)
    : report.notes;
}
function writer() {
  const session = listing.sessions.find((s) => s.id === report.writer);
  return session && conversationPlace(session);
}
function board(side) {
  const page = element("div", undefined, "daily"),
    head = element("header"),
    grid = element("div", undefined, "daily-grid");
  page.dataset.side = String(side);
  const line = element("p", undefined, "muted");
  if (report.written) {
    const where = writer();
    if (where) {
      const go = button(where, () => selectSession(report.writer).catch(error));
      go.title = t("이 보고를 쓴 대화로 갑니다");
      line.append(
        when(report.written)[0] + " · ",
        go,
        " · " + agentName(report.agent) + " · " + when(report.written)[1],
      );
    } else
      line.append(
        when(report.written)[0] +
          " · " +
          agentName(report.agent) +
          (uiLanguage === "en" ? " wrote it at " : "가 ") +
          when(report.written)[1] +
          (uiLanguage === "en" ? "" : "에 씀"),
      );
    line.append(" · " + ago(report.written));
  }
  head.append(element("h2", t("당일 보고")), line);
  grid.append(...ordered(side).map((note) => paper(note, side)));
  page.append(
    head,
    report.notes.length
      ? grid
      : element(
          "p",
          t(
            "아직 당일 보고가 없습니다. 대화에서 '당일 보고' 매크로를 누르거나, AI에게 당일 보고를 써 달라고 하세요.",
          ),
          "muted daily-empty",
        ),
  );
  return page;
}
function draw(force = false) {
  const now = JSON.stringify([
    report,
    report.written && [when(report.written), ago(report.written), writer()],
    hosts().map(([host]) => host.id),
  ]);
  if (dragged || (!force && now === drawn)) return;
  drawn = now;
  for (const [host, side] of hosts()) {
    const page = board(side);
    const scroll = host.scrollTop;
    host.replaceChildren(page);
    host.scrollTop = scroll;
  }
}
function show(next) {
  report = next;
  draw();
}
export async function refreshDaily(force = false) {
  if (!hosts().length) return;
  report = await rpc("daily_read");
  draw(force);
}
async function dailyPicture() {
  report = await rpc("daily_read");
  const page = board(false),
    stage = element("div"),
    look = getComputedStyle(document.body),
    width = 1200;
  stage.style.cssText = `position:fixed;left:-99999px;top:0;width:${width}px`;
  stage.append(page);
  document.body.append(stage);
  const height = Math.ceil(stage.getBoundingClientRect().height) + 24;
  stage.remove();
  const css = [...document.styleSheets]
      .flatMap((sheet) => [...sheet.cssRules])
      .map((rule) => rule.cssText)
      .join("\n")
      .replaceAll(":root", "[data-shot]")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;"),
    image = new Image(),
    canvas = element("canvas"),
    pen = canvas.getContext("2d");
  image.src =
    "data:image/svg+xml;charset=utf-8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" data-shot="" data-theme="${document.documentElement.dataset.theme}" style="width:${width}px;height:${height}px;background:${look.backgroundColor};color:${look.color};font:${look.font.replaceAll('"', "'")}"><style>${css}</style>${new XMLSerializer().serializeToString(page)}</div></foreignObject></svg>`,
    );
  await image.decode();
  canvas.width = width * 2;
  canvas.height = height * 2;
  pen.scale(2, 2);
  pen.drawImage(image, 0, 0);
  return canvas.toDataURL("image/png");
}
exposeToScripts({ refreshDaily, dailyPicture }, {});
