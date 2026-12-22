import {
  $,
  button,
  element,
  error,
  exposeToScripts,
  hideAlertSoon,
  listing,
  rpc,
  selected,
} from "../common.js";
import { sessionTitle } from "../conversations/names.js";
import { dock, dockHide, dockSync, keepRunningNotice } from "../dock.js";
import { documentView } from "../documents/index.js";
import { t } from "../i18n.js";
import { insertMacroText, macroDestination } from "../macros/index.js";
import { agents, startedBefore } from "../packages/agents/shared.js";
import {
  bracketedPaste,
  imageFile,
  pictureFile,
  imageFormatHint,
  imageMaxBytes,
  imageSizeHint,
  imageType,
} from "../packages/contracts/shared.js";
import {
  defaultTerminalSize,
  terminalSizeLimits,
} from "../packages/terminal/shared.js";
import { viewChoice } from "../settings/choices.js";
import { stepBoardRefresh, stepBoardStart } from "../step-board/index.js";
import { chooseWork, selectedWork } from "../works/index.js";
import {
  clearSelection,
  current,
  generation,
  nextGeneration,
  refresh,
  refreshAndDraw,
  rememberSession,
  showClosedTerminal,
} from "../workspace.js";
import {
  attachCodexHistory,
  terminalColors,
  terminalContrast,
  terminalTheme,
} from "./appearance.js";
import { showGlance } from "../glance.js";
import { attachInputPresentation, attachTerminalInput } from "./input.js";
import {
  activateTerminalLink,
  attachTerminalLinks,
  terminalLinkAt,
  terminalLinkMenu,
} from "./links.js";
import { attachTerminalScroll } from "./scroll.js";
import { attachTerminalSearch } from "./search.js";
import { permissionFor, permissionWide } from "./permission.js";
export const terminalSessions = new Map();
export let terminal = null,
  outputController = null;
let fitTimer = 0;
const terminalFonts = {
  d2coding: '"D2Coding", Menlo, monospace',
  nanum: '"NanumGothicCoding", "D2Coding", Menlo, monospace',
};
export function terminalView() {
  return {
    fontFamily: terminalFonts[viewChoice("jipsa.view.terminalFont")],
    fontSize: Number(viewChoice("jipsa.view.terminalSize")),
    theme: terminalTheme(),
    minimumContrastRatio: terminalContrast(),
  };
}
export function loadTerminalFont() {
  const family = terminalView().fontFamily;
  return Promise.all([
    document.fonts.load("13px " + family, "a한─"),
    document.fonts.load("bold 13px " + family, "a한─"),
  ]);
}
export async function applyTerminalView() {
  await loadTerminalFont();
  for (const state of terminalSessions.values())
    Object.assign(state.term.options, terminalView());
  fit();
}
export function reconcileTerminals(sessions) {
  for (const [id, state] of [...terminalSessions]) {
    const active =
      state.runtimeId &&
      sessions.find((s) => s.terminal_id === state.runtimeId);
    if (!active || active.id === id) continue;
    const stale = terminalSessions.get(active.id);
    if (stale && stale !== state) stale.term.dispose();
    terminalSessions.delete(id);
    state.sid = active.id;
    terminalSessions.set(active.id, state);
    if (selected === id) rememberSession(active.id);
  }
  if (selected && !terminalSessions.has(selected)) {
    const saved = localStorage.getItem("jipsa.terminal");
    const active = saved && sessions.find((s) => s.terminal_id === saved);
    if (active) rememberSession(active.id);
  }
  for (const [id, state] of [...terminalSessions]) {
    const s = sessions.find((item) => item.id === id);
    if (
      id === selected ||
      dock.open.includes(id) ||
      (s && !s.hidden && s.runtime === "running")
    )
      continue;
    state.term.dispose();
    terminalSessions.delete(id);
  }
}
function updateTerminalBottom() {
  const state = terminalSessions.get(selected);
  const buffer = state?.term.buffer.active;
  $("terminal-bottom").hidden =
    !state?.ready || buffer.viewportY >= buffer.baseY;
}
$("terminal-bottom").onclick = () => {
  const state = terminalSessions.get(selected);
  if (!state) return;
  state.scroll.bottom();
  state.term.focus();
};
export function terminalError(e, g) {
  if (g === generation) error(e);
}
export function sendInput(state, data) {
  if (!state.ready || state.exited) return;
  const g = generation;
  state.inputQueue = state.inputQueue
    .then(() =>
      rpc("input", {
        session: state.sid,
        terminal_id: state.runtimeId,
        text: data,
      }),
    )
    .catch((e) => {
      if (selected === state.sid) terminalError(e, g);
    });
}
export let centerTabs = [];
const workOf = (id) =>
  listing.sessions.find((s) => s.id === id)?.work_id ?? null;
