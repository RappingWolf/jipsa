import {
  $,
  button,
  element,
  error,
  exposeToScripts,
  listing,
  rpc,
} from "../common.js";
import { t, uiLanguage } from "../i18n.js";
import { openWorkTask } from "./decisions.js";
import { taskLabel } from "./index.js";
import { prStateName, setPrStates } from "./pr-state.js";
import { cardsFold, prLine, storyTag } from "../glance-widgets.js";
const opened = new Set(),
  showKey = "jipsa.prs.show",
  both = { mine: true, review: true };
let items = [];
function cardCount(list) {
  return list.reduce(
    (sum, task) => sum + (task.cards?.length ?? 0) + (task.prs.length ? 1 : 0),
    0,
  );
}
function shown() {
  const show = JSON.parse(localStorage.getItem(showKey) || "null");
  return show?.mine || show?.review ? show : both;
}
function chip(task) {
  const state = element("span", t(prStateName(task)), "pr-state");
  state.dataset.state = task.state;
  return state;
}
function hint(task) {
  return [t(prStateName(task)), ...task.prs].join("\n");
}
function row(task, work) {
  const item = button(
      "",
      () => openWorkTask(task.work_id, task.number),
      "item decision-item",
    ),
    title = element("span", undefined, "decision-title");
  if (task.cards)
    title.append(storyTag(), " #" + task.number + " " + task.title);
  else title.append(taskLabel(task));
  title.append(" · " + work.title);
  item.append(chip(task), title);
  item.title = hint(task);
  if (!task.cards?.length) return [item];
  const key = task.work_id + ":" + task.number,
    open = opened.has(key),
    head = element("div", undefined, "pr-story"),
    tray = element("span", undefined, "glance-tray");
  head.append(
    item,
    cardsFold(task.cards.length, open, () => {
      if (open) opened.delete(key);
      else opened.add(key);
      draw();
    }),
  );
  for (const card of task.cards)
    tray.append(
      prLine(card, () => openWorkTask(task.work_id, card.number).catch(error)),
    );
  return open ? [head, tray] : [head];
}
function draw() {
  const works = new Map((listing.works || []).map((work) => [work.id, work])),
    mine = items.filter((task) => !task.review),
    review = items.filter((task) => task.review),
    show = review.length ? shown() : both,
    rows = (list) => list.flatMap((task) => row(task, works.get(task.work_id))),
    pick = element("div", undefined, "pr-pick"),
    split = show.mine && show.review && mine.length && review.length;
  for (const { key, name, list } of [
    { key: "mine", name: "내 PR", list: mine },
    { key: "review", name: "리뷰", list: review },
  ]) {
    const label = element("label"),
      box = element("input");
    box.type = "checkbox";
    box.checked = show[key];
    box.onchange = () => {
      localStorage.setItem(
        showKey,
        JSON.stringify({ ...show, [key]: box.checked }),
      );
      draw();
    };
    label.append(box, t(name), element("small", String(cardCount(list))));
    pick.append(label);
  }
  $("open-prs-list").replaceChildren(
    ...(review.length ? [pick] : []),
    ...(show.mine
      ? [
          ...(split ? [element("div", t("내 PR"), "pr-group")] : []),
          ...rows(mine),
        ]
      : []),
    ...(show.review
      ? [
          ...(split ? [element("div", t("리뷰"), "pr-group")] : []),
          ...rows(review),
        ]
      : []),
  );
  $("open-prs-count").textContent = String(
    cardCount([...(show.mine ? mine : []), ...(show.review ? review : [])]),
  );
}
export async function refreshOpenPrs() {
  const { tasks, states: all } = await rpc("pr_progress"),
    host = $("open-prs"),
    works = new Map((listing.works || []).map((work) => [work.id, work])),
    known = all.filter((task) => works.has(task.work_id)),
    shown = tasks.filter((task) => works.has(task.work_id)),
    signature = JSON.stringify([
      shown,
      shown.map((task) => works.get(task.work_id).title),
      uiLanguage,
    ]);
  setPrStates(known);
  if (host.dataset.signature === signature) return;
  host.dataset.signature = signature;
  items = shown;
  host.hidden = !items.length;
  draw();
}
exposeToScripts({ refreshOpenPrs }, {});
