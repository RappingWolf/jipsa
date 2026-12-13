import { element } from "../common.js";
import { t } from "../i18n.js";
import {
  prLineState,
  prStateName,
  taskReviewsPr,
} from "../packages/tasks/shared.js";
export { prLineState, prStateNames, pullOf } from "../packages/tasks/shared.js";
const states = new Map(),
  watchers = [];
let drawn = "";
export function setPrStates(list) {
  const now = JSON.stringify(list);
  if (now === drawn) return;
  drawn = now;
  states.clear();
  for (const row of list) states.set(row.work_id + ":" + row.number, row);
  for (const run of watchers) run();
}
export function onPrStates(run) {
  watchers.push(run);
}
export function prStates() {
  return [...states.values()];
}
export function prStateOf(work, number) {
  return states.get(work + ":" + number) ?? null;
}
export function prChip(work, number, withDeploy = false) {
  const row = prStateOf(work, number);
  if (!row) return [];
  return [prLineChip(row, row.state, withDeploy)];
}
export function prLineChip(card, state = card.state, withDeploy = true) {
  const name = t(prStateName({ state, review: card.review })),
    deploy = state === card.state && card.deploy ? " · " + card.deploy : "",
    chip = element("span", name + (withDeploy ? deploy : ""), "pr-state");
  chip.dataset.state = state;
  chip.title = [name + deploy, ...card.prs].join("\n");
  return chip;
}
export function cardPrLine(work, task, url) {
  const card = {
    ...prStateOf(work, task.number),
    review: taskReviewsPr(task.record),
    prs: task.record.prs,
    pr_states: task.record.pr_states,
  };
  return prLineChip(card, prLineState(card, url));
}
