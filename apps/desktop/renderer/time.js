import { element, exposeToScripts } from "./common.js";
import { languageText, t, uiLanguage } from "./i18n.js";
const two = (number) => String(number).padStart(2, "0");
export function localDate(at = new Date()) {
  return [at.getFullYear(), two(at.getMonth() + 1), two(at.getDate())].join(
    "-",
  );
}
export function dayName(value) {
  const midnight = (at) => new Date(at).setHours(0, 0, 0, 0),
    before = Math.round(
      (midnight(Date.now()) - midnight(value * 1000)) / 86400000,
    );
  return before === 0 ? t("오늘") : before === 1 ? t("어제") : "";
}
export function documentTime(value) {
  const at = new Date(value * 1000);
  return (
    at.getFullYear() +
    "." +
    two(at.getMonth() + 1) +
    "." +
    two(at.getDate()) +
    " " +
    two(at.getHours()) +
    ":" +
    two(at.getMinutes())
  );
}
export function date(value) {
  return new Date(value * 1000).toLocaleString(
    uiLanguage === "ko" ? "ko-KR" : "en-US",
  );
}
export function clockTime(value) {
  return new Date(value * 1000).toLocaleTimeString(
    uiLanguage === "ko" ? "ko-KR" : "en-US",
    { hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
  );
}
export function shortTime(value) {
  return new Date(value * 1000).toLocaleString(
    uiLanguage === "ko" ? "ko-KR" : "en-US",
    {
      year:
        new Date(value * 1000).getFullYear() === new Date().getFullYear()
          ? undefined
          : "numeric",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    },
  );
}
export function duration(seconds, units = 2) {
  if (seconds < 1) return languageText("1초 미만", "<1s");
  const s = Math.round(seconds),
    parts = [
      [Math.floor(s / 3600), "시간", "h"],
      [Math.floor(s / 60) % 60, "분", "m"],
      [s % 60, "초", "s"],
    ],
    first = parts.findIndex(([n]) => n);
  return parts
    .slice(first, first + units)
    .filter(([n]) => n)
    .map(([n, ko, en]) => languageText(`${n}${ko}`, `${n}${en}`))
    .join(" ");
}
export function elapsed(since) {
  return duration(Date.now() / 1000 - since, 1);
}
export function ago(value) {
  const seconds = Math.max(0, Date.now() / 1000 - value),
    en = uiLanguage === "en";
  if (seconds < 60) return en ? "just now" : "방금";
  if (seconds >= 30 * 86400) return documentTime(value).slice(0, 10);
  const [n, ko, english] =
    seconds < 3600
      ? [Math.floor(seconds / 60), "분 전", " min ago"]
      : seconds < 86400
        ? [Math.floor(seconds / 3600), "시간 전", " h ago"]
        : [Math.floor(seconds / 86400), "일 전", " d ago"];
  return n + (en ? english : ko);
}
export function changedTime(updated) {
  const day = localDate(new Date(updated * 1000)),
    today = localDate(),
    name = dayName(updated);
  return day === today
    ? name + " " + documentTime(updated).slice(-5)
    : name || (day.slice(0, 4) === today.slice(0, 4) ? day.slice(5) : day);
}
export function dueDays(due) {
  const [y, m, d] = due.split("-").map(Number),
    now = new Date();
  return Math.round(
    (new Date(y, m - 1, d).getTime() -
      new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) /
      864e5,
  );
}
export function dueChip(due) {
  const days = dueDays(due),
    chip = element(
      "span",
      days > 0 ? "D-" + days : days === 0 ? t("오늘") : "D+" + -days,
      "task-due",
    );
  if (days <= 2) chip.dataset.due = days < 0 ? "late" : "soon";
  chip.title = t("마감일") + " " + due;
  return chip;
}
exposeToScripts({ ago, shortTime });
