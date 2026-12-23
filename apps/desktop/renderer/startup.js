import {
  $,
  build,
  connect,
  error,
  exposeToScripts,
  notice,
  refreshEvery,
  rpc,
  selected,
  setSelected,
} from "./common.js";
import { documentWindow } from "./document-window.js";
import {
  activeDocumentWork,
  documentView,
  openDocument,
  refreshDocuments,
} from "./documents/index.js";
import { openHandoff } from "./handoff.js";
import { t } from "./i18n.js";
import { loadMacroItems, refreshMacros } from "./macros/index.js";
import "./memos/conversation.js";
import { refreshMemos } from "./memos/index.js";
import { refreshGlance } from "./glance.js";
import { navigationMenu, navigationUnhover } from "./navigation.js";
import { stepBoardRefresh } from "./step-board/index.js";
import { refreshCardLists } from "./tasks/backlog.js";
import { refreshMyDecisions } from "./tasks/decisions.js";
import { refreshDueSoon } from "./tasks/due.js";
import { refreshOpenPrs } from "./tasks/prs.js";
import "./places.js";
import "./quick.js";
import { refreshNotices } from "./notices.js";
import "./said.js";
import "./bar-fold.js";
import { refreshDaily } from "./daily.js";
import { refreshDeploys } from "./deploys/index.js";
import { refreshSections } from "./works/sections.js";
import { refreshTaskCard } from "./tasks/card.js";
import { refreshCardFind } from "./tasks/find.js";
import { refreshTaskBoard } from "./tasks/index.js";
import {
  fit,
  launch,
  loadTerminalFont,
  selectSession,
  terminal,
} from "./terminal/index.js";
import { openLink } from "./links.js";
import { setLastOpen } from "./conversations/running.js";
import {
  canCloseNewConversation,
  current,
  latestSession,
  openNew,
  refresh,
  refreshAndDraw,
  setSessionDefaults,
} from "./workspace.js";
window.jipsa.onSessionsChanged(() => {
  if (build) refresh();
});
window.jipsa.onLink((uri) => openLink(uri));
$("new").onclick = $("welcome-new").onclick = () => openNew();
$("conversation-new").onclick = (event) => {
  event.preventDefault();
  event.stopPropagation();
  openNew(activeDocumentWork() || "");
};
$("conversation-continue").onclick = (event) => {
  event.preventDefault();
  event.stopPropagation();
  openHandoff().catch(error);
};
$("cancel").onclick = () => {
  if (canCloseNewConversation()) $("new-dialog").close();
};
$("resume").onclick = () => launch().catch(error);
$("refresh").onclick = refresh;
$("navigation").addEventListener("pointerleave", navigationUnhover);
const navigationResizer = $("navigation-resizer");
let navigationWidth =
  Number(localStorage.getItem("jipsa.navigation.width")) || 225;
function resizeNavigation() {
  const maximum = Math.max(155, Math.min(600, window.innerWidth * 0.35));
  const width = Math.max(155, Math.min(maximum, navigationWidth));
  $("navigation").style.width = width + "px";
  navigationResizer.setAttribute("aria-valuemin", "155");
  navigationResizer.setAttribute("aria-valuemax", String(maximum));
  navigationResizer.setAttribute("aria-valuenow", String(width));
  return width;
}
navigationResizer.setAttribute("aria-label", t("목록 너비 조절"));
navigationResizer.onpointerdown = (event) => {
  if (event.button !== 0) return;
  event.preventDefault();
  navigationResizer.focus();
  navigationResizer.setPointerCapture(event.pointerId);
  document.body.classList.add("resizing-navigation");
};
navigationResizer.onpointermove = (event) => {
  if (!navigationResizer.hasPointerCapture(event.pointerId)) return;
  navigationWidth =
    event.clientX - $("navigation").getBoundingClientRect().left;
  navigationWidth = resizeNavigation();
};
navigationResizer.onpointerup = (event) => {
  if (!navigationResizer.hasPointerCapture(event.pointerId)) return;
  navigationWidth =
    event.clientX - $("navigation").getBoundingClientRect().left;
  navigationWidth = resizeNavigation();
  localStorage.setItem("jipsa.navigation.width", String(navigationWidth));
  navigationResizer.releasePointerCapture(event.pointerId);
};
navigationResizer.onlostpointercapture = () =>
  document.body.classList.remove("resizing-navigation");
