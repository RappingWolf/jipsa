import {
  $,
  button,
  element,
  error,
  exposeToScripts,
  listing,
  notice,
  rpc,
  selected,
} from "./common.js";
import { sessionTitle } from "./conversations/names.js";
import { activeDocumentWork, documentView } from "./documents/index.js";
import { t } from "./i18n.js";
import { menuAt } from "./menu-at.js";
import { navigationAction, navigationMenu } from "./navigation.js";
import { agents, startedBefore } from "./packages/agents/shared.js";
import {
  conversationRenamedMeanwhile,
  conversationTitleMaxLength,
  saveConversationName,
} from "./packages/conversations/shared.js";
import { withTyping } from "./tasks/typing.mjs";
import { sideShow } from "./side.js";
import {
  createTerminal,
  writeTerminalOutput,
  fitTerminal,
  leaveCenter,
  openCenterTab,
  openTerminal,
  saveLayout,
  tellSize,
  terminalView,
} from "./terminal/index.js";
import { terminalColors } from "./terminal/appearance.js";
import { permissionKept } from "./terminal/permission.js";
import {
  closedText,
  current,
  endConversation,
  homeDirectory,
  latestSession,
  openNew,
  refresh,
  startFolder,
} from "./workspace.js";
export const dock = {
  sid: null,
  term: null,
  addon: null,
  scroll: null,
  controller: null,
  timer: 0,
  open: [],
  input: false,
  state: null,
};
export function dockSessions() {
  const work = activeDocumentWork();
  return listing.sessions
    .filter(
      (s) =>
        (agents[s.agent].cli
          ? dock.open.includes(s.id)
          : s.runtime === "running") &&
        !s.hidden &&
        s.work_id === work &&
        s.id !== selected,
    )
    .sort((a, b) => a.created - b.created);
}
function drawDock() {
  const sessions = dockSessions(),
    shells = sessions.filter((s) => !agents[s.agent].cli);
  $("dock-tabs").replaceChildren(
    ...sessions.map((s) => {
      const tab = element(
        "span",
        undefined,
        "dock-tab" + (s.id === dock.sid ? " selected" : ""),
      );
      if (agents[s.agent].cli) {
        const close = button("×", () => dockLeave(s));
        close.title = t("화면에서 닫기 · 대화는 계속 실행");
        close.setAttribute("aria-label", close.title);
        tab.append(
          button(sessionTitle(s), () => dockShow(s.id)),
          close,
        );
        return tab;
      }
      const name = button(
        sessionTitle(s, shells.indexOf(s) + 1),
        () => dockShow(s.id),
        "icon icon-terminal",
      );
      name.ondblclick = () => dockRename(s);
      const close = button("×", () => dockStop(s.id));
      close.title = t("터미널 끄기");
      close.setAttribute("aria-label", close.title);
      const { menu } = navigationMenu(t("터미널 메뉴"));
      navigationAction(menu, t("이름 바꾸기"), () => dockRename(s));
      navigationAction(menu, t("터미널 끄기"), () => dockStop(s.id));
      tab.oncontextmenu = (event) => menuAt(menu, event);
      tab.append(name, close, menu);
      return tab;
    }),
  );
  saveLayout();
}
export async function dockSync(active) {
  const sessions = dockSessions(),
    split = $("document-split"),
    next =
      sessions.find((s) => s.id === active) ||
      sessions.find((s) => s.id === dock.sid) ||
      sessions.at(-1);
  if (next && next.id === dock.sid) return drawDock();
  dock.controller?.abort();
  dock.term?.dispose();
  Object.assign(dock, {
    sid: next?.id ?? null,
    term: null,
    addon: null,
    scroll: null,
    controller: null,
  });
  $("dock-closed").hidden = $("dock-empty").hidden = true;
  if (
    next &&
    split.dataset.view === "both" &&
    split.dataset.pane === "terminal"
  )
    return dockShow(next.id);
  drawDock();
  if (!next && split.dataset.pane === "terminal") dockClose();
}
function dockRename(s, typed = s.title || "") {
  const tab =
      $("dock-tabs").children[
        dockSessions().findIndex((item) => item.id === s.id)
      ],
    input = element("input", undefined, "dock-tab-name");
  input.value = typed;
  input.maxLength = conversationTitleMaxLength;
  input.setAttribute("aria-label", t("이름 바꾸기"));
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    const title = input.value.trim();
    let now = null;
    try {
      if (save && title && title !== (s.title || ""))
        now = await saveConversationName(
          rpc,
          latestSession,
          { session: s.id, session_version: s.version, title },
          s.title || "",
        );
    } finally {
      await refresh();
      drawDock();
    }
    if (!now) return;
    dockRename(
      { ...s, ...now },
      withTyping(now.title || "", s.title || "", title, " "),
    );
    error(Error(conversationRenamedMeanwhile));
  };
  input.onkeydown = (event) => {
    if (event.isComposing) return;
    if (event.key === "Enter") finish(true).catch(error);
    if (event.key === "Escape") finish(false).catch(error);
  };
  input.onblur = () => finish(true).catch(error);
  tab.replaceChildren(input);
  input.focus();
  input.select();
}
async function dockStop(sid) {
  await rpc("stop", { session: sid });
  await refresh();
  drawDock();
}
function dockRelease() {
  dock.controller?.abort();
  dock.term?.dispose();
  Object.assign(dock, {
    sid: null,
    term: null,
    addon: null,
    scroll: null,
    controller: null,
  });
}
function dockEmpty() {
  dockRelease();
  $("dock-closed").hidden = true;
  $("dock-empty").hidden = false;
  drawDock();
}
export async function dockHide(sid, keep = false) {
  dock.open = dock.open.filter((id) => id !== sid);
  if (dock.sid !== sid) return drawDock();
  const next = dockSessions().at(-1);
  if (next) return dockShow(next.id);
  if (keep) return dockEmpty();
  dockRelease();
  dockClose();
}
async function dockLeave(s) {
  await dockHide(s.id, true);
  if (s.runtime === "running") keepRunningNotice(s);
}
export function keepRunningNotice(s) {
  notice(t("계속 실행 중") + " · " + sessionTitle(s), {
    label: t("대화 종료"),
    run: () => endConversation(s),
  });
  const shown = $("alert").firstChild;
  setTimeout(() => {
    if ($("alert").firstChild === shown) $("alert").hidden = true;
  }, 6000);
}
export async function dockOpenSession(sid, start = false) {
  if (!dock.open.includes(sid)) dock.open.push(sid);
  sideShow("terminal");
  await dockShow(sid, start);
}
async function dockExited(sid) {
  await refresh();
  if (dock.sid !== sid) return;
  if (dock.open.includes(sid)) return dockShow(sid);
  const next = dockSessions().at(-1);
  if (next) await dockShow(next.id);
  else dockEmpty();
}
export function applyDockView() {
  if (!dock.term) return;
  Object.assign(dock.term.options, terminalView());
  dockFit();
}
function dockFit() {
  clearTimeout(dock.timer);
  dock.timer = setTimeout(() => fitTerminal(dock), 300);
}
async function dockShow(sid, start = false) {
  const s = listing.sessions.find((item) => item.id === sid);
  if (!s) return;
  dock.controller?.abort();
  dock.term?.dispose();
  $("dock-empty").hidden = true;
  $("dock-closed").hidden =
    !agents[s.agent].cli || s.runtime === "running" || start;
  if (!$("dock-closed").hidden) {
    $("dock-closed-text").textContent = closedText(s);
    Object.assign(dock, {
      sid,
      term: null,
      addon: null,
      scroll: null,
      controller: null,
    });
    return drawDock();
  }
  const host = element("div"),
    { term, addon, scroll } = createTerminal(sid, host);
  $("dock-terminal").replaceChildren(host);
  const state = {
    sid,
    term,
    scroll,
    cursor: 0,
    runtimeId: s.terminal_id,
    ready: s.runtime !== "running",
    resizeQueue: Promise.resolve(),
  };
  const send = (text) =>
    state.ready &&
    rpc("input", {
      session: sid,
      terminal_id: listing.sessions.find((item) => item.id === sid)
        ?.terminal_id,
      text,
    }).catch(error);
  openTerminal(
    term,
    host,
    sid,
    (text) => {
      scroll.bottom();
      send(text);
    },
    send,
  );
  addon.fit();
  const controller = new AbortController();
  Object.assign(dock, { sid, term, addon, scroll, controller });
  if (s.runtime !== "running") {
    const launched = await rpc(startedBefore(s) ? "resume" : "launch", {
      session: sid,
      cols: term.cols,
      rows: term.rows,
      permission: permissionKept(s) || null,
      colors: terminalColors(),
    }).catch(async (e) => {
      if (!controller.signal.aborted && agents[s.agent].cli)
        await dockShow(sid);
      throw e;
    });
    state.runtimeId = launched.session.terminal_id;
    await refresh();
    if (controller.signal.aborted) return;
  }
  term.onResize(() => tellSize(state, error));
  drawDock();
  term.focus();
  dock.input = true;
  dockStream(state, controller, () => {
    state.ready = true;
    dockFit();
  }).catch(error);
}
async function dockStream(state, controller, caughtUp) {
  let end = null,
    caught = false;
  while (!controller.signal.aborted) {
    const result = await window.jipsa.output(state.runtimeId, state.cursor);
    if (controller.signal.aborted || !result.ok) return;
    const d = result.data;
    end ??= d.end;
    await writeTerminalOutput(state, d, !caught);
    if (controller.signal.aborted) return;
    if (!caught && state.cursor >= end) {
      caught = true;
      caughtUp();
    }
    if (d.exited && d.cursor === d.end) return dockExited(state.sid);
  }
}
async function dockNew() {
  const { session } = await rpc("session", {
    agent: "shell",
    cwd:
      current?.session?.cwd ||
      startFolder(activeDocumentWork()) ||
      homeDirectory,
    work_id: activeDocumentWork() || undefined,
  });
  await refresh();
  await dockShow(session.id);
}
export async function dockOpen() {
  sideShow("terminal");
  const sessions = dockSessions(),
    shown = sessions.some((s) => s.id === dock.sid);
  if (shown && (dock.term || !$("dock-closed").hidden)) drawDock();
  else if (sessions.length)
    await dockShow(shown ? dock.sid : sessions.at(-1).id);
  else await dockNew();
}
function dockClose() {
  documentView("conversation");
}
const dropPreview = element("div", undefined, "drop-preview"),
  dragChip = element("div", undefined, "drag-chip");