const layouts = JSON.parse(localStorage.getItem("jipsa.layouts") || "{}");
let layoutText = JSON.stringify(layouts),
  layoutSession = null;
export function savedInSide(id) {
  return Object.values(
    JSON.parse(localStorage.getItem("jipsa.layouts") || "{}"),
  ).some((saved) => saved.side?.includes(id));
}
export function saveLayout() {
  if (
    !selected ||
    selected !== layoutSession ||
    (selectedWork && selectedWork !== workOf(selected))
  )
    return;
  const work = workOf(selected),
    split = $("document-split");
  layouts[work ?? ""] = {
    center: centerTabs,
    selected,
    side: dock.open.filter((id) => workOf(id) === work),
    sideActive: dock.sid,
    panes: {
      ...layouts[work ?? ""]?.panes,
      [selected]: {
        view: split.dataset.view,
        pane: split.dataset.pane,
        side: dock.sid,
      },
    },
  };
  const text = JSON.stringify(layouts);
  if (text !== layoutText)
    localStorage.setItem("jipsa.layouts", (layoutText = text));
}
function loadLayout(sid) {
  const work = workOf(sid),
    saved = layouts[work ?? ""],
    live = (ids = []) =>
      ids.filter(
        (id) =>
          workOf(id) === work &&
          listing.sessions.some((s) => s.id === id && !s.hidden),
      );
  centerTabs = live(saved?.center).filter((id) => !dock.open.includes(id));
  for (const id of live(saved?.side))
    if (id !== sid && !dock.open.includes(id) && !centerTabs.includes(id))
      dock.open.push(id);
  if (!centerTabs.includes(sid)) {
    const at = centerTabs.indexOf(saved?.selected);
    if (at >= 0) centerTabs[at] = sid;
    else centerTabs.push(sid);
  }
  return saved;
}
export function drawCenterTabs() {
  const sessions = centerTabs
    .map((id) => listing.sessions.find((s) => s.id === id))
    .filter((s) => s && !s.hidden);
  $("center-tabs").hidden = sessions.length < 2;
  $("center-tabs").replaceChildren(
    ...sessions.map((s) => {
      const tab = element(
        "span",
        undefined,
        "dock-tab" + (s.id === selected ? " selected" : ""),
      );
      const close = button("×", () => closeCenterTab(s));
      close.title = t("화면에서 닫기 · 대화는 계속 실행");
      close.setAttribute("aria-label", close.title);
      tab.append(
        button(sessionTitle(s), () => selectSession(s.id)),
        close,
      );
      return tab;
    }),
  );
  saveLayout();
}
async function closeCenterTab(s) {
  const at = centerTabs.indexOf(s.id);
  centerTabs = centerTabs.filter((id) => id !== s.id);
  if (s.id === selected)
    await selectSession(centerTabs[Math.min(at, centerTabs.length - 1)]);
  else drawCenterTabs();
  if (s.runtime === "running") keepRunningNotice(s);
}
export async function leaveCenter(sid) {
  const at = centerTabs.indexOf(sid);
  centerTabs = centerTabs.filter((id) => id !== sid);
  if (sid !== selected) return drawCenterTabs();
  if (centerTabs.length)
    return selectSession(centerTabs[Math.min(at, centerTabs.length - 1)]);
  clearSelection();
  drawCenterTabs();
}
export async function openCenterTab(sid) {
  if (!centerTabs.includes(sid))
    centerTabs.splice(centerTabs.indexOf(selected) + 1, 0, sid);
  await selectSession(sid);
}
export async function selectSession(sid) {
  const panel = layouts[workOf(sid) ?? ""]?.panes?.[sid];
  dock.input = false;
  if (dock.open.includes(sid)) await dockHide(sid);
  let restored = null;
  if (!centerTabs.includes(sid)) {
    const at = centerTabs.indexOf(selected);
    if (at >= 0 && workOf(sid) === workOf(selected)) centerTabs[at] = sid;
    else restored = {};
  }
  if ($("document-split").dataset.view === "document") documentView("both");
  chooseWork(null);
  showGlance(false);
  const g = nextGeneration();
  outputController?.abort();
  rememberSession(sid);
  if (restored) restored = loadLayout(sid) || {};
  if (panel?.pane) $("document-split").dataset.pane = panel.pane;
  documentView(
    panel?.view === "document" ? "both" : panel?.view || "conversation",
  );
  layoutSession = sid;
  if (restored || panel?.side || dock.sid === sid)
    await dockSync(panel?.side ?? restored?.sideActive);
  drawCenterTabs();
  if (panel?.pane === "step-board" && panel.view !== "conversation")
    stepBoardStart();
  else stepBoardRefresh().catch(error);
  $("alert").hidden = true;
  $("attachment-status").textContent = "";
  $("terminal-closed").hidden = true;
  $("terminal-status").textContent = t("터미널 연결 중");
  let state = terminalSessions.get(sid);
  if (!state) {
    const host = element("div");
    host.style.visibility = "hidden";
    const { term, addon, scroll } = createTerminal(
      sid,
      host,
      updateTerminalBottom,
    );
    state = {
      sid,
      runtimeId: listing.sessions.find((s) => s.id === sid)?.terminal_id,
      term,
      host,
      addon,
      scroll,
      cursor: 0,
      ready: false,
      listeners: new Set(),
      restoreEnd: null,
      inputQueue: Promise.resolve(),
      resizeQueue: Promise.resolve(),
      outputWrite: Promise.resolve(),
    };
    terminalSessions.set(sid, state);
    term.onResize(() => tellSize(state));
  }
  showTerminalStatus(state);
  if (state.runtimeId) localStorage.setItem("jipsa.terminal", state.runtimeId);
  else localStorage.removeItem("jipsa.terminal");
  terminal = state.term;
  $("welcome").hidden = true;
  $("terminal").hidden = false;
  const restoreScroll = state.scroll.capture();
  if ($("terminal").firstChild !== state.host)
    $("terminal").replaceChildren(state.host);
  if (!terminal.element) {
    openTerminal(
      terminal,
      state.host,
      sid,
      (data) => {
        state.scroll.bottom();
        if (data === "\r") $("attachment-status").textContent = "";
        sendInput(state, data);
      },
      (data) => sendInput(state, data),
    );
  }
  terminal.refresh(0, terminal.rows - 1);
  restoreScroll();
  state.step = "list";
  await refreshAndDraw();
  if (g !== generation) return;
  if (state.ready) {
    tellSize(state);
    fit();
  }
  terminal.focus();
  outputController = new AbortController();
  output(state, g, outputController.signal);
}
export function createTerminal(sid, host, onScroll = () => {}) {
  const term = new Terminal({
    ...defaultTerminalSize,
    ...terminalView(),
    lineHeight: 1.25,
    scrollback: 8000,
    allowProposedApi: true,
    linkHandler: {
      allowNonHttpProtocols: true,
      activate: (event, uri) => activateTerminalLink(event, uri, sid),
    },
  });
  attachTerminalLinks(term, sid);
  host.style.height = "100%";
  host.addEventListener("mousedown", () =>
    document.addEventListener(
      "mouseup",
      () => {
        if (viewChoice("jipsa.view.dragCopy") === "on" && term.hasSelection())
          navigator.clipboard.writeText(term.getSelection()).catch(error);
      },
      { once: true },
    ),
  );
  host.addEventListener(
    "mousedown",
    (event) => {
      if (event.button !== 2 || !terminalLinkAt(term, sid, event)) return;
      event.preventDefault();
      event.stopPropagation();
      term.focus();
    },
    true,
  );
  host.addEventListener("contextmenu", terminalLinkMenu(term, sid), true);
  const addon = new FitAddon.FitAddon();
  term.loadAddon(addon);
  term.loadAddon(new UnicodeGraphemesAddon.UnicodeGraphemesAddon());
  return { term, addon, scroll: attachTerminalScroll(term, host, onScroll) };
}
export function openTerminal(term, host, sid, input, send = input) {
  term.open(host);
  attachTerminalInput(term, input);
  const agent = () =>
    listing.sessions.find((session) => session.id === sid)?.agent;
  if (agent() === "codex") attachCodexHistory(term, agents.codex.prompt);
  attachInputPresentation(term, agent);
  attachTerminalSearch(term, send, agent, () => sid);
}
function showTerminalStatus(state) {
  if (state.ready)
    $("terminal-status").textContent = state.exited
      ? t("종료됨 · 대화 열기를 눌러 다시 여세요.")
      : t("실행 중") +
        (state.permission ? " · Permission: " + state.permission : "");
  $("terminal-status").dataset.permission = permissionWide(state.permission)
    ? "wide"
    : "";
}
function markTerminalReady(state) {
  state.ready = true;
  for (const listener of [...state.listeners]) listener();
}
export function terminalReady(state, paste) {
  return new Promise((resolve, reject) => {
    const check = () => {
      if (!state.ready || (paste && !state.term.modes.bracketedPasteMode))
        return;
      stop();
      resolve();
    };
    const parsed = state.term.onWriteParsed(check),
      timer = setTimeout(() => {
        stop();
        reject(
          Error(t("대화가 아직 입력을 받지 않습니다. 잠시 뒤 다시 누르세요.")),
        );
      }, 30000),
      stop = () => {
        parsed.dispose();
        state.listeners.delete(check);
        clearTimeout(timer);
      };
    state.listeners.add(check);
    check();
  });
}
export async function launch() {
  const sid = selected,
    g = generation,
    state = terminalSessions.get(sid);
  if (!state) return;
  outputController?.abort();
  await state.outputWrite;
  if (g !== generation) return;
  state.ready = false;
  state.exited = false;
  state.cursor = 0;
  state.restoreEnd = null;
  state.host.style.visibility = "visible";
  $("terminal-closed").hidden = true;
  state.term.reset();
  fitTerminal(state);
  const launched = await rpc(
    startedBefore(current.session) ? "resume" : "launch",
    {
      session: sid,
      cols: state.term.cols,
      rows: state.term.rows,
      permission: permissionFor(current.session) || null,
      colors: terminalColors(),
    },
  ).catch((e) => {
    if (g === generation) {
      outputController = new AbortController();
      output(state, g, outputController.signal);
    }
    throw e;
  });
  state.permission = permissionFor(current.session);
  if (g !== generation) return;
  state.runtimeId = launched.session.terminal_id;
  localStorage.setItem("jipsa.terminal", state.runtimeId);
  markTerminalReady(state);
  showTerminalStatus(state);
  outputController = new AbortController();
  output(state, g, outputController.signal);
  await refresh();
  if (!launched.moved || g !== generation) return;
  await terminalReady(state, true);
  const workId = launched.session.work_id;
  const { prompt } = await rpc("macro_prepare", {
    work_id: workId,
    macro_id: "guide",
  });
  await insertMacroText(macroDestination(workId), prompt);
}
export function tellSize(state, failed) {
  if (!state.ready) return;
  const g = generation,
    { cols, rows } = state.term;
  state.resizeQueue = state.resizeQueue
    .then(() =>
      rpc("resize", {
        session: state.sid,
        terminal_id: state.runtimeId,
        cols,
        rows,
      }),
    )
    .catch((e) => {
      if (failed) failed(e);
      else if (selected === state.sid) terminalError(e, g);
    });
}
function fittedSize(addon) {
  const dims = addon?.proposeDimensions();
  return dims &&
    dims.cols >= terminalSizeLimits.min.cols &&
    dims.rows >= terminalSizeLimits.min.rows
    ? {
        cols: Math.min(terminalSizeLimits.max.cols, dims.cols),
        rows: Math.min(terminalSizeLimits.max.rows, dims.rows),
      }
    : null;
}
export function fitTerminal(state) {
  const size = fittedSize(state.addon);
  if (!size) return;
  const restoreScroll = state.scroll.capture();
  state.term.resize(size.cols, size.rows);
  restoreScroll();
}
function repaintTerminals() {
  const terms = [
    ...[...terminalSessions.values()]
      .filter((state) => state.ready && !state.exited)
      .map((state) => state.term),
    dock.term,
  ].filter(Boolean);
  for (const term of terms) {
    const { cols, rows } = term;
    term.resize(Math.max(terminalSizeLimits.min.cols, cols - 1), rows);
    requestAnimationFrame(() => term.resize(cols, rows));
  }
}
const watchScale = () =>
  matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener(
    "change",
    () => {
      setTimeout(repaintTerminals, 800);
      watchScale();
    },
    { once: true },
  );
