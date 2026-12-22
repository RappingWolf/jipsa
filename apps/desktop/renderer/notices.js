import {
  $,
  button,
  element,
  error,
  exposeToScripts,
  listing,
  rpc,
  selected,
} from "./common.js";
import {
  agentName,
  conversationPlace,
  workTitle,
} from "./conversations/names.js";
import { languageText, t } from "./i18n.js";
import {
  noteColorOf,
  noticeKeepDays,
  noticeKeepNames,
  noticeMaxCounts,
} from "./packages/contracts/shared.js";
import { selectSession } from "./terminal/index.js";
import { ago, duration } from "./time.js";
import { savedChoice } from "./settings/choices.js";
import { documentWindow } from "./document-window.js";
import { openMemos } from "./memos/index.js";
import { openWorkTask } from "./tasks/decisions.js";
import { checkReminders, remindChoices, remindFallback } from "./remind.js";

const choices = {
    auto: [
      ["3", "3분 이상 걸린 일"],
      ["5", "5분 이상 걸린 일"],
      ["10", "10분 이상 걸린 일"],
      ["30", "30분 이상 걸린 일"],
      ["0", "끔"],
    ],
    ai: [
      ["on", "허용"],
      ["off", "허용 안 함"],
    ],
    before: remindChoices,
    slip: [
      ["3", "3초"],
      ["5", "5초"],
      ["10", "10초"],
      ["30", "30초"],
      ["0", "끔"],
    ],
    place: [
      ["top", "위"],
      ["bottom", "아래"],
    ],
    keep: noticeKeepDays.map((days) => [String(days), noticeKeepNames[days]]),
    max: noticeMaxCounts.map((count) => [String(count), count + "개"]),
  },
  names = {
    auto: "자동으로 남기기",
    ai: "AI가 알림 남기기",
    before: "리마인더·마감 알림",
    slip: "새 알림 잠깐 띄우기",
    place: "쪽지 자리",
    keep: "보관",
    max: "최대 개수",
  },
  fallback = {
    auto: "5",
    ai: "on",
    before: remindFallback,
    slip: "5",
    place: "top",
    keep: "7",
    max: "100",
  },
  chosen = (name) =>
    savedChoice("jipsa.notices." + name, choices[name], fallback[name]),
  open = $("notices-open"),
  box = $("notices"),
  slips = $("notice-slips"),
  strip = $("conversation-strip");
let notices = [],
  known = null,
  only = "all",
  older = false,
  paused = false;
const shown = () =>
    notices.filter((n) => n.source !== "ai" || chosen("ai") === "on"),
  session = (n) => listing.sessions.find((s) => s.id === n.session_id),
  reminder = (n) => n.source === "reminder",
  where = (n) =>
    reminder(n)
      ? [
          t(n.target.startsWith("memo:") ? "메모 리마인더" : "카드 마감"),
          n.work_id && workTitle(n.work_id),
        ]
          .filter(Boolean)
          .join(" · ")
      : session(n)
        ? conversationPlace(session(n), n.work_id)
        : workTitle(n.work_id),
  agent = (n) => (session(n) ? agentName(session(n).agent) : ""),
  color = (n) => noteColorOf(n.work_id ?? ""),
  took = (n) =>
    n.source === "jipsa" || reminder(n)
      ? ""
      : n.took === null
        ? t("AI가 남김")
        : duration(n.took),
  text = (n) =>
    n.source === "jipsa" ? t(n.text) : n.text || t("답이 왔습니다"),
  from = (n) => [where(n), agent(n)].filter(Boolean).join(" · ");
