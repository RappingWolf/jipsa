import {
  $,
  button,
  dateBox,
  element,
  error,
  exposeToScripts,
  listing,
  rpc,
} from "./common.js";
import { workTitle } from "./conversations/names.js";
import { refreshDaily } from "./daily.js";
import { deployList, shownState } from "./deploys/index.js";
import { readWorkDocument } from "./documents/index.js";
import { t, uiLanguage } from "./i18n.js";
import { elapsed, localDate } from "./time.js";
import "./memos/reminders.js";
import { prStateName } from "./packages/tasks/shared.js";
import { savedChoice, viewChoice, viewSettings } from "./settings/choices.js";
import { taskColumnStatus, taskColumnStatuses } from "./tasks/views.js";
import { openWorkTask } from "./tasks/decisions.js";
import {
  openWorkBoard,
  taskMarks,
  taskShownStatus,
  taskStatusName,
  taskStatusParts,
  taskStatusText,
} from "./tasks/index.js";
import {
  onPrStates,
  prChip,
  prLineChip,
  prLineState,
  prStateNames,
  prStates,
  pullOf,
} from "./tasks/pr-state.js";
import { pressable } from "./glance-widgets.js";
import {
  counted,
  foldList,
  foldStats,
  groupBy,
  segment,
} from "./glance-fold.js";
import { draw as drawWorkspace } from "./workspace.js";

/** @import {RecentTask} from "../../../packages/tasks" */
const page = $("glance"),
  entry = $("open-glance"),
  viewKey = "jipsa.glance.view",
  showKey = "jipsa.glance.show",
  pickKey = "jipsa.glance.pick.",
  sortKey = "jipsa.glance.sort",
  prGroupKey = "jipsa.glance.prGroup",
  sorts = [
    ["new", "최근에 고친 순"],
    ["old", "오래 전에 고친 순"],
    ["created", "만든 순"],
  ],
  periodKey = "jipsa.view.glancePeriod",
  reportPeriods = viewSettings[periodKey],
  open = { works: new Set(), stories: new Set(), more: new Set() },
  picks = {
    report: [
      ["all", "바뀐 카드 전체"],
      ["done", "완료"],
      ["doing", "진행 중"],
      ["left", "남음"],
    ],
    decisions: [
      ["all", "전체"],
      ["ask", "답 기다림"],
      ["check", "확인하면 끝남"],
    ],
    backlog: [["all", "전체"]],
    progress: [["all", "전체"]],
  };
/** @type {number|"custom"|null} */
let days = null;
let range = null,
  state = "all",
  mode = "report",
  /** @type {{work:string, story:number, title:string}|null} */
  detail = null,
  /** @type {RecentTask[]} */
  cards = [],
  documents = [],
  drawn = "";
const view = () =>
    localStorage.getItem(viewKey) === "board" ? "board" : "list",
  wide = () => mode === "report" && localStorage.getItem(showKey) === "all",
  picked = () => localStorage.getItem(pickKey + mode) || "all",
  sort = () => savedChoice(sortKey, sorts),
  fits = (key, card) =>
    key === "all" ||
    (key === "ask"
      ? !!card.blocked
      : key === "check"
        ? !card.blocked
        : key === "doing"
          ? card.status === "doing" || card.status === "review"
          : key === (card.status === "done" ? "done" : "left") &&
            card.status !== "cancelled"),
  shown = () => cards.filter((card) => fits(picked(), card)),
  idle = (card) => wide() && card.updated < span().since,
  period = () => days ?? Number(viewChoice(periodKey)),
  span = () => {
    const { from, to } = reportDateRange(period());
    return { since: from.getTime() / 1000, until: to.getTime() / 1000 };
  },
  /** @type {(value: Date) => string} */
  day = (value) =>
    value.toLocaleDateString(uiLanguage === "en" ? "en-US" : "ko-KR", {
      month: "numeric",
      day: "numeric",
    });