dropPreview.hidden = dragChip.hidden = true;
document.body.append(dropPreview, dragChip);
function dropZone(event) {
  const split = $("document-split"),
    side = split.dataset.view === "both" && split.dataset.pane === "terminal",
    pane = $("dock-pane").getBoundingClientRect(),
    area = $("terminal-area").getBoundingClientRect(),
    within = (r) =>
      event.clientX >= r.left &&
      event.clientX <= r.right &&
      event.clientY >= r.top &&
      event.clientY <= r.bottom;
  if (side && within(pane)) return { zone: "side", rect: pane };
  if (!within(area)) return null;
  if (side || event.clientX <= area.left + area.width / 2)
    return { zone: "center", rect: { ...area.toJSON(), height: 44 } };
  return {
    zone: "side",
    rect: {
      ...area.toJSON(),
      left: area.left + area.width / 2,
      width: area.width / 2,
    },
  };
}
export function dockDrop(s) {
  const blocked =
    (s.work_id || null) === activeDocumentWork()
      ? ""
      : t(
          s.work_id
            ? "다른 업무의 대화는 동시에 열 수 없습니다"
            : "업무 없는 대화는 동시에 열 수 없습니다",
        );
  return {
    move(event) {
      const target = blocked ? null : dropZone(event);
      dragChip.replaceChildren(
        sessionTitle(s),
        ...(blocked ? [element("small", blocked)] : []),
      );
      dragChip.style.left = event.clientX + 14 + "px";
      dragChip.style.top = event.clientY + 10 + "px";
      dragChip.hidden = false;
      dropPreview.hidden = !target;
      if (!target) return;
      dropPreview.textContent = t(
        target.zone === "side" ? "사이드 패널에 열기" : "탭으로 열기",
      );
      for (const side of ["left", "top", "width", "height"])
        dropPreview.style[side] = target.rect[side] + "px";
    },
    leave() {
      dropPreview.hidden = dragChip.hidden = true;
    },
    async drop(event) {
      const target = blocked ? null : dropZone(event);
      if (!target) return;
      if (target.zone === "center") return openCenterTab(s.id);
      await leaveCenter(s.id);
      await dockOpenSession(s.id);
    },
  };
}
const dockAdd = navigationMenu(t("사이드 패널에 열기")).menu;
$("dock-pane").append(dockAdd);
$("dock-pane").addEventListener("focusin", () => (dock.input = true));
$("terminal-area").addEventListener("focusin", () => (dock.input = false));
let dockAddPressedOpen = false;
$("dock-new").onpointerdown = () =>
  (dockAddPressedOpen = dockAdd.matches(":popover-open"));