function paper(n, right) {
  const node = button("", () => go(n).catch(error), "notice-paper"),
    top = element("span", undefined, "notice-from");
  node.dataset.notice = n.id;
  node.title = text(n);
  node.dataset.color = color(n);
  node.classList.toggle("notice-jipsa", n.source === "jipsa");
  top.append(element("span", from(n)), element("span", right));
  node.append(top, element("span", text(n), "notice-text"));
  return node;
}
async function go(n) {
  box.hidePopover();
  slips.replaceChildren();
  await rpc("notice_read", { id: n.id, session: null });
  if (reminder(n)) {
    const [kind, id, number] = n.target.split(":");
    if (kind === "memo") await openMemos({ note: id });
    else await openWorkTask(id, Number(number));
  } else if (session(n)) await selectSession(n.session_id);
  await refreshNotices();
}
function place() {
  const anchor = (open.offsetParent ? open : strip).getBoundingClientRect(),
    bottom = chosen("place") === "bottom";
  slips.dataset.place = chosen("place");
  slips.style.top = bottom ? "" : anchor.bottom + 6 + "px";
  slips.style.right = bottom
    ? ""
    : Math.max(8, innerWidth - anchor.right) + "px";
  box.style.top = anchor.bottom + 6 + "px";
  box.style.right = Math.max(8, innerWidth - anchor.right) + "px";
}
function leave(node) {
  if (!node.isConnected || node.dataset.leaving) return;
  node.dataset.leaving = "true";
  node.addEventListener("animationend", () => node.remove(), { once: true });
  setTimeout(() => node.remove(), 400);
}
function stick(n) {
  const seconds = Number(chosen("slip"));
  if (!seconds || !(open.offsetParent || strip.offsetParent)) return;
  const node = paper(n, took(n));
  node.classList.add("notice-slip");
  let left = n.source === "jipsa" ? 2 ** 31 - 1 : seconds * 1000,
    since = Date.now(),
    timer = setTimeout(() => leave(node), left);
  node.pause = () => {
    clearTimeout(timer);
    left -= Date.now() - since;
  };
  node.resume = () => {
    since = Date.now();
    timer = setTimeout(() => leave(node), Math.max(300, left));
  };
  for (const old of [...slips.children].slice(1)) leave(old);
  slips.prepend(node);
  place();
}
slips.onpointerenter = () => {
  if (paused) return;
  paused = true;
  for (const node of slips.children) node.pause?.();
};
slips.onpointerleave = () => {
  if (!paused) return;
  paused = false;
  for (const node of slips.children) node.resume?.();
};
function alertOutside(made) {
  if (!made.length || document.hasFocus()) return;
  const [first, ...rest] = made,
    alert = new Notification(where(first), {
      body: first.text + (rest.length ? " +" + rest.length : ""),
    });
  alert.onclick = () => {
    window.jipsa
      .comeForward()
      .then(() => (rest.length ? box.showPopover() : go(first)))
      .catch(error);
  };
}
function draw() {
  const list = shown(),
    unread = list.filter((n) => !n.read);
  $("notices-count").textContent = unread.length ? String(unread.length) : "";
  open.title =
    t("알림") +
    (unread.length ? " · " + t("안 읽음") + " " + unread.length : "");
  open.setAttribute("aria-label", open.title);
  $("strip-notices").textContent = unread.length
    ? t("알림") + " " + unread.length
    : "";
  $("notices-read-all").hidden = !unread.length;
  $("notices-tabs").replaceChildren(
    ...[
      ["all", t("전체") + " " + list.length],
      ["unread", t("안 읽음") + " " + unread.length],
    ].map(([key, label]) => {
      const tab = button(label, () => {
        only = key;
        draw();
      });
      tab.setAttribute("aria-pressed", String(only === key));
      return tab;
    }),
  );
  const every = only === "unread" ? [] : list.filter((n) => n.read),
    read = older ? every : every.slice(0, 8);
  $("notices-list").replaceChildren(
    ...unread.map((n) => {
      const node = paper(
        n,
        [ago(n.created), took(n)].filter(Boolean).join(" · "),
      );
      node.append(element("span", t("안 읽음"), "notice-unread"));
      return node;
    }),
    ...read.map((n) => {
      const row = button("", () => go(n).catch(error), "notice-row");
      row.dataset.notice = n.id;
      row.title = text(n);
      row.append(
        element("span", text(n)),
        element("span", ago(n.created)),
        element(
          "small",
          [
            where(n),
            n.source === "jipsa" || reminder(n)
              ? ""
              : n.took === null
                ? agent(n) + languageText("가 남김", " left it")
                : agent(n),
            n.took === null ? "" : took(n),
          ]
            .filter(Boolean)
            .join(" · "),
        ),
      );
      return row;
    }),
    ...(read.length < every.length
      ? [
          Object.assign(
            button(
              t("이전 알림") +
                " " +
                (every.length - read.length) +
                t("개 더 보기"),
              () => {
                older = true;
                draw();
              },
            ),
            { id: "notices-older" },
          ),
        ]
      : []),
    ...(unread.length || read.length
      ? []
      : [
          element(
            "p",
            t(
              only === "unread"
                ? "안 읽은 알림이 없습니다."
                : "아직 알림이 없습니다.",
            ),
            "muted",
          ),
        ]),
  );
}
export async function refreshNotices() {
  const minutes = Number(chosen("auto"));
  if (minutes)
    await rpc("notice_add", {
      min_seconds: minutes * 60,
      ai: chosen("ai") === "on",
    });
  const made = documentWindow ? [] : await checkReminders();
  alertOutside(made);
  notices = (
    await rpc("notice_list", {
      keep: Number(chosen("keep")),
      max: Number(chosen("max")),
    })
  ).notices;
  const watching =
    selected &&
    document.hasFocus() &&
    $("glance").hidden &&
    !$("terminal-area").hasAttribute("data-work");
  const seen = (n) => n.session_id === selected && n.source === "auto";
  if (watching && notices.some((n) => !n.read && seen(n))) {
    await rpc("notice_read", { session: selected });
    for (const n of notices) if (seen(n)) n.read = 1;
  }
  const fresh = shown().filter(
    (n) =>
      !n.read &&
      (known ? !known.has(n.id) : made.some(({ id }) => id === n.id)),
  );
  known = new Set(notices.map((n) => n.id));
  if (!box.matches(":popover-open"))
    for (const n of fresh.slice(0, 2).reverse()) stick(n);
  draw();
}
$("notices-settings").append(
  ...Object.keys(choices).map((name) => {
    const label = element("label"),
      select = element("select");
    select.dataset.setting = name;
    select.append(
      ...choices[name].map(([value, title]) => {
        const option = element("option", t(title));
        option.value = value;
        return option;
      }),
    );
    select.value = chosen(name);
    select.onchange = () => {
      localStorage.setItem("jipsa.notices." + name, select.value);
      place();
      refreshNotices().catch(error);
    };
    label.append(element("span", t(names[name])), select);
    return label;
  }),
);
$("notices-read-all").onclick = () =>
  rpc("notice_read", { all: true }).then(refreshNotices).catch(error);
open.popoverTargetElement = box;
open.onclick = () => {
  slips.replaceChildren();
  $("notices-more").open = false;
  older = false;
  place();
};
addEventListener("resize", place);
exposeToScripts({ refreshNotices }, {});