export const glanceTitles = {
  report: "주간 보고",
  prs: "PR 명단",
  daily: "당일 보고",
  decisions: "결재판",
  backlog: "백로그",
  progress: "진행 중",
};
export function glanceShown() {
  return page.hidden ? false : mode;
}
function openTask(task) {
  return () => openWorkTask(task.work_id, task.number).catch(error);
}
function top(task) {
  const line = element("span", undefined, "task-card-top");
  line.append(element("span", "#" + task.number));
  line.append(...taskMarks(task));
  line.append(
    ...prChip(task.work_id, task.number),
    element("span", day(new Date(task.updated * 1000)), "glance-day"),
  );
  return line;
}
function ordered(items) {
  return [...items].sort((a, b) =>
    sort() === "old"
      ? a.updated - b.updated
      : sort() === "created"
        ? b.created - a.created
        : b.updated - a.updated,
  );
}
function board(items) {
  const columns = element("div", undefined, "glance-columns");
  columns.style.setProperty("--task-status-count", taskColumnStatuses.length);
  for (const status of taskColumnStatuses) {
    const under = items.filter((task) => taskColumnStatus(task) === status),
      column = element("section", undefined, "task-column"),
      head = element("h3", undefined, "task-column-head");
    column.dataset.status = status;
    head.append(
      element("span", taskStatusText(status)),
      element("span", String(under.length), "task-column-count"),
    );
    column.append(
      head,
      ...under.map((task) => {
        const card = button("", openTask(task), "task-card");
        card.dataset.status = taskShownStatus(task);
        card.append(top(task), element("span", task.title, "task-title"));
        return card;
      }),
    );
    columns.append(column);
  }
  return columns;
}
function list(items) {
  const rows = element("div", undefined, "glance-list");
  for (const task of ordered(items)) {
    const row = button("", openTask(task), "glance-row"),
      shownStatus = taskShownStatus(task),
      status = element("span", taskStatusText(shownStatus), "glance-status"),
      main = element("span", undefined, "glance-main"),
      title = element("span", undefined, "glance-title");
    status.dataset.status = shownStatus;
    title.append(element("small", "#" + task.number), " " + task.title);
    if (idle(task)) title.append(element("span", t("미진행"), "fold-idle"));
    title.append(...taskMarks(task));
    title.append(...prChip(task.work_id, task.number, true));
    main.append(title);
    if (task.why) {
      const why = element("span", undefined, "glance-why");
      why.append(element("small", t("왜")), " " + task.why);
      main.append(why);
    }
    row.append(
      status,
      main,
      element("span", day(new Date(task.updated * 1000)), "glance-sub"),
    );
    rows.append(row);
  }
  return rows;
}
function empty(text) {
  return element("p", t(text), "muted");
}
function reportDateRange(length) {
  if (length === "custom")
    return {
      from: new Date(range.from + "T00:00:00"),
      to: new Date(range.to + "T23:59:59.999"),
    };
  const to = new Date();
  to.setHours(23, 59, 59, 999);
  const from = new Date(
    to.getFullYear(),
    to.getMonth(),
    to.getDate() - length + 1,
  );
  return { from, to };
}
function periodControl() {
  const pick = element("select"),
    label = element("label", t("기간") + " ");
  for (const [length] of reportPeriods.options) {
    const { from, to } = reportDateRange(Number(length));
    pick.add(
      new Option(
        t("최근 " + Number(length) / 7 + "주") +
          " · " +
          day(from) +
          " ~ " +
          day(to),
        length,
      ),
    );
  }
  pick.add(new Option(t("날짜 지정"), "custom"));
  pick.value = String(period());
  pick.onchange = () => {
    if (pick.value === "custom") {
      const { from, to } = reportDateRange(Number(reportPeriods.fallback));
      range ??= { from: localDate(from), to: localDate(to) };
      days = "custom";
    } else days = Number(pick.value);
    refreshGlance(true).catch(error);
  };
  label.append(pick);
  if (period() !== "custom") return [label];
  const dates = element("label", undefined, "glance-range");
  for (const side of ["from", "to"]) {
    const input = dateBox(range[side]);
    input.setAttribute("aria-label", t(side === "from" ? "시작일" : "끝일"));
    input.onblur = () => {
      if (!input.value || input.value === range[side]) return;
      range = { ...range, [side]: input.value };
      refreshGlance(true).catch(error);
    };
    input.onkeydown = (event) => {
      if (event.key === "Enter") input.blur();
    };
    dates.append(...(side === "to" ? [" ~ "] : []), input);
  }
  return [label, dates];
}
function choice(label, choices, value, change) {
  const pick = element("select"),
    box = element("label", t(label) + " ");
  for (const [key, name] of choices) pick.add(new Option(t(name), key));
  pick.value = value;
  pick.onchange = () => change(pick.value);
  box.append(pick);
  return box;
}
const rowStateName = (row) =>
  t(prStateName({ state: row.state, review: row.card.review }));
