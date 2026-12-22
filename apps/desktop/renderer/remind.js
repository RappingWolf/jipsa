import { element, error, rpc } from "./common.js";
import { t } from "./i18n.js";
import { memoReminders } from "./memos/index.js";
import { savedChoice } from "./settings/choices.js";
import { dueTasks } from "./tasks/due.js";
export const remindChoices = [
  ["0", "당일만"],
  ...[1, 2, 3, 4, 5, 6, 7, 14, 30].map((days) => [
    String(days),
    days + "일 전",
  ]),
  ["-1", "알리지 않음"],
];
export const remindFallback = "1";
let own = {},
  asked = "";
const usual = () =>
  savedChoice("jipsa.notices.before", remindChoices, remindFallback);
export function remindSelect(target) {
  const select = element("select"),
    name = remindChoices.find(([days]) => days === usual())[1];
  select.dataset.remind = target;
  select.add(new Option(t("기본값 ({when})").replace("{when}", t(name)), ""));
  for (const [days, title] of remindChoices)
    select.add(new Option(t(title), days));
  select.value = String(own[target] ?? "");
  select.onchange = () => {
    const before = select.value === "" ? null : Number(select.value);
    own[target] = before;
    rpc("reminder_set", { target, before }).catch(error);
  };
  return select;
}
export async function checkReminders() {
  const now = new Date(),
    state = JSON.stringify([
      usual(),
      now.toDateString(),
      now.getHours() >= 9,
      own,
      memoReminders().map((note) => [note.id, note.remind_on]),
      dueTasks.map((task) => [task.work_id, task.number, task.due]),
    ]);
  if (state === asked) return [];
  const result = await rpc("reminder_check", { before: Number(usual()) });
  own = result.before;
  asked = state;
  return result.notices;
}
