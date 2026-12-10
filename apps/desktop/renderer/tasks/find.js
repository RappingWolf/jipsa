import { $, element, error, mac, rpc } from "../common.js";
import { glanceShown, showGlance } from "../glance.js";
import { t } from "../i18n.js";
import { date, documentTime, localDate } from "../time.js";
import { closeTaskCard } from "./card.js";
import { openWorkTask } from "./decisions.js";
import { openWorkBoard, taskBoardWork, taskStatusText } from "./index.js";

const dialog = $("card-find"),
  input = element("input"),
  count = element("small"),
  list = element("div", undefined, "card-find-list"),
  bar = element("div", undefined, "card-find-bar"),
  foot = element("div", undefined, "card-find-foot"),
  limit = 30,
  foundIn = {
    why: '"왜"에서 찾음',
    criteria: "완료 조건에서 찾음",
    record: "기록에서 찾음",
  },
  keys = mac ? ["⌘F", "⌘Enter"] : ["Ctrl+F", "Ctrl+Enter"];
let shown = [],
  found = "",
  on = 0,
  asked = 0,
  listed = Promise.resolve(),
  timer;
input.type = "text";
input.autocomplete = "off";
input.placeholder = t("카드 찾기 · 번호나 말");
input.setAttribute("aria-label", input.placeholder);
bar.append(input, count);
foot.append(
  element("span", "↑ ↓ " + t("고르기")),
  element("span", "Enter " + t("카드 열기")),
  element("span", keys[1] + " " + t("그 업무 보드로")),
  element("span", "Esc " + t("닫기")),
);
dialog.append(bar, list, foot);
$("task-find").append(
  element("span", input.placeholder),
  element("kbd", keys[0]),
);
function choose(task, board) {
  dialog.close();
  if (board) {
    showGlance(false);
    openWorkBoard(task.work_id);
  } else openWorkTask(task.work_id, task.number).catch(error);
}
function mark() {
  for (const [i, row] of [...list.querySelectorAll(".card-find-row")].entries())
    row.setAttribute("aria-selected", String(i === on));
  list.querySelector('[aria-selected="true"]')?.scrollIntoView({
    block: "nearest",
  });
}
function titled(task, words) {
  const title = element("span", undefined, "card-find-title"),
    parts = task.title.split(
      new RegExp(
        "(" +
          words
            .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
            .join("|") +
          ")",
        "gi",
      ),
    );
  title.append(
    element(
      "small",
      (task.kind === "story" ? t("스토리") + " " : "") + "#" + task.number,
    ),
  );
  for (const [i, part] of parts.entries())
    title.append(i % 2 ? element("mark", part) : part);
  return title;
}
function where(task, here) {
  return [
    ...(here ? [] : [task.work]),
    task.kind === "story"
      ? t("스토리")
      : task.story == null
        ? t("스토리 없음")
        : t("스토리") +
          " #" +
          task.story +
          (task.story_title ? " · " + task.story_title : ""),
    ...(foundIn[task.found] ? [t(foundIn[task.found])] : []),
  ].join(" · ");
}
export function changed(updated) {
  const day = localDate(new Date(updated * 1000)),
    today = localDate(),
    yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  return day === today
    ? t("오늘") + " " + documentTime(updated).slice(-5)
    : day === localDate(yesterday)
      ? t("어제")
      : day.slice(0, 4) === today.slice(0, 4)
        ? day.slice(5)
        : day;
}
function draw(tasks, query, at = 0) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean),
    current = glanceShown() ? null : taskBoardWork,
    wanted = (task) => task.found === "number",
    sorted = [...tasks].sort(
      (a, b) => Number(wanted(b)) - Number(wanted(a)) || b.updated - a.updated,
    ),
    here = sorted.filter((task) => task.work_id === current),
    there = sorted.filter((task) => task.work_id !== current);
  shown = [...here, ...there].slice(0, limit);
  found = JSON.stringify(tasks);
  on = Math.min(at, Math.max(shown.length - 1, 0));
  count.textContent = query ? tasks.length + t("장") : "";
  list.replaceChildren();
  for (const [i, task] of shown.entries()) {
    if (here.length && (i === 0 || i === here.length))
      list.append(
        element(
          "div",
          i ? t("다른 업무") : t("이 업무") + " · " + task.work,
          "card-find-group",
        ),
      );
    const row = element("button", undefined, "card-find-row"),
      status = element("span", taskStatusText(task.status), "card-find-status"),
      when = element("span", changed(task.updated), "card-find-when");
    when.title = date(task.updated);
    row.type = "button";
    status.dataset.status = task.status;
    row.append(
      status,
      titled(task, words),
      element("kbd", t("Enter로 열기")),
      element("span", where(task, i < here.length), "card-find-where"),
      when,
    );
    row.onclick = (event) => choose(task, mac ? event.metaKey : event.ctrlKey);
    list.append(row);
  }
  if (query && !tasks.length)
    list.append(element("p", t("찾은 카드가 없습니다"), "card-find-none"));
  if (tasks.length > limit)
    list.append(
      element("p", t("더 있습니다. 말을 더 적어 보세요"), "card-find-none"),
    );
  mark();
}
export async function refreshCardFind() {
  const query = input.value.trim(),
    turn = asked;
  if (!dialog.open || !query) return;
  const { tasks } = await rpc("task_find", { query });
  if (turn === asked && dialog.open && JSON.stringify(tasks) !== found)
    draw(tasks, query, on);
}
function show() {
  input.value = "";
  asked++;
  draw([], "");
  dialog.showModal();
  input.focus();
}
input.oninput = () => {
  clearTimeout(timer);
  const query = input.value.trim(),
    turn = ++asked;
  if (!query) return draw([], "");
  listed = new Promise((done) => {
    timer = setTimeout(
      () =>
        rpc("task_find", { query })
          .then(({ tasks }) => {
            if (turn === asked) draw(tasks, query);
          })
          .catch(error)
          .finally(done),
      150,
    );
  });
};
input.onkeydown = (event) => {
  if (event.isComposing) return;
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    on = Math.max(
      0,
      Math.min(shown.length - 1, on + (event.key === "ArrowDown" ? 1 : -1)),
    );
    mark();
  }
  if (event.key !== "Enter") return;
  event.preventDefault();
  const turn = asked,
    board = mac ? event.metaKey : event.ctrlKey;
  listed.then(() => {
    if (turn === asked && dialog.open && shown[on]) choose(shown[on], board);
  });
};
dialog.onclick = (event) => {
  if (event.target === dialog) dialog.close();
};
$("task-find").onclick = show;
addEventListener(
  "keydown",
  (event) => {
    if (
      event.code !== "KeyF" ||
      !(mac ? event.metaKey : event.ctrlKey && !event.altKey) ||
      document.querySelector(
        event.shiftKey ? "dialog:modal:not(#task-dialog)" : "dialog:modal",
      ) ||
      (!event.shiftKey &&
        (event.target.closest?.(".xterm, .terminal-find, .conversation-find") ||
          $("document-content").firstElementChild?.checkVisibility() ||
          !(glanceShown() || $("task-board").checkVisibility())))
    )
      return;
    event.preventDefault();
    event.stopImmediatePropagation();
    closeTaskCard().then(() => {
      if (!$("task-dialog").open) show();
    }, error);
  },
  true,
);
