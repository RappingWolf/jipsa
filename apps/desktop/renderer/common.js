import { t } from "./i18n.js";
import { agents } from "./packages/agents/shared.js";
import { firstCalendarDate } from "./packages/contracts/shared.js";
/** @type {(id: string) => any} */
export const $ = (id) => document.getElementById(id);
window.confirm = (message) => window.jipsa.confirm(message);
export const refreshEvery = 2500;
export const mac = /Mac/.test(navigator.platform);
export const documentWindow = new URLSearchParams(location.search).get(
  "document",
);
if (documentWindow) {
  Storage.prototype.setItem = () => {};
  Storage.prototype.removeItem = () => {};
  document.documentElement.dataset.window = "document";
}
export let build,
  selected = null,
  listing = { sessions: [] };
export function setSelected(id) {
  selected = id;
}
export function setListing(next) {
  listing = next;
}
export async function connect() {
  const boot = await window.jipsa.bootstrap();
  if (boot.build !== window.jipsaBuildId)
    throw Error(t("앱과 화면 버전이 다릅니다. 다시 실행하세요."));
  build = window.jipsaBuildId;
  return boot;
}
export function exposeToScripts(values, live = {}, replaceable = {}) {
  Object.assign(window, values);
  for (const [name, read] of Object.entries(live))
    Object.defineProperty(window, name, {
      get: read,
      set: replaceable[name],
      configurable: true,
    });
}
export function rememberOpen(details, opened, key) {
  details.open = opened.has(key);
  details.ontoggle = () => {
    if (details.open) opened.add(key);
    else opened.delete(key);
  };
}
export const dragStarted = (dx, dy) => Math.hypot(dx, dy) >= 4;
export function element(tag, text, cls) {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
export function dateBox(saved) {
  const box = element("input");
  box.type = "date";
  box.min = firstCalendarDate;
  box.max = "9999-12-31";
  box.defaultValue = saved || "";
  let last = "",
    before = "";
  box.addEventListener("keydown", (event) => {
    last = event.key;
    before = box.value;
  });
  box.addEventListener("pointerdown", () => (last = ""));
  box.addEventListener("blur", () => {
    const digit = before && /^[1-3]$/.test(last) ? Number(last) : 0,
      [, month, day] = box.value.split("-").map(Number),
      [, monthBefore, dayBefore] = before.split("-").map(Number);
    if (
      !box.validity.valid ||
      (digit === 1 && month === 1 && monthBefore !== 1) ||
      (digit && day === digit && dayBefore !== digit)
    )
      box.value = box.defaultValue;
    last = "";
  });
  return box;
}
export function typed(box) {
  return box.value !== box.defaultValue || box.validity.badInput;
}
export function escapeTakesBackTyping(dialog) {
  dialog.addEventListener("keydown", (event) => {
    const box = event.target;
    if (
      event.key !== "Escape" ||
      event.defaultPrevented ||
      !box.matches("input, textarea") ||
      !typed(box)
    )
      return;
    event.preventDefault();
    box.value = box.defaultValue;
  });
}
export function marked(host, text, needle) {
  const lower = text.toLowerCase();
  let from = 0;
  for (
    let at =
      needle && lower.length === text.length ? lower.indexOf(needle) : -1;
    at >= 0;
    at = lower.indexOf(needle, from)
  ) {
    host.append(
      text.slice(from, at),
      element("mark", text.slice(at, at + needle.length)),
    );
    from = at + needle.length;
  }
  host.append(text.slice(from));
  return host;
}
export function button(text, run, cls) {
  const b = element("button", text, cls);
  b.type = "button";
  b.onclick = async () => {
    try {
      await run();
    } catch (e) {
      error(e);
    }
  };
  return b;
}
export function error(e) {
  const dialog = Array.from(document.querySelectorAll("dialog[open]")).at(-1);
  if (dialog) {
    let message = dialog.querySelector(".dialog-error");
    if (!message) {
      message = element("p", "", "dialog-error");
      message.setAttribute("role", "alert");
      message.onclick = () => {
        if (!String(getSelection())) message.remove();
      };
      dialog.prepend(message);
      dialog.addEventListener("close", () => message.remove(), { once: true });
    }
    message.textContent = t(e.message || String(e));
    message.scrollIntoView({ block: "nearest" });
    return;
  }
  $("alert").textContent = t(e.message || String(e));
  $("alert").classList.remove("notice");
  $("alert").hidden = false;
}
export function notice(message, action) {
  $("alert").textContent = message;
  if (action) $("alert").append(button(action.label, action.run));
  $("alert").classList.add("notice");
  $("alert").hidden = false;
}
document.addEventListener(
  "invalid",
  (event) => {
    if (event.target.validity.valueMissing)
      event.target.setCustomValidity(t("이 칸을 채우세요."));
    else if (event.target.validity.typeMismatch)
      event.target.setCustomValidity(t("올바른 참고 링크를 입력하세요"));
  },
  true,
);
document.addEventListener(
  "input",
  (event) => event.target.setCustomValidity?.(""),
  true,
);
document.addEventListener(
  "click",
  (event) => {
    for (const control of event.target.closest?.("button")?.form?.elements ||
      []) {
      control.setCustomValidity?.("");
      if (control.required && !control.value.trim()) control.value = "";
    }
  },
  true,
);
$("alert").onclick = () => {
  if (!String(getSelection())) $("alert").hidden = true;
};
export let rpc = async (action, data = {}) => {
  const response = await window.jipsa.request(build, action, {
    session: selected,
    ...data,
  });
  if (!response.ok)
    throw Object.assign(Error(t(response.error.message)), {
      code: response.error.code,
    });
  return response.value;
};
export function workTitle(id) {
  return listing.works?.find((w) => w.id === id)?.title ?? t("업무 없는 대화");
}
export function conversationPlace(session, work = session.work_id) {
  return workTitle(work) + " › " + sessionTitle(session);
}
export function agentName(agent) {
  return !agents[agent].cli
    ? t("터미널")
    : agent[0].toUpperCase() + agent.slice(1);
}
export function sessionTitle(s) {
  return (
    s.title ||
    (!agents[s.agent].cli
      ? t("터미널") + " · "
      : s.agent.toUpperCase() + t(" 대화 · ")) + s.id.slice(-6)
  );
}
exposeToScripts(
  { $, error, sessionTitle },
  {
    build: () => build,
    listing: () => listing,
    rpc: () => rpc,
    selected: () => selected,
  },
  { rpc: (value) => (rpc = value) },
);
