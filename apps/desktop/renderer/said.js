import {
  $,
  agentName,
  button,
  conversationPlace,
  element,
  error,
  listing,
  rpc,
} from "./common.js";
import { languageText, t, uiLanguage } from "./i18n.js";
import { saidLimit } from "./packages/activity/shared.js";
import { selectSession } from "./terminal/index.js";

const open = $("open-said"),
  box = $("said"),
  two = (n) => String(n).padStart(2, "0"),
  midnight = (at) => new Date(at).setHours(0, 0, 0, 0);
function day(at) {
  const date = new Date(at * 1000),
    before = Math.round((midnight(Date.now()) - midnight(date)) / 86400000);
  return (
    (before === 0
      ? languageText("오늘 ", "Today ")
      : before === 1
        ? languageText("어제 ", "Yesterday ")
        : "") +
    two(date.getMonth() + 1) +
    "-" +
    two(date.getDate()) +
    " (" +
    date.toLocaleDateString(uiLanguage === "ko" ? "ko-KR" : "en-US", {
      weekday: "short",
    }) +
    ")"
  );
}
function row(one, session) {
  const at = new Date(one.at * 1000),
    node = button(
      "",
      async () => {
        box.hidePopover();
        await selectSession(session.id);
      },
      "said-row",
    );
  node.append(
    element("time", two(at.getHours()) + ":" + two(at.getMinutes())),
    element("span", one.text, "said-text"),
    element(
      "span",
      conversationPlace(session) + " · " + agentName(session.agent),
      "said-where",
    ),
  );
  return node;
}
async function draw() {
  const head = element("header"),
    said = (await rpc("said_list", {})).said.flatMap((one) => {
      const session = listing.sessions.find((s) => s.id === one.session);
      return session ? [[one, session]] : [];
    });
  head.append(
    element("strong", t("내가 한 말")),
    element("small", t(`최근 ${saidLimit}개`)),
  );
  box.replaceChildren(
    head,
    ...said.flatMap(([one, session], i) => [
      ...(i && day(said[i - 1][0].at) === day(one.at)
        ? []
        : [element("p", day(one.at), "said-day")]),
      row(one, session),
    ]),
  );
  if (!said.length)
    box.append(element("p", t("아직 한 말이 없습니다"), "said-day"));
}
box.addEventListener("toggle", (event) => {
  if (event.newState !== "open") return;
  const at = open.getBoundingClientRect();
  box.style.left = Math.max(8, Math.round(at.left - 20)) + "px";
  box.style.bottom = Math.round(innerHeight - at.top + 8) + "px";
  draw().catch(error);
});
open.title = open.textContent = t("내가 한 말");
