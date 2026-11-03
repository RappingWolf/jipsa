import { element } from "../common.js";
import { t } from "../i18n.js";
import {
  prStateName,
  prStateNames,
  prStateOrder,
} from "../packages/deploys/shared.js";
import { prLinkStateNames } from "../packages/tasks/shared.js";

export { prStateName, prStateNames };

export function pullOf(url) {
  const pull = /^https?:\/\/([^/]+)\/[^/]+\/([^/]+)\/pull\/(\d+)/.exec(url);
  return pull && { host: pull[1], repo: pull[2], number: pull[3] };
}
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
  const chip = element(
    "span",
    t(prStateName(row)) + (withDeploy && row.deploy ? " · " + row.deploy : ""),
    "pr-state",
  );
  chip.dataset.state = row.state;
  chip.title = [
    t(prStateName(row)) + (row.deploy ? " · " + row.deploy : ""),
    ...row.prs,
  ].join("\n");
  return [chip];
}
export function prLineState(card, url) {
  const own = card.pr_states[url] ?? "open";
  return own in prStateNames
    ? prStateOrder[
        Math.max(prStateOrder.indexOf(own), prStateOrder.indexOf(card.state))
      ]
    : own;
}
export function prLineChip(card, state) {
  const chip = element(
    "span",
    state in prStateNames
      ? t(prStateName({ state, review: card.review })) +
          (state === card.state && card.deploy ? " · " + card.deploy : "")
      : prLinkStateNames[state],
    "pr-state",
  );
  chip.dataset.state = state;
  return chip;
}
