import { button, element, error } from "./common.js";
import { workTitle } from "./conversations/names.js";
import { t, uiLanguage } from "./i18n.js";
import { pressable } from "./glance-widgets.js";
import { openWorkTask } from "./tasks/decisions.js";

const firstCards = 5,
  barParts = [
    ["done", ["done"]],
    ["review", ["review"]],
    ["doing", ["doing"]],
    ["left", ["todo", "backlog"]],
  ];
export const counted = (cards) =>
  cards.filter((card) => card.status !== "cancelled");
export function groupBy(items, keyOf) {
  const groups = new Map();
  for (const item of items)
    groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]);
  return [...groups].sort(
    ([, a], [, b]) => counted(b).length - counted(a).length,
  );
}
export function shortDay(seconds) {
  return new Date(seconds * 1000).toLocaleDateString(
    uiLanguage === "en" ? "en-US" : "ko-KR",
    { month: "numeric", day: "numeric" },
  );
}
function toggle(set, key, redraw) {
  if (set.has(key)) set.delete(key);
  else set.add(key);
  redraw();
}
function bar(cards) {
  const live = counted(cards),
    line = element("span", undefined, "fold-bar");
  for (const [name, statuses] of barParts) {
    const count = live.filter((card) => statuses.includes(card.status)).length;
    if (!count) continue;
    const part = element("i");
    part.dataset.status = name;
    part.style.width = (100 * count) / live.length + "%";
    line.append(part);
  }
  return line;
}
function count(cards, view) {
  const box = element("span", undefined, "fold-num"),
    live = counted(cards),
    idle = cards.filter(view.idle).length;
  if (view.bars)
    box.append(
      element(
        "b",
        String(live.filter((card) => card.status === "done").length),
      ),
      " / " + live.length,
    );
  else box.append(element("b", String(cards.length)));
  if (idle) box.append(element("small", t("미진행") + " " + idle));
  return box;
}
function row(kind, open, run, parts) {
  const line = pressable(element("div", undefined, "fold-row " + kind), run);
  line.setAttribute("aria-expanded", String(open));
  line.append(element("span", open ? "▼" : "▶", "fold-tri"), ...parts);
  return line;
}
function cardLines(key, cards, view) {
  const sorted = [...cards].sort((a, b) => b.updated - a.updated),
    all = view.open.more.has(key),
    box = element("div", undefined, "fold-cards");
  for (const card of all ? sorted : sorted.slice(0, firstCards)) {
    const { symbol, name, status } = view.mark(card),
      line = pressable(element("div", undefined, "fold-card"), () =>
        openWorkTask(card.work_id, card.number).catch(error),
      ),
      mark = element("span", symbol, "fold-mark"),
      title = element("span", card.title, "fold-title");
    mark.dataset.status = status;
    mark.title = name;
    if (view.idle(card))
      title.append(element("span", t("미진행"), "fold-idle"));
    line.classList.toggle("cancelled", card.status === "cancelled");
    line.append(
      mark,
      element("small", "#" + card.number),
      title,
      element("time", shortDay(card.updated)),
    );
    box.append(line);
  }
  if (sorted.length > firstCards)
    box.append(
      pressable(
        element(
          "span",
          all ? t("접기") : t(sorted.length - firstCards + "개 더 보기"),
          "fold-more",
        ),
        () => toggle(view.open.more, key, view.redraw),
      ),
    );
  return box;
}
function storyLines(work, cards, view) {
  return groupBy(cards, (card) => card.story ?? 0)
    .sort(([a], [b]) => Number(a === 0) - Number(b === 0))
    .flatMap(([story, items]) => {
      const key = work + ":" + story,
        open = view.open.stories.has(key),
        name = element(
          "span",
          story ? items[0].story_title : t("스토리 없음"),
          "fold-name",
        ),
        more = pressable(
          element("span", t("자세히") + " →", "fold-detail"),
          () => view.detail(work, story, name.textContent),
        );
      return [
        row("story", open, () => toggle(view.open.stories, key, view.redraw), [
          name,
          more,
          ...(view.bars ? [bar(items)] : []),
          count(items, view),
        ]),
        ...(open ? [cardLines(key, items, view)] : []),
      ];
    });
}
export function foldList(cards, view) {
  const list = element("div", undefined, "fold-list");
  for (const [work, items] of groupBy(cards, (card) => card.work_id)) {
    const open = view.open.works.has(work),
      name = element("span", workTitle(work), "fold-name");
    name.append(element("small", view.sub(items), "fold-sub"));
    list.append(
      row("work", open, () => toggle(view.open.works, work, view.redraw), [
        name,
        ...(view.bars ? [bar(items)] : []),
        count(items, view),
      ]),
    );
    if (open)
      list.append(
        ...(view.stories
          ? storyLines(work, items, view)
          : [cardLines(work, items, view)]),
      );
  }
  return list;
}
function stat(number, label, on, run) {
  const box = button("", run, "fold-stat");
  box.setAttribute("aria-pressed", String(on));
  box.append(element("b", String(number)), element("span", label));
  return box;
}
export function foldStats(picks, picked, choose, works) {
  const box = element("div", undefined, "fold-stats");
  if (works) box.append(stat(works.count, t("업무"), false, works.fold));
  for (const [key, label, number] of picks)
    box.append(
      stat(number, label, picked === key, () =>
        choose(picked === key ? "all" : key),
      ),
    );
  return box;
}
export function segment(choices, value, choose) {
  const box = element("span", undefined, "glance-view");
  box.setAttribute("role", "group");
  for (const [key, name] of choices) {
    const pick = button(t(name), () => choose(key));
    pick.dataset.view = key;
    pick.setAttribute("aria-pressed", String(value === key));
    box.append(pick);
  }
  return box;
}