navigationResizer.onkeydown = (event) => {
  if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
  event.preventDefault();
  navigationWidth =
    resizeNavigation() + (event.key === "ArrowRight" ? 20 : -20);
  navigationWidth = resizeNavigation();
  localStorage.setItem("jipsa.navigation.width", String(navigationWidth));
};
window.addEventListener("resize", resizeNavigation);
resizeNavigation();
function applyNavigation() {
  const hide = localStorage.getItem("jipsa.hide.nav") === "1";
  $("navigation").hidden = hide;
  navigationResizer.hidden = hide;
  $("toggle-nav").title = hide ? t("목록 보기") : t("목록 숨기기");
  $("toggle-nav").setAttribute("aria-label", $("toggle-nav").title);
  fit();
}
$("toggle-nav").onclick = () => {
  localStorage.setItem(
    "jipsa.hide.nav",
    localStorage.getItem("jipsa.hide.nav") === "1" ? "0" : "1",
  );
  applyNavigation();
};
applyNavigation();
export const conversationMenu = navigationMenu(t("대화 메뉴"));
conversationMenu.menu.append(document.querySelector(".conversation-metadata"));
conversationMenu.menu.addEventListener("click", (event) => {
  if (event.target.closest("button")) conversationMenu.menu.hidePopover();
});
conversationMenu.more.id = "conversation-more";
$("rename-session").title = t("대화 이름 바꾸기");
$("rename-session").ariaLabel = $("rename-session").title;
$("conversation-fold").before(conversationMenu.more, conversationMenu.menu);
$("my-decisions").open = localStorage.getItem("jipsa.decisions.open") === "1";
$("my-decisions").addEventListener("toggle", () =>
  localStorage.setItem(
    "jipsa.decisions.open",
    $("my-decisions").open ? "1" : "0",
  ),
);
for (const id of ["backlog", "in-progress"]) {
  $(id).open = localStorage.getItem("jipsa." + id + ".open") !== "0";
  $(id).addEventListener("toggle", () =>
    localStorage.setItem("jipsa." + id + ".open", $(id).open ? "1" : "0"),
  );
}
$("due-soon").open = localStorage.getItem("jipsa.due.open") !== "0";
$("due-soon").addEventListener("toggle", () =>
  localStorage.setItem("jipsa.due.open", $("due-soon").open ? "1" : "0"),
);
$("reminders").open = localStorage.getItem("jipsa.reminders.open") !== "0";
$("reminders").addEventListener("toggle", () =>
  localStorage.setItem("jipsa.reminders.open", $("reminders").open ? "1" : "0"),
);
$("open-prs").open = localStorage.getItem("jipsa.prs.open") !== "0";
$("open-prs").addEventListener("toggle", () =>
  localStorage.setItem("jipsa.prs.open", $("open-prs").open ? "1" : "0"),
);
$("recent-sessions").open = localStorage.getItem("jipsa.recent.open") !== "0";
$("recent-sessions").addEventListener("toggle", () =>
  localStorage.setItem(
    "jipsa.recent.open",
    $("recent-sessions").open ? "1" : "0",
  ),
);
$("deploys").open = localStorage.getItem("jipsa.deploys.open") !== "0";
$("deploys").addEventListener("toggle", () =>
  localStorage.setItem("jipsa.deploys.open", $("deploys").open ? "1" : "0"),
);
const areaSize = new ResizeObserver(fit);
areaSize.observe($("terminal-area"));
areaSize.observe($("terminal"));
setInterval(() => {
  if (build) {
    refresh();
    refreshDocuments().catch(error);
    refreshTaskBoard().catch(error);
    refreshTaskCard().catch(error);
    refreshCardFind().catch(error);
    refreshMyDecisions().catch(error);
    refreshCardLists().catch(error);
    refreshDueSoon().catch(error);
    refreshOpenPrs().catch(error);
    refreshDeploys().catch(error);
    stepBoardRefresh().catch(error);
    refreshMemos().catch(error);
    refreshMacros().catch(error);
    refreshGlance().catch(error);
    refreshNotices().catch(error);
    refreshDaily().catch(error);
    refreshSections().catch(error);
  }
}, refreshEvery);
(async () => {
  try {
    const boot = await connect();
    setLastOpen(boot.lastOpen);
    setSessionDefaults(boot.cwd, boot.agentModels, boot.home);
    await loadMacroItems();
    await loadTerminalFont();
    await refresh();
    if (documentWindow) {
      setSelected(new URLSearchParams(location.search).get("session"));
      await refresh();
      await openDocument(documentWindow);
      documentView("document");
    } else if (selected) await selectSession(selected);
    if (boot.updateFailed && !documentWindow)
      notice(t("업데이트를 적용하지 못했습니다. 다시 시도해 주세요."));
  } catch (e) {
    error(e);
  }
})();

import("./conversations/rename/index.mjs")
  .then(({ mountConversationRename }) => {
    mountConversationRename({
      view: {
        open: $("rename-session"),
        cancel: $("rename-cancel"),
        dialog: $("rename-dialog"),
        form: $("rename-form"),
        title: $("session-title"),
      },
      current: () => current?.session ?? null,
      latest: latestSession,
      request: rpc,
      changed: async () => {
        await refreshAndDraw();
        terminal?.focus();
      },
      error,
    });
  })
  .catch(error);
exposeToScripts({ refreshMemos }, { conversationMenu: () => conversationMenu });