$("dock-new").onclick = () => {
  if (dockAddPressedOpen) {
    dockAddPressedOpen = false;
    return;
  }
  const work = activeDocumentWork();
  dockAdd.replaceChildren();
  navigationAction(dockAdd, t("새 터미널"), dockNew);
  navigationAction(dockAdd, t("새 대화"), () => openNew(work || "", "side"));
  const others = listing.sessions.filter(
    (s) =>
      agents[s.agent].cli &&
      !s.hidden &&
      s.work_id === work &&
      s.id !== selected &&
      !dock.open.includes(s.id),
  );
  if (others.length) dockAdd.append(element("hr"));
  for (const s of others)
    navigationAction(dockAdd, sessionTitle(s), () => dockOpenSession(s.id));
  const rect = $("dock-new").getBoundingClientRect();
  dockAdd.style.left =
    Math.max(8, Math.min(rect.left, innerWidth - 210)) + "px";
  dockAdd.style.top = rect.bottom + 4 + "px";
  dockAdd.showPopover();
};
$("dock-open").onclick = () => dockShow(dock.sid, true).catch(error);
$("dock-empty-terminal").onclick = () => dockNew().catch(error);
$("dock-empty-conversation").onclick = () =>
  openNew(activeDocumentWork() || "", "side");
$("conversation-terminal").onclick = () => {
  sideShow("terminal");
  dockNew().catch(error);
};
$("dock-close").onclick = dockClose;
new ResizeObserver(dockFit).observe($("dock-terminal"));
exposeToScripts(
  { dockDrop, dockHide, dockSessions, dockOpenSession },
  { dock: () => dock },
);
