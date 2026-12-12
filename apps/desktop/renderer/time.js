import { exposeToScripts } from "./common.js";
import { t, uiLanguage } from "./i18n.js";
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
export function elapsed(since) {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - since));
  const [n, unit] =
    s < 60
      ? [s, "초"]
      : s < 3600
        ? [Math.floor(s / 60), "분"]
        : [Math.floor(s / 3600), "시간"];
  return uiLanguage === "ko"
    ? n + unit
    : n + { 초: "s", 분: "m", 시간: "h" }[unit];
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
exposeToScripts({ ago, shortTime });
