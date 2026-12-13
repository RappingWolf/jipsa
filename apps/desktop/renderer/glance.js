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
import { localDate } from "./time.js";
import "./memos/reminders.js";
import { noteColorOf } from "./packages/contracts/shared.js";
import { taskChangesCode, taskReviewsPr } from "./packages/tasks/shared.js";
import { savedChoice, viewChoice, viewSettings } from "./settings/choices.js";
import { taskColumnStatus, taskColumnStatuses } from "./tasks/views.js";
import { openWorkTask } from "./tasks/decisions.js";
import {
  openWorkBoard,
  taskMarks,
  taskShownStatus,
  taskStatusParts,
  taskStatusText,
} from "./tasks/index.js";
import {
  onPrStates,
  prChip,
  prLineChip,
  prLineState,
  prStateNames,
  prStateOf,
  prStates,
  pullOf,
} from "./tasks/pr-state.js";
import { cardsFold, pressable, storyTag } from "./glance-widgets.js";
import { draw as drawWorkspace } from "./workspace.js";

/** @import {RecentTask} from "../../../packages/tasks" */
const page = $("glance"),
  entry = $("open-glance"),
  viewKey = "jipsa.glance.view",
  kindKey = "jipsa.glance.kind",
  sortKey = "jipsa.glance.sort",
  prGroupKey = "jipsa.glance.prGroup",
  /** @type {{key:string,label:string,matches:(task:RecentTask)=>boolean}[]} */
  filters = [
    { key: "all", label: "전체", matches: () => true },
    { key: "story", label: "스토리", matches: (task) => task.kind === "story" },
    { key: "task", label: "카드", matches: (task) => task.kind !== "story" },
    {
      key: "loose",
      label: "스토리 없는 카드",
      matches: (task) => task.kind !== "story" && task.story === null,
    },
    { key: "memo", label: "메모 붙은 카드", matches: (task) => task.memo },
    {
      key: "pr",
      label: "PR 있는 카드",
      matches: (task) => !!prStateOf(task.work_id, task.number)?.prs.length,
    },
    { key: "code", label: "개발 카드", matches: taskChangesCode },
    { key: "review", label: "리뷰 카드", matches: taskReviewsPr },
  ],
  sorts = [
    ["new", "최근에 고친 순"],
    ["old", "오래 전에 고친 순"],
    ["created", "만든 순"],
  ],
  periodKey = "jipsa.view.glancePeriod",
  reportPeriods = viewSettings[periodKey],
  opened = new Set();
/** @type {number|"custom"|null} */
let days = null;
let range = null,
  only = "all",
  state = "all",
  mode = "report",
  /** @type {RecentTask[]} */
  tasks = [],
  documents = [],
  drawn = "";
