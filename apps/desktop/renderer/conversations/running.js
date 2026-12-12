import { $, element, error, listing, rpc } from "../common.js";
import { sessionTitle } from "./names.js";
import { agents } from "../packages/agents/shared.js";
import { activeDocumentWork } from "../documents/index.js";
import { t } from "../i18n.js";
import { navigationAction, navigationMenu } from "../navigation.js";
import { dockOpenSession } from "../dock.js";
import { launch, savedInSide, selectSession } from "../terminal/index.js";
import { chooseWork, drawWorks } from "../works/index.js";
const lastOpenMenu = navigationMenu(t("앱을 끄기 전에 열려 있던 대화"), "");
lastOpenMenu.more.className = "last-open";
lastOpenMenu.menu.classList.add("last-open-menu");
document.querySelector(".navigation-foot").append(lastOpenMenu.menu);
let lastOpen = [],
  lastStates = {};
export function setLastOpen(ids) {
  lastOpen = ids;
  if (ids.length)
    rpc("activity_summaries", { ids })
      .then(({ summaries }) => {
        lastStates = summaries;
        drawWorks();
      })
      .catch(error);
}
const runningMenu = navigationMenu(t("실행 중인 대화"), ""),
  turnMenu = navigationMenu(t("내 차례인 대화"), "");
for (const { menu } of [runningMenu, turnMenu]) {
  menu.classList.add("last-open-menu");
  document.querySelector(".navigation-foot").append(menu);
}
async function showSession(s) {
  if (!savedInSide(s.id)) return selectSession(s.id);
  if ((s.work_id || null) !== (activeDocumentWork() || null))
    chooseWork(s.work_id || null);
  await dockOpenSession(s.id);
}
function countLink({ menu, more }, label, sessions, cls) {
  more.textContent = label;
  more.className = "count-link " + cls;
  menu.replaceChildren();
  for (const s of sessions) {
    const waiting = s.activity?.state === "waiting",
      row = navigationAction(menu, sessionTitle(s), () =>
        showSession(s).catch(error),
      );
    row.prepend(
      element("span", undefined, "status-dot " + (waiting ? "turn" : "work")),
    );
    row.append(
      element(
        "small",
        [
          listing.works?.find((w) => w.id === s.work_id)?.title ??
            t("업무 없는 대화"),
          waiting && t("내 차례"),
        ]
          .filter(Boolean)
          .join(" · "),
      ),
    );
  }
  return more;
}
function lastOpenLink(running) {
  lastOpen = lastOpen.filter((id) => !running.some((s) => s.id === id));
  const sessions = listing.sessions.filter(
    (s) => lastOpen.includes(s.id) && agents[s.agent]?.cli,
  );
  if (!sessions.length) return [];
  const { menu, more } = lastOpenMenu;
  more.textContent = t("지난번") + " " + sessions.length;
  menu.replaceChildren(
    element("small", t("앱을 끄기 전에 열려 있던 대화"), "menu-group"),
  );
  for (const s of sessions) {
    const row = navigationAction(menu, sessionTitle(s), () => reopen([s]));
    row.prepend(element("span", undefined, "status-dot off"));
    const was = lastStates[s.id];
    row.append(
      element(
        "small",
        [
          listing.works?.find((w) => w.id === s.work_id)?.title ??
            t("업무 없는 대화"),
          was === "working" && t("일하던 중에 꺼짐"),
          was === "waiting" && t("내 차례였음"),
        ]
          .filter(Boolean)
          .join(" · "),
      ),
    );
  }
  menu.append(element("hr"));
  navigationAction(menu, t("모두 다시 열기"), () =>
    reopen(sessions),
  ).classList.add("reopen-all");
  navigationAction(menu, t("목록 지우기"), async () => {
    await window.jipsa.forgetLastOpen();
    lastOpen = [];
    drawWorks();
  });
  return [more];
}
async function reopen(sessions) {
  const side = sessions.filter((s) => savedInSide(s.id));
  for (const s of sessions.filter((s) => !side.includes(s))) {
    await selectSession(s.id);
    await launch();
  }
  for (const s of side) {
    if ((s.work_id || null) !== (activeDocumentWork() || null))
      chooseWork(s.work_id || null);
    await dockOpenSession(s.id, true);
  }
}
export function drawConversationCounts() {
  const running = listing.sessions.filter((s) => s.runtime === "running"),
    conversations = running.filter((s) => agents[s.agent]?.cli),
    turns = running.filter((s) => s.activity?.state === "waiting").length;
  $("navigation-counts").replaceChildren(
    ...(conversations.length
      ? [
          countLink(
            runningMenu,
            t("실행 중") + " " + conversations.length,
            conversations,
            "",
          ),
        ]
      : [element("span", t("실행 중") + " 0")]),
    ...(turns
      ? [
          countLink(
            turnMenu,
            t("내 차례") + " " + turns,
            running
              .filter((s) => s.activity?.state === "waiting")
              .sort((a, b) => a.activity.since - b.activity.since),
            "turn",
          ),
        ]
      : []),
    ...lastOpenLink(running),
  );
}