watchScale();
export function fit() {
  clearTimeout(fitTimer);
  fitTimer = setTimeout(() => {
    const state = terminalSessions.get(selected);
    if (state?.ready) fitTerminal(state);
  }, 300);
}
export async function writeTerminalOutput(state, d, restoring) {
  const restoreScroll = state.scroll.capture();
  if (d.truncated) {
    state.term.reset();
    state.term.write(t("\r\n[이전 출력 일부 생략]\r\n"));
    state.redraw = true;
  }
  if (restoring) state.term.resize(d.cols, d.rows);
  if (d.data) {
    state.outputWrite = new Promise((resolve) =>
      state.term.write(
        Uint8Array.from(atob(d.data), (c) => c.charCodeAt(0)),
        () => {
          state.cursor = d.cursor;
          resolve();
        },
      ),
    );
    await state.outputWrite;
  } else state.cursor = d.cursor;
  if (d.truncated) state.scroll.bottom();
  else restoreScroll();
}
export async function output(state, g, signal) {
  const receive = async (cursor) => {
    try {
      return await window.jipsa.output(state.runtimeId || state.sid, cursor);
    } catch (error) {
      return { error };
    }
  };
  state.step = "write";
  await state.outputWrite;
  if (g !== generation || signal.aborted) return;
  state.step = "output";
  let pending = receive(state.cursor);
  while (g === generation && !signal.aborted) {
    try {
      const result = await pending;
      if (g !== generation || signal.aborted) return;
      if (result.error) throw result.error;
      if (!result.ok) {
        state.ready = false;
        state.host.style.visibility = "visible";
        showClosedTerminal(state.sid);
        $("terminal-status").textContent = t(
          "종료됨 · 대화 열기를 눌러 다시 여세요.",
        );
        return;
      }
      const d = result.data,
        finished = d.exited && d.cursor === d.end;
      state.exited = d.exited;
      if (state.restoreEnd === null) state.restoreEnd = d.end;
      pending = finished ? null : receive(d.cursor);
      if (!state.ready)
        $("terminal-status").textContent = t("대화 기록 복원 중");
      await writeTerminalOutput(state, d, !state.ready);
      if (g !== generation || signal.aborted) return;
      if (!state.ready && d.cursor >= state.restoreEnd) {
        markTerminalReady(state);
        fitTerminal(state);
        state.term.scrollToBottom();
        state.host.style.visibility = "visible";
      }
      if (state.ready && state.redraw) {
        state.redraw = false;
        state.term.resize(state.term.cols, state.term.rows - 1);
        setTimeout(() => fitTerminal(state), 400);
      }
      updateTerminalBottom();
      showTerminalStatus(state);
      if (finished) {
        $("attachment-status").textContent = "";
        state.host.style.visibility = "hidden";
        return showClosedTerminal(state.sid);
      }
    } catch (e) {
      if (g !== generation || signal.aborted) return;
      $("terminal-status").textContent = t("연결 확인 중");
      await new Promise((resolve) => setTimeout(resolve, 1000));
      if (g !== generation || signal.aborted) return;
      pending = receive(state.cursor);
    }
  }
}