function prLabel(url) {
  const pull = pullOf(url);
  return pull
    ? pull.repo + " #" + pull.number
    : url.replace(/^https?:\/\//, "");
}
function roll() {
  const head = element("header"),
    bar = element("div", undefined, "glance-bar"),
    { since, until } = span(),
    rows = prStates()
      .filter(
        (card) =>
          workTitle(card.work_id, "") &&
          card.updated >= since &&
          card.updated <= until,
      )
      .sort((a, b) => b.updated - a.updated)
      .flatMap((card) =>
        card.prs.map((url) => ({ card, url, state: prLineState(card, url) })),
      )
      .filter((row) => state === "all" || row.state === state);
  head.append(
    element("h2", t(glanceTitles.prs)),
    element(
      "p",
      t(
        localStorage.getItem(prGroupKey) === "deploy"
          ? "모든 업무의 카드에 적힌 PR을 배포별로"
          : "모든 업무의 카드에 적힌 PR을 날짜별로",
      ),
      "muted",
    ),
  );
  bar.append(
    ...periodControl(),
    choice(
      "상태",
      [["all", "전체"], ...Object.entries(prStateNames)],
      state,
      (next) => {
        state = next;
        draw();
      },
    ),
  );
  const byDeploy = localStorage.getItem(prGroupKey) === "deploy",
    groups = element("span", undefined, "glance-view");
  groups.setAttribute("role", "group");
  for (const [key, name] of [
    ["day", "날짜별"],
    ["deploy", "배포별"],
  ]) {
    const pick = button(t(name), () => {
      localStorage.setItem(prGroupKey, key);
      draw();
    });
    pick.setAttribute("aria-pressed", String(byDeploy === (key === "deploy")));
    groups.append(pick);
  }
  bar.append(groups);
  const date = (card) =>
      new Date(card.updated * 1000).toLocaleDateString(
        uiLanguage === "en" ? "en-US" : "ko-KR",
        { month: "numeric", day: "numeric" },
      ),
    section = (name, note, rows, dated, extra = "") => {
      const title = element("div", undefined, "pr-day"),
        box = element("div", undefined, "pr-roll" + extra);
      title.append(element("b", name), element("span", note));
      for (const { card, url, state } of rows) {
        const line = element("div", undefined, "pr-roll-row"),
          link = pressable(element("span", prLabel(url), "pr-roll-link"), () =>
            window.jipsa.open(url).catch(error),
          ),
          task = button(
            "",
            () => openWorkTask(card.work_id, card.number).catch(error),
            "pr-roll-card",
          );
        link.setAttribute("role", "link");
        link.title = url;
        link.append(element("i", "↗"));
        task.append(element("small", "#" + card.number), card.title);
        line.append(
          prLineChip(card, state),
          link,
          task,
          element(
            "span",
            (dated ? date(card) + " · " : "") + workTitle(card.work_id),
            "pr-roll-work",
          ),
        );
        box.append(line);
      }
      return [title, box];
    };
  const finished = (deploy) =>
    !!deploy.closed_at || shownState(deploy)[1] === "deployed";
  let body;
  if (byDeploy) {
    const shown = deployList
        .filter((deploy) =>
          rows.some((row) => row.card.deploy_id === deploy.id),
        )
        .sort((a, b) => Number(finished(a)) - Number(finished(b))),
      loose = rows
        .filter(
          (row) => !shown.some((deploy) => deploy.id === row.card.deploy_id),
        )
        .sort(
          (a, b) => Number(b.state === "merged") - Number(a.state === "merged"),
        );
    body = [
      ...shown.flatMap((deploy) => {
        const under = rows.filter((row) => row.card.deploy_id === deploy.id);
        return section(
          "📦 " + deploy.name,
          shownState(deploy)[0] + " · PR " + under.length,
          under,
          true,
        );
      }),
      ...(loose.length
        ? section(
            t("배포에 안 든 PR"),
            [...new Set(loose.map(rowStateName))]
              .map(
                (name) =>
                  name +
                  " " +
                  loose.filter((row) => rowStateName(row) === name).length,
              )
              .join(" · "),
            loose,
            true,
            " loose",
          )
        : []),
    ];
  } else {
    const byDay = new Map();
    for (const row of rows) {
      const at = new Date(row.card.updated * 1000).toDateString();
      byDay.set(at, [...(byDay.get(at) ?? []), row]);
    }
    body = [...byDay].flatMap(([at, under]) =>
      section(
        new Date(at).toLocaleDateString(
          uiLanguage === "en" ? "en-US" : "ko-KR",
          { month: "numeric", day: "numeric", weekday: "short" },
        ),
        "PR " + under.length,
        under,
        false,
      ),
    );
  }
  page.replaceChildren(
    head,
    bar,
    ...(body.length ? body : [empty("이 기간에 PR이 적힌 카드가 없습니다.")]),
  );
}
function sub(items) {
  if (mode === "decisions") {
    const asks = items.filter((card) => card.blocked).length,
      oldest = Math.min(...items.map((card) => card.updated));
    return [
      items.length > asks && t("확인하면 끝남") + " " + (items.length - asks),
      asks && t("답 기다림") + " " + asks,
      t("가장 오래된 것") +
        " " +
        elapsed(oldest) +
        (uiLanguage === "ko" ? "째" : ""),
    ]
      .filter(Boolean)
      .join(" · ");
  }
  const stories = groupBy(
      items.filter((card) => card.story),
      (card) => card.story,
    ),
    lead = stories.length
      ? stories[0][1][0].story_title +
        (stories.length > 1
          ? " " + t("외 " + (stories.length - 1) + "개 스토리")
          : "")
      : [...items].sort((a, b) => b.updated - a.updated)[0].title;
  if (mode === "backlog") return lead;
  return [
    lead,
    ...["review", "doing", "todo", "backlog"]
      .map((status) => [
        status,
        items.filter((card) => card.status === status).length,
      ])
      .filter(([, number]) => number)
      .map(([status, number]) => taskStatusName(status) + " " + number),
  ].join(" · ");
}
function mark(card) {
  return mode === "decisions" && card.blocked && !card.answered
    ? { symbol: "?", name: t("답 기다림"), status: "ask" }
    : { ...taskStatusParts(card.status), status: card.status };
}
function stats(base, works) {
  return foldStats(
    picks[mode].map(([key, label]) => [
      key,
      t(key === "all" && wide() ? "전체" : label),
      counted(base.filter((card) => fits(key, card))).length,
    ]),
    picked(),
    (key) => {
      localStorage.setItem(pickKey + mode, key);
      draw();
    },
    works,
  );
}
function favorites() {
  const favorites = element("section", undefined, "glance-favorites"),
    grid = element("div", undefined, "glance-documents");
  for (const doc of documents) {
    const item = button(
        "",
        async () => {
          showGlance(false);
          await openWorkBoard(doc.work_id);
          await readWorkDocument(doc.work_id, doc.document_id, doc.version);
        },
        "glance-document",
      ),
      at = day(new Date(doc.created * 1000));
    item.append(
      element("span", "★ " + doc.name, "glance-document-name"),
      element(
        "span",
        [workTitle(doc.work_id), doc.folder, t("고친 날") + " " + at]
          .filter(Boolean)
          .join(" · "),
        "glance-sub",
      ),
    );
    grid.append(item);
  }
  favorites.append(
    element("h3", t("즐겨찾기")),
    documents.length
      ? grid
      : empty(
          "즐겨찾기한 문서가 없습니다. 문서를 보다가 ★를 누르면 여기에 모입니다.",
        ),
  );
  return favorites;
}
function overview(head, bar) {
  const report = mode === "report",
    items = shown();
  head.append(element("h2", t(glanceTitles[mode])));
  if (report)
    bar.append(
      ...periodControl(),
      segment(
        [
          ["changed", "바뀐 카드만"],
          ["all", "전체 보기"],
        ],
        wide() ? "all" : "changed",
        (key) => {
          localStorage.setItem(showKey, key);
          refreshGlance(true).catch(error);
        },
      ),
      element("small", t("기본 기간은 설정 › 화면에서 바꿉니다"), "muted"),
    );
  else bar.append(element("span", t("지금 기준"), "glance-now"));
  return [
    stats(cards, {
      count: new Set(cards.map((card) => card.work_id)).size,
      fold: () => {
        open.works.clear();
        open.stories.clear();
        open.more.clear();
        draw();
      },
    }),
    items.length
      ? foldList(items, {
          bars: report,
          stories: mode !== "decisions",
          idle,
          sub,
          mark,
          open,
          redraw: draw,
          detail: (work, story, title) => {
            detail = { work, story, title };
            page.scrollTop = 0;
            draw();
          },
        })
      : empty(
          report
            ? "이 기간에 움직인 Task가 없습니다."
            : "보여 줄 카드가 없습니다.",
        ),
    ...(report ? [favorites()] : []),
  ];
}
function zoomed(head, bar) {
  const base = cards.filter(
      (card) =>
        card.work_id === detail.work && (card.story ?? 0) === detail.story,
    ),
    items = base.filter((card) => fits(picked(), card)),
    crumb = element("p", undefined, "glance-crumb"),
    { from, to } = reportDateRange(period());
  crumb.append(
    pressable(
      element("span", "← " + t(glanceTitles[mode]), "glance-back"),
      () => {
        detail = null;
        draw();
      },
    ),
    " · ",
    pressable(element("span", workTitle(detail.work), "glance-back"), () => {
      const work = detail.work;
      showGlance(false);
      openWorkBoard(work);
    }),
  );
  head.append(crumb, element("h2", detail.title));
  bar.append(
    element(
      "span",
      mode === "report" ? day(from) + " ~ " + day(to) : t("지금 기준"),
      "glance-now",
    ),
    segment(
      [
        ["list", "목록"],
        ["board", "보드"],
      ],
      view(),
      (key) => {
        localStorage.setItem(viewKey, key);
        draw();
      },
    ),
    ...(view() === "list"
      ? [
          choice("정렬", sorts, sort(), (next) => {
            localStorage.setItem(sortKey, next);
            draw();
          }),
        ]
      : []),
  );
  return [
    stats(base),
    items.length
      ? view() === "board"
        ? board(items)
        : list(items)
      : empty("보여 줄 카드가 없습니다."),
  ];
}
function draw() {
  if (mode === "daily") return;
  if (mode === "prs") return roll();
  const head = element("header"),
    bar = element("div", undefined, "glance-bar"),
    body = detail ? zoomed(head, bar) : overview(head, bar),
    scroll = page.scrollTop;
  page.replaceChildren(head, bar, ...body);
  page.scrollTop = scroll;
}
export async function refreshGlance(force = false) {
  if (page.hidden) return;
  if (mode === "daily") return refreshDaily(force);
  const [listed, starred] = await Promise.all([
      mode === "decisions"
        ? rpc("task_attention")
        : mode === "backlog"
          ? rpc("task_backlog")
          : mode === "progress"
            ? rpc("task_in_progress")
            : rpc("task_recent", { ...span(), wide: wide() }),
      mode === "report" ? rpc("document_favorites") : { documents: [] },
    ]),
    known = (item) => listing.works?.some((work) => work.id === item.work_id);
  cards = listed.tasks.filter(known);
  documents = starred.documents.filter(known);
  const now = JSON.stringify([
    cards,
    documents,
    period(),
    range,
    mode,
    wide(),
    new Date().toDateString(),
    listing.works?.map((work) => work.title),
    deployList.map((deploy) => [deploy.name, shownState(deploy)[0]]),
  ]);
  if (!force && now === drawn) return;
  drawn = now;
  draw();
}
export function showGlance(on) {
  const next = on === true ? "report" : on || false;
  if (glanceShown() === next) return;
  page.hidden = !next;
  if (next && next !== mode) {
    detail = null;
    open.works.clear();
    open.stories.clear();
    open.more.clear();
  }
  if (next) mode = next;
  page.dataset.mode = mode;
  entry.setAttribute("aria-pressed", String(next === "report"));
  $("open-daily").setAttribute("aria-pressed", String(next === "daily"));
  drawWorkspace();
  if (next) refreshGlance(true).catch(error);
}
entry.textContent = t(glanceTitles.report);
entry.title = t("모든 업무의 최근 Task와 즐겨찾기를 봅니다");
entry.setAttribute("aria-pressed", "false");
entry.onclick = () => showGlance(glanceShown() === "report" ? false : "report");
$("open-daily").textContent = t(glanceTitles.daily);
$("open-daily").title = t(
  "AI가 오늘 할 일·진행 중·예정을 모아 쓴 보고를 봅니다",
);
$("open-daily").setAttribute("aria-pressed", "false");
$("open-daily").onclick = () =>
  showGlance(glanceShown() === "daily" ? false : "daily");
{
  const all = pressable(element("span", t("명단") + " ›", "prs-roll"), () =>
    showGlance("prs"),
  );
  all.title = t("모든 업무의 PR을 날짜별·배포별로 봅니다");
  $("open-prs").querySelector(".prs-label").after(all);
}
for (const [id, shown] of [
  ["in-progress", "progress"],
  ["my-decisions", "decisions"],
  ["backlog", "backlog"],
]) {
  const big = pressable(element("span", "⤢", "glance-big"), () =>
    showGlance(shown),
  );
  big.title = t("크게 보기");
  big.setAttribute("aria-label", t("크게 보기"));
  $(id).querySelector("summary").append(big);
}
onPrStates(() => {
  if (!page.hidden) draw();
});
addEventListener(
  "click",
  (event) => {
    if (
      !page.hidden &&
      event.target.closest(
        "#work-list :is(.item:not(.folder-item), .work-add), #sessions .item, #new, #new-work, #conversation-task-board, #conversation-new",
      )
    )
      showGlance(false);
  },
  true,
);
exposeToScripts({ refreshGlance, showGlance });