const view = () =>
    localStorage.getItem(viewKey) === "list" ? "list" : "board",
  kind = () => {
    const saved = localStorage.getItem(kindKey);
    return filters.find(({ key }) => key === saved) ?? filters[0];
  },
  sort = () => savedChoice(sortKey, sorts),
  /** @type {(task: RecentTask) => string} */
  keyOf = (task) => task.work_id + ":" + task.number,
  listed = () =>
    tasks
      .filter(kind().matches)
      .sort((a, b) =>
        sort() === "old"
          ? a.updated - b.updated
          : sort() === "created"
            ? b.created - a.created
            : b.updated - a.updated,
      ),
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
};
export function glanceShown() {
  return page.hidden ? false : mode;
}
function openTask(task) {
  return () => openWorkTask(task.work_id, task.number).catch(error);
}
function workLink(task) {
  const link = pressable(
    element("span", workTitle(task.work_id) + " ↗", "glance-work"),
    () => {
      showGlance(false);
      openWorkBoard(task.work_id);
    },
  );
  link.setAttribute("role", "link");
  link.title = t("업무 보드 열기");
  return link;
}
function belongs(task) {
  if (task.kind === "story") return [];
  const text = task.story
      ? t("스토리") + " #" + task.story + " · " + (task.story_title ?? "")
      : t("스토리 없음"),
    line = element("span", text, "glance-story");
  line.title = text;
  return [line];
}
function cardsButton(task) {
  if (kind().key !== "story" || !task.cards?.length) return [];
  const open = opened.has(keyOf(task));
  return [
    cardsFold(task.cards.length, open, () => {
      if (open) opened.delete(keyOf(task));
      else opened.add(keyOf(task));
      draw();
    }),
  ];
}
function tray(task, wide) {
  const box = element("span", undefined, "glance-tray");
  for (const card of task.cards) {
    const line = pressable(element("span", undefined, "glance-tray-line"), () =>
        openWorkTask(task.work_id, card.number).catch(error),
      ),
      status = taskShownStatus(card),
      { symbol, name } = taskStatusParts(status),
      mark = element("i", symbol);
    mark.dataset.status = status;
    mark.title = name;
    line.append(
      mark,
      element("small", "#" + card.number),
      element("span", card.title),
      ...(wide
        ? [
            element("span", undefined, "glance-tray-pr"),
            element("time", day(new Date(card.updated * 1000))),
          ]
        : []),
    );
    if (wide)
      line
        .querySelector(".glance-tray-pr")
        .append(...prChip(task.work_id, card.number));
    box.append(line);
  }
  return box;
}
function top(task) {
  const line = element("span", undefined, "task-card-top");
  line.append(element("span", "#" + task.number));
  if (task.kind === "story") line.append(storyTag());
  line.append(...taskMarks(task));
  line.append(
    ...prChip(task.work_id, task.number),
    element("span", day(new Date(task.updated * 1000)), "glance-day"),
  );
  return line;
}
function board() {
  const columns = element("div", undefined, "glance-columns");
  columns.style.setProperty("--task-status-count", taskColumnStatuses.length);
  for (const status of taskColumnStatuses) {
    const items = listed().filter((task) => taskColumnStatus(task) === status),
      column = element("section", undefined, "task-column"),
      head = element("h3", undefined, "task-column-head");
    column.dataset.status = status;
    head.append(
      element("span", taskStatusText(status)),
      element("span", String(items.length), "task-column-count"),
    );
    column.append(
      head,
      ...items.map((task) => {
        const card = button("", openTask(task), "task-card");
        card.dataset.status = taskShownStatus(task);
        const where = element("span", undefined, "glance-sub");
        where.append(workLink(task), ...belongs(task));
        card.append(
          top(task),
          element("span", task.title, "task-title"),
          where,
          ...cardsButton(task),
          ...(opened.has(keyOf(task)) && cardsButton(task).length
            ? [tray(task, false)]
            : []),
        );
        return card;
      }),
    );
    columns.append(column);
  }
  return [columns];
}
function list() {
  const tabs = element("div", undefined, "glance-tabs"),
    rows = element("div", undefined, "glance-list"),
    shown = listed().filter((task) => only === "all" || task.status === only);
  tabs.setAttribute("role", "tablist");
  for (const key of ["all", ...taskColumnStatuses]) {
    const tab = button(
      (key === "all" ? t("전체") : taskStatusText(key)) + " ",
      () => {
        only = key;
        draw();
      },
    );
    tab.append(
      element(
        "small",
        String(
          key === "all"
            ? listed().length
            : listed().filter((task) => task.status === key).length,
        ),
      ),
    );
    tab.dataset.status = key;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", String(only === key));
    tabs.append(tab);
  }
  const rowOf = (task, grouped) => {
    const row = button("", openTask(task), "glance-row"),
      shownStatus = taskShownStatus(task),
      status = element("span", taskStatusText(shownStatus), "glance-status"),
      main = element("span", undefined, "glance-main"),
      title = element("span", undefined, "glance-title"),
      where = element("span", undefined, "glance-sub"),
      fold = cardsButton(task),
      open = fold.length && opened.has(keyOf(task));
    status.dataset.status = shownStatus;
    title.append(element("small", "#" + task.number));
    if (task.kind === "story") title.append(storyTag());
    title.append(" " + task.title);
    title.append(...taskMarks(task));
    title.append(...prChip(task.work_id, task.number, true));
    main.append(title);
    if (task.why) {
      const why = element("span", undefined, "glance-why");
      why.append(element("small", t("왜")), " " + task.why);
      main.append(why);
    }
    main.append(...fold);
    where.append(
      workLink(task),
      ...(grouped ? [] : belongs(task)),
      element("span", t("고친 날") + " " + day(new Date(task.updated * 1000))),
    );
    row.append(status, main, where);
    row.classList.toggle("opened", !!open);
    if (!open) return [row];
    const under = element("div", undefined, "glance-tray-row");
    under.append(tray(task, true));
    return [row, under];
  };
  const storyOf = (task) =>
      kind().key !== "all"
        ? null
        : task.kind === "story"
          ? keyOf(task)
          : task.story && task.work_id + ":" + task.story,
    groups = new Map(),
    drawn = new Set();
  for (const task of shown.filter(storyOf))
    groups.set(storyOf(task), [...(groups.get(storyOf(task)) ?? []), task]);
  for (const task of shown) {
    const key = storyOf(task),
      group = groups.get(key),
      story = group?.find((member) => member.kind === "story");
    if (!story || group.length < 2) rows.append(...rowOf(task));
    else if (!drawn.has(key)) {
      const box = element("div", undefined, "glance-group");
      drawn.add(key);
      box.dataset.color = noteColorOf(key);
      box.append(
        ...rowOf(story),
        ...group
          .filter((member) => member !== story)
          .flatMap((member) => rowOf(member, true)),
      );
      rows.append(box);
    }
  }
  return [tabs, shown.length ? rows : empty("이 상태의 Task가 없습니다.")];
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
            [...new Set(loose.map((row) => row.state))]
              .map((key) => ({
                key,
                count: loose.filter((row) => row.state === key).length,
              }))
              .filter(({ count }) => count)
              .map(({ key, count }) => t(prStateNames[key]) + " " + count)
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
function draw() {
  if (mode === "daily") return;
  if (mode === "prs") return roll();
  const head = element("header"),
    bar = element("div", undefined, "glance-bar"),
    recent = element("section", undefined, "glance-recent"),
    recentHead = element("div", undefined, "glance-head"),
    views = element("span", undefined, "glance-view"),
    filter = element("span", undefined, "glance-view glance-kind"),
    favorites = element("section", undefined, "glance-favorites"),
    grid = element("div", undefined, "glance-documents");
  head.append(
    element("h2", t(glanceTitles.report)),
    element("p", t("모든 업무에서 최근에 움직인 Task와 즐겨찾기"), "muted"),
  );
  bar.append(
    ...periodControl(),
    choice("정렬", sorts, sort(), (next) => {
      localStorage.setItem(sortKey, next);
      draw();
    }),
    element("small", t("기본 기간은 설정 › 화면에서 바꿉니다"), "muted"),
  );
  views.setAttribute("role", "group");
  for (const [key, name] of [
    ["board", "보드"],
    ["list", "목록"],
  ]) {
    const choice = button(t(name), () => {
      localStorage.setItem(viewKey, key);
      draw();
    });
    choice.dataset.view = key;
    choice.setAttribute("aria-pressed", String(view() === key));
    views.append(choice);
  }
  filter.setAttribute("role", "group");
  for (const { key, label: name } of filters) {
    const choice = button(t(name), () => {
      localStorage.setItem(kindKey, key);
      draw();
    });
    choice.dataset.kind = key;
    choice.setAttribute("aria-pressed", String(kind().key === key));
    filter.append(choice);
  }
  recentHead.append(element("h3", t("최근 Task")), filter, views);
  recent.append(
    recentHead,
    ...(!listed().length
      ? [empty("이 기간에 움직인 Task가 없습니다.")]
      : view() === "list"
        ? list()
        : board()),
  );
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
  const scroll = page.scrollTop;
  page.replaceChildren(head, bar, recent, favorites);
  page.scrollTop = scroll;
}
export async function refreshGlance(force = false) {
  if (page.hidden) return;
  if (mode === "daily") return refreshDaily(force);
  const [recent, starred] = await Promise.all([
      rpc("task_recent", span()),
      rpc("document_favorites"),
    ]),
    known = (item) => listing.works?.some((work) => work.id === item.work_id);
  tasks = recent.tasks.filter(known);
  documents = starred.documents.filter(known);
  const now = JSON.stringify([
    tasks,
    documents,
    period(),
    range,
    mode,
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