function refuseImages(e) {
  $("attachment-status").textContent = "";
  error(e);
  hideAlertSoon();
}
function attachImages(files) {
  const state = terminalSessions.get(selected),
    g = generation;
  if (!state?.ready || state.exited) {
    refuseImages(t("실행 중인 대화의 입력란에서 이미지를 첨부하세요."));
    return;
  }
  const images = Array.from(files);
  if (images.some((f) => f.size > imageMaxBytes)) {
    refuseImages(t(imageSizeHint));
    return;
  }
  state.inputQueue = state.inputQueue
    .then(async () => {
      if (!images.every(imageFile)) throw Error(t(imageFormatHint));
      const bytes = await Promise.all(
        images.map(async (file) => new Uint8Array(await file.arrayBuffer())),
      );
      if (bytes.some((b) => !imageType(b))) throw Error(t(imageFormatHint));
      for (const [i, file] of images.entries()) {
        if (g === generation)
          $("attachment-status").textContent = t("이미지를 준비하고 있습니다…");
        const result = await window.jipsa.image(state.sid, bytes[i]);
        await rpc("input", {
          session: state.sid,
          terminal_id: state.runtimeId,
          text: bracketedPaste(result.path),
        });
        if (g === generation) {
          $("attachment-status").textContent =
            (file.name || t("스크린샷")) +
            t(" · 입력란에 전달했습니다. Enter로 전송하세요.");
          state.term.scrollToBottom();
          state.term.blur();
          window.jipsa
            .refocus()
            .catch(() => {})
            .finally(() => state.term.focus());
        }
      }
    })
    .catch((e) => {
      if (g === generation) refuseImages(e);
    });
}
$("terminal-area").addEventListener(
  "paste",
  (event) => {
    const files = Array.from(event.clipboardData?.files || []);
    if (
      !files.length ||
      !files.every(pictureFile) ||
      event.target.closest?.(".conversation-memo")
    )
      return;
    event.preventDefault();
    event.stopImmediatePropagation();
    attachImages(files);
  },
  true,
);
$("terminal-area").addEventListener("dragover", (event) => {
  if (Array.from(event.dataTransfer.types).includes("Files"))
    event.preventDefault();
});
$("terminal-area").addEventListener("drop", (event) => {
  event.preventDefault();
  event.stopPropagation();
  const files = Array.from(event.dataTransfer.files);
  if (files.length && files.every(pictureFile)) attachImages(files);
  else {
    const state = terminalSessions.get(selected);
    if (!state?.ready || state.exited) return;
    const paths = window.jipsa.filePaths(files);
    sendInput(
      state,
      bracketedPaste(paths.map((path) => JSON.stringify(path)).join(" ")),
    );
    state.term.focus();
  }
});
exposeToScripts(
  { launch, openCenterTab, output, selectSession, sendInput, terminalView },
  {
    centerTabs: () => centerTabs,
    outputController: () => outputController,
    terminal: () => terminal,
    terminalSessions: () => terminalSessions,
  },
);
