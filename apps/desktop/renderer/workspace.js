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
  setListing,
  setSelected,
} from "./common.js";
import {
  agentName,
  agentOptions,
  sessionTitle,
} from "./conversations/names.js";
import { mountConversationStop } from "./conversations/stop/index.mjs";
import { dock, dockDrop, dockOpenSession } from "./dock.js";
import { activeDocumentWork } from "./documents/index.js";
import { configureSessionHandoff, handoffSessionInput } from "./handoff.js";
import { languageText, t, uiLanguage } from "./i18n.js";
import { stepBoardKinds } from "./step-board/model.js";
import {
  drawMacroKeyboard,
  insertMacroText,
  macroDestination,
} from "./macros/index.js";
import {
  navigationAttach,
  navigationBusy,
  navigationMenu,
  navigationOrder,
  navigationStored,
  orderedSessions,
  sessionNavigationGroup,
  toggleStored,
} from "./navigation.js";
import {
  agents,
  defaultAgent,
  firstLaunchFailed,
  startedBefore,
} from "./packages/agents/shared.js";
import {
  conversationTitleMaxLength,
  sessionMarkBadges,
  sessionMarkNames,
  sessionMarks,
} from "./packages/conversations/shared.js";
import { defaultTerminalSize } from "./packages/terminal/shared.js";
import { stepBoardShowAgent } from "./step-board/index.js";
import { stepBoardOpen } from "./step-board/pane.js";
import {
  drawCenterTabs,
  launch,
  outputController,
  reconcileTerminals,
  selectSession,
  sendInput,
  terminalError,
  terminalSessions,
} from "./terminal/index.js";
import {
  choosePermission,
  fillPermissions,
  permissionDefault,
  permissionFor,
  permissionKept,
} from "./terminal/permission.js";
import { terminalColors } from "./terminal/appearance.js";
import { glanceShown, glanceTitles } from "./glance.js";
import { openTeammate } from "./terminal/teammates.js";
import {
  drawWorks,
  openContinueWork,
  openLinkWork,
  selectedWork,
} from "./works/index.js";
import {
  chooseSessionWork,
  firstPromptEdited,
} from "./conversations/first-message.js";
import { ago, date, elapsed, shortTime } from "./time.js";
export let defaultCwd, homeDirectory;
let agentModels = {},
  agentPicked = false;
export let current = null,
  generation = 0;
let signature = "";
setSelected(localStorage.getItem("jipsa.session"));
export function rememberSession(id) {
  setSelected(id);
  if (id) localStorage.setItem("jipsa.session", id);
  else localStorage.removeItem("jipsa.session");
}
export function clearSelection() {
  outputController?.abort();
  ++generation;
  rememberSession(null);
  current = null;
  localStorage.removeItem("jipsa.terminal");
  $("terminal").hidden = true;
  $("terminal-closed").hidden = true;
  $("welcome").hidden = false;
}
export function nextGeneration() {
  return ++generation;
}
export let refreshPromise = null;
export async function refresh() {
  if (refreshPromise) {
    await refreshPromise;
    return refresh();
  }
  refreshPromise = refreshNow();
  try {
    await refreshPromise;
  } finally {
    refreshPromise = null;
  }
}
export async function latestSession(id) {
  await refresh();
  return listing.sessions.find((session) => session.id === id);
}
export function refreshAndDraw() {
  signature = "";
  return refresh();
}
export async function refreshNow() {
  const g = generation;
  try {
    const next = await rpc("list");
    if (g !== generation) return;
    reconcileTerminals(next.sessions);
    setListing(next);
    startContinued(next);
    if (selected && !listing.sessions.some((s) => s.id === selected))
      rememberSession(null);
    current = selected
      ? { session: listing.sessions.find((s) => s.id === selected) }
      : null;
    const nextSignature = JSON.stringify({
      listing,
      selected,
      recent: recentSessions().recent.map((s) => [s.id, ago(s.last_used_at)]),
    });
    if (signature !== nextSignature && !navigationBusy()) {
      signature = nextSignature;
      draw();
    }
  } catch (e) {
    terminalError(e, g);
  }
}
const startRequests = new Set(),
  failedContinues = new Set(
    JSON.parse(localStorage.getItem("jipsa.continue.failed") ?? "[]"),
  );
function startContinued({ moves, sessions }) {
  for (const move of moves) {
    const s = sessions.find((item) => item.id === move.continued_as);
    if (
      !s ||
      s.launched_at ||
      s.runtime === "running" ||
      startRequests.has(s.id) ||
      failedContinues.has(s.id)
    )
      continue;
    startRequests.add(s.id);
    const size = terminalSessions.get(selected)?.term ?? defaultTerminalSize,
      work = listing.works.find((w) => w.id === s.work_id)?.title ?? "";
    rpc("launch", {
      session: s.id,
      cols: size.cols,
      rows: size.rows,
      permission: permissionKept(s) || null,
      colors: terminalColors(),
    })
      .then(() => {
        notice(
          uiLanguage === "en"
            ? `Started the conversation that continues in ${work}`
            : `${work} 업무에서 이어 갈 대화를 시작했습니다`,
          { label: t("열기"), run: () => selectSession(s.id).catch(error) },
        );
        return refresh();
      })
      .catch((e) => {
        failedContinues.add(s.id);
        localStorage.setItem(
          "jipsa.continue.failed",
          JSON.stringify([...failedContinues]),
        );
        error(e);
      });
  }
}
const recentKey = "jipsa.recent.span",
  recentSpans = [
    ["1", "1시간"],
    ["3", "3시간"],
    ["8", "8시간"],
    ["day", "오늘"],
  ];
function recentSessions() {
  const saved = localStorage.getItem(recentKey),
    span = recentSpans.some(([key]) => key === saved) ? saved : "1",
    since =
      span === "day"
        ? new Date().setHours(0, 0, 0, 0) / 1000
        : Date.now() / 1000 - Number(span) * 3600,
    recent = listedSessions()
      .filter((s) => (s.last_used_at ?? 0) >= since)
      .sort((a, b) => b.last_used_at - a.last_used_at);
  return { span, recent };
}
function drawRecent() {
  const { span, recent } = recentSessions(),
    spans = element("div", undefined, "recent-spans");
  spans.append(
    ...recentSpans.map(([key, name]) =>
      button(
        t(name),
        () => {
          localStorage.setItem(recentKey, key);
          drawRecent();
        },
        "recent-span" + (key === span ? " on" : ""),
      ),
    ),
  );
  $("recent-sessions-count").textContent = String(recent.length);
  $("recent-sessions-list").replaceChildren(
    spans,
    ...(recent.length
      ? recent.map((s) => {
          const work = listing.works?.find((w) => w.id === s.work_id),
            title = element("span", undefined, "session-title-line"),
            row = button(
              "",
              () =>
                dock.open.includes(s.id)
                  ? dockOpenSession(s.id)
                  : openSession(s.id),
              "item recent-item",
            );
          title.append(
            element("span", undefined, "status-dot " + sessionState(s)),
            element("span", sessionTitle(s), "session-name"),
          );
          row.append(
            title,
            element(
              "small",
              [work?.title, ago(s.last_used_at)].filter(Boolean).join(" · "),
            ),
          );
          return row;
        })
      : [element("p", t("이 기간에 쓴 대화가 없습니다"), "muted")]),
  );
}
export function draw() {
  if (navigationBusy()) return;
  drawRecent();
  drawWorks();
  drawCenterTabs();
  drawMacroKeyboard();
  $("sessions").replaceChildren();
  for (const session of orderedSessions(
    listedSessions().filter((s) => !s.hidden && !s.work_id),
  ))
    $("sessions").append(sessionButton(session));
  if (!listing.sessions.length)
    $("sessions").append(
      element("p", t("새 대화를 시작하면 여기에 표시됩니다."), "muted"),
    );
  appendHiddenSessions($("sessions"), "", t("업무 없는 대화"));
  const s = current?.session;
  if (s?.runtime_error) error(s.runtime_error);
  const linkedWork = listing.works?.find((w) => w.id === s?.work_id),
    board =
      selectedWork && selectedWork !== s?.work_id
        ? listing.works?.find((w) => w.id === selectedWork)
        : null,
    glance = glanceShown(),
    shown = board || glance ? null : s;
  $("agent-label").textContent = glance
    ? t(glanceTitles[glance])
    : board
      ? t("업무 보드")
      : s
        ? sessionTitle(s)
        : t("대화를 선택하세요");
  $("conversation-work").textContent =
    !glance && (board || linkedWork) ? (board || linkedWork).title + " › " : "";
  $("conversation-activity").textContent = !shown
    ? ""
    : agentName(shown.agent) +
      " · " +
      (shown.runtime === "running" ? activityText(shown.activity) : t("꺼짐"));
  $("strip-title").textContent =
    $("conversation-work").textContent + $("agent-label").textContent;
  $("strip-activity").textContent = $("conversation-activity").textContent;
  $("conversation-make-work").hidden = !shown || !!shown.work_id;
  $("conversation-task-board").disabled = !linkedWork && !selectedWork;
  $("conversation-task-board").setAttribute(
    "aria-pressed",
    String(!!selectedWork),
  );
  $("location").textContent =
    (shown?.cwd || "") + (shown && linkedWork ? " · " + linkedWork.title : "");
  $("rename-session").disabled = !shown;
  $("conversation-continue").disabled = !shown;
  $("conversation-attach").disabled = !activeDocumentWork();
  $("resume").disabled = !shown || shown.runtime === "running";
  $("resume").textContent =
    shown && startedBefore(shown) ? t("기존 세션 재개") : t("대화 실행");
  $("stop").disabled = $("force-stop").disabled = shown?.runtime !== "running";
  $("terminal-closed-text").textContent = closedText(s);
}
export function closedText(s) {
  return t(
    s && firstLaunchFailed(s)
      ? "처음 실행이 끝나지 않았습니다. 다시 열면 처음부터 시작합니다."
      : "이 대화는 지금 꺼져 있습니다.",
  );
}
export function showClosedTerminal(sid) {
  const s = listing.sessions.find((item) => item.id === sid);
  $("terminal-closed-text").textContent = closedText(s);
  $("terminal-permission-field").hidden = !agents[s?.agent]?.cli;
  fillPermissions($("terminal-permission"), s?.agent, permissionFor(s), t);
  $("terminal-closed").hidden = false;
}
$("terminal-open").onclick = () => launch().catch(error);
$("terminal-permission").onchange = () =>
  choosePermission(current?.session, $("terminal-permission").value);
$("conversation-make-work").onclick = () => openLinkWork(current.session, true);
const expandedHiddenSessions = new Set();
export function appendHiddenSessions(host, workId, label) {
  const hidden = listedSessions().filter(
    (s) => s.hidden && (s.work_id || "") === workId,
  );
  if (!hidden.length) return;
  const group = element("details", undefined, "hidden-sessions");
  group.dataset.work = workId;
  group.open =
    expandedHiddenSessions.has(workId) || hidden.some((s) => s.id === selected);
  group.ontoggle = () => {
    if (group.open) expandedHiddenSessions.add(workId);
    else expandedHiddenSessions.delete(workId);
  };
  const summary = element("summary", t("숨긴 대화") + " · " + hidden.length);
  summary.setAttribute("aria-label", label + " · " + summary.textContent);
  group.append(summary, ...orderedSessions(hidden).map(sessionButton));
  host.append(group);
}
function activityText(activity) {
  if (!activity) return t("실행 중");
  if (activity.state === "waiting") return t("내 차례");
  const step = activity.step;
  if (!step || step.ended !== null) return t("생각하는 중");
  if (step.kind === "agent") return t("맡긴 일 기다리는 중");
  const name = step.path ? step.path.split(/[\\/]/).pop() : step.title;
  const short = name.length > 24 ? name.slice(0, 23) + "…" : name;
  const verb = languageText(...stepBoardKinds[step.kind].doing);
  return uiLanguage === "ko" ? short + " " + verb : verb + " " + short;
}
setInterval(() => {
  for (const node of document.querySelectorAll("[data-since]"))
    node.textContent = elapsed(Number(node.dataset.since));
}, 1000);
export function listedSessions() {
  return listing.sessions.filter((s) => agents[s.agent].cli);
}
const sessionState = (s) =>
  s.runtime !== "running"
    ? "off"
    : s.activity?.state === "waiting"
      ? "turn"
      : "work";
export function sessionButton(s) {
  const running = s.runtime === "running";
  const state = sessionState(s);
  const b = button(
    "",
    () =>
      dock.open.includes(s.id) ? dockOpenSession(s.id) : openSession(s.id),
    "item" + (s.id === selected && !selectedWork ? " selected" : ""),
  );
  const dot = element("span", undefined, "status-dot " + state);
  if (state === "work")
    queueMicrotask(() => {
      for (const animation of dot.getAnimations()) animation.startTime = 0;
    });
  const title = element("span", undefined, "session-title-line");
  title.append(dot, element("span", sessionTitle(s), "session-name"));
  b.append(title);
  const time = s.last_used_at || s.launched_at || s.created;
  const label = s.last_used_at
    ? "최근 사용"
    : s.launched_at
      ? "최초 실행"
      : "생성";
  b.title =
    s.cwd +
    " · " +
    date(s.created) +
    "\n" +
    (s.last_used_at
      ? t("Jipsa에서 시작하거나 입력한 시각") + ": " + date(time)
      : t("최근 사용 기록 없음") + " · " + t(label) + ": " + date(time));
  const line = element(
    "small",
    running ? activityText(s.activity) : shortTime(time),
    state === "turn" ? "turn" : undefined,
  );
  if (running && s.activity) {
    const since = element("span", elapsed(s.activity.since));
    since.dataset.since = s.activity.since;
    line.append(" · ", since);
  }
  line.append(" · " + agentName(s.agent));
  b.append(line);
  if (sessionMarkBadges[s.mark])
    b.append(
      element("span", t(sessionMarkBadges[s.mark]), "session-badge " + s.mark),
    );
  const row = element("div", undefined, "session-row");
  row.dataset.session = s.id;
  row.dataset.mark = s.mark || "normal";
  const { menu, more } = navigationMenu(
    t("대화 메뉴") + " · " + sessionTitle(s),
  );
  menu.id = "session-menu-" + s.id;
  more.classList.add("session-more");
  const hide = button(
    t(s.hidden ? "목록에 다시 표시" : "목록에서 숨기기"),
    async () => {
      menu.hidePopover();
      await rpc("hide_session", { session: s.id, hidden: !s.hidden });
      if (!s.hidden && selected === s.id) clearSelection();
      await refresh();
    },
  );
  hide.disabled = running && !s.hidden;
  if (hide.disabled) hide.title = t("대화를 종료한 뒤 숨길 수 있습니다");
  hide.setAttribute("role", "menuitem");
  const links = s.work_id
    ? [
        button(t("다른 업무로 옮기기…"), () => {
          menu.hidePopover();
          openLinkWork(s);
        }),
        ...(agents[s.agent].cli
          ? [
              button(t("다른 업무로 이어 가기…"), () => {
                menu.hidePopover();
                openContinueWork(s).catch(error);
              }),
            ]
          : []),
        button(t("업무에서 빼기"), async () => {
          menu.hidePopover();
          await rpc("move_session_work", {
            session: s.id,
            session_version: s.version,
            work_id: null,
          });
          await refresh();
          if (running) {
            await selectSession(s.id);
            await insertMacroText(
              macroDestination(null),
              t(
                "이 대화는 업무에서 빠졌습니다. 이제 그 업무의 보드와 문서는 쓸 수 없습니다.",
              ),
            ).catch(error);
          }
        }),
      ]
    : [
        button(t("업무에 연결"), () => {
          menu.hidePopover();
          openLinkWork(s);
        }),
      ];
  const remove = button(t("대화 지우기…"), async () => {
    menu.hidePopover();
    if (
      !confirm(
        t("이 대화를 지울까요?") +
          "\n" +
          sessionTitle(s) +
          "\n\n" +
          t(
            "Jipsa에 있는 이 대화의 기록·붙인 메모·알림이 지워지고 되돌릴 수 없습니다. Claude·Codex가 자기 폴더에 둔 대화 파일은 그대로 남습니다.",
          ),
      )
    )
      return;
    await rpc("session_delete", { session: s.id });
    const here = selected === s.id;
    if (here) clearSelection();
    await refresh();
    const next =
      here &&
      s.work_id &&
      listedSessions().find((o) => o.work_id === s.work_id && !o.hidden);
    if (next) await selectSession(next.id);
  });
  remove.disabled = running;
  if (running) remove.title = t("대화를 종료한 뒤 지울 수 있습니다");
  const end = button(t("대화 종료"), async () => {
    menu.hidePopover();
    await endConversation(s);
  });
  end.disabled = !running;
  const copyId = button(t("대화 ID 복사"), () => {
    menu.hidePopover();
    navigator.clipboard
      .writeText(s.provider_session_id)
      .then(() => notice(t("대화 ID를 복사했습니다")))
      .catch(error);
  });
  copyId.hidden = !s.provider_session_id;
  for (const link of [...links, copyId, end, remove])
    link.setAttribute("role", "menuitem");
  menu.append(...links);
  menu.append(end, hide, remove, copyId);
  menu.append(element("hr"));
  for (const mark of sessionMarks) {
    const option = button(t(sessionMarkNames[mark]), async () => {
      menu.hidePopover();
      await rpc("mark_session", { session: s.id, mark });
      await refresh();
    });
    option.dataset.mark = mark;
    option.setAttribute("role", "menuitemradio");
    option.setAttribute("aria-checked", String((s.mark || "normal") === mark));
    menu.append(option);
  }
  row.append(b, more, menu);
  if (running && s.activity?.agents) row.append(sessionAgents(s));
  const key = sessionNavigationGroup(s);
  navigationAttach(row, menu, {
    key,
    id: s.id,
    ids: navigationOrder(
      listedSessions().filter((item) => sessionNavigationGroup(item) === key),
      key,
    ).map((item) => item.id),
    out: dockDrop(s),
  });
  return row;
}
const teammateViews = new Set();
async function openSession(id) {
  if (id !== selected || !teammateViews.delete(id)) return selectSession(id);
  const state = terminalSessions.get(id);
  if (
    state?.ready &&
    (await openTeammate(state.term, (data) => sendInput(state, data), "main"))
  )
    state.term.focus();
}
function sessionAgents(s) {
  const list = element("div", undefined, "session-agents");
  const row = (agent) => {
    const working = agent.state === "working",
      resting = agent.state === "done" && agent.teammate;
    const item = button(
      "",
      async () => {
        await selectSession(s.id);
        const state = terminalSessions.get(s.id),
          name = agent.name.split(" · ")[0];
        if (
          state?.ready &&
          (await openTeammate(
            state.term,
            (data) => sendInput(state, data),
            name,
          ))
        ) {
          teammateViews.add(s.id);
          state.term.focus();
          return;
        }
        stepBoardOpen();
        stepBoardShowAgent(agent);
      },
      "session-agent " + agent.state,
    );
    item.title = agent.name;
    const time = element(
      "small",
      working ? elapsed(agent.started) : resting ? t("쉼") : t("끝남"),
    );
    if (working) time.dataset.since = agent.started;
    item.append(
      working
        ? element("span", undefined, "status-dot work")
        : element("span", resting ? "◯" : "✓", "agent-done"),
      element("span", agent.name, "agent-name"),
      ...(agent.model
        ? [
            element(
              "small",
              [agent.model, agent.effort].filter(Boolean).join(" · "),
              "agent-model",
            ),
          ]
        : []),
      time,
    );
    return item;
  };
  const shown = (agent) =>
      agent.state === "working" || (agent.state === "done" && agent.teammate),
    done = s.activity.agents.filter((agent) => !shown(agent));
  list.append(...s.activity.agents.filter(shown).map(row));
  if (done.length) {
    const open = navigationStored("jipsa.agents.expanded").includes(s.id);
    const fold = button(
      t("끝난 서브에이전트") + " " + done.length,
      () => {
        toggleStored("jipsa.agents.expanded", s.id);
        draw();
      },
      "fold session-agents-fold",
    );
    fold.setAttribute("aria-expanded", String(open));
    list.append(fold, ...(open ? done.map(row) : []));
  }
  return list;
}
export function openNew(workId = "", place = "center") {
  configureSessionHandoff(null);
  agentPicked = false;
  $("new-form").elements["new-place"].value = place;
  chooseSessionWork(workId);
  applySessionDefaults(workId);
  $("new-session-title").value = "";
  $("new-dialog").showModal();
  window.jipsa
    .bootstrap()
    .then((boot) => {
      agentModels = boot.agentModels;
      updateModels($("model").value, $("effort").value);
    })
    .catch(error);
}
export function setSessionDefaults(cwd, models, home) {
  defaultCwd = cwd;
  homeDirectory = home;
  agentModels = models;
  $("cwd").value = cwd;
  updateModels();
}
export function recentConversation(workId) {
  const latest = listing.sessions
    .filter((s) => agents[s.agent].cli)
    .sort((a, b) => b.updated_at - a.updated_at);
  return (
    latest.find((s) =>
      workId ? s.work_id === workId : s.id === current?.session?.id,
    ) || latest[0]
  );
}
export function startFolder(workId) {
  return recentConversation(workId)?.cwd || defaultCwd || "";
}
export function applySessionDefaults(workId) {
  const recent = recentConversation(workId);
  $("cwd").value = startFolder(workId);
  const before = $("agent").value;
  if (!agentPicked) $("agent").value = recent?.agent || defaultAgent;
  updateModels(recent?.model, recent?.effort);
  if ($("agent").value !== before) newPermission();
}
export function updateModels(model = "", effort = "") {
  $("model").replaceChildren(new Option(t("CLI 설정 따름"), ""));
  for (const item of agentModels[$("agent").value] || [])
    $("model").add(new Option(item.label, item.id));
  if ([...$("model").options].some((o) => o.value === model))
    $("model").value = model;
  updateEfforts(effort);
}
function updateEfforts(effort = "") {
  const model = (agentModels[$("agent").value] || []).find(
    (m) => m.id === $("model").value,
  );
  $("effort").replaceChildren(new Option(t("CLI 설정 따름"), ""));
  for (const value of model?.efforts || [])
    $("effort").add(new Option(value, value));
  $("effort").disabled = !model?.efforts.length;
  if ([...$("effort").options].some((o) => o.value === effort))
    $("effort").value = effort;
}
$("new-session-title").placeholder = t("비워 두면 자동으로 붙습니다");
$("new-session-title").maxLength = $("session-title").maxLength =
  conversationTitleMaxLength;
$("agent").replaceChildren(...agentOptions());
$("agent").onchange = () => {
  agentPicked = true;
  updateModels();
};
const newPermission = () =>
  fillPermissions(
    $("permission"),
    $("agent").value,
    permissionDefault($("agent").value),
    t,
  );
$("agent").addEventListener("change", newPermission);
$("new-dialog").addEventListener("toggle", newPermission);
newPermission();
$("model").onchange = () => updateEfforts();
$("choose-directory").onclick = async () => {
  try {
    const path = await window.jipsa.chooseDirectory($("cwd").value);
    if (path) $("cwd").value = path;
  } catch (e) {
    error(e);
  }
};
export let sessionSubmitting = false;
export function canCloseNewConversation() {
  return (
    !sessionSubmitting &&
    (!firstPromptEdited || confirm(t("수정한 첫 메시지를 버리고 닫을까요?")))
  );
}
$("new-dialog").addEventListener("cancel", (event) => {
  if (!canCloseNewConversation()) event.preventDefault();
});
$("new-form").onsubmit = async (event) => {
  event.preventDefault();
  if (sessionSubmitting) return;
  sessionSubmitting = true;
  const controls = [
    ...$("new-form").querySelectorAll("input,select,textarea,button"),
  ].map((control) => [control, control.disabled]);
  for (const [control] of controls) control.disabled = true;
  try {
    const result = await rpc("session", {
      agent: $("agent").value,
      cwd: $("cwd").value,
      model: $("model").value || null,
      effort: $("effort").value || null,
      title: $("new-session-title").value.trim() || undefined,
      work_id: $("session-work").value || null,
      ...handoffSessionInput(),
      ...(!$("prompt-label").hidden
        ? { first_message: $("work-prompt").value }
        : {}),
    });
    $("new-dialog").close();
    choosePermission(result.session, $("permission").value);
    if (
      $("new-form").elements["new-place"].value === "side" &&
      (result.session.work_id || null) === activeDocumentWork()
    ) {
      await refresh();
      await dockOpenSession(result.session.id, true);
    } else {
      await selectSession(result.session.id);
      await launch();
    }
  } catch (e) {
    error(e);
  } finally {
    sessionSubmitting = false;
    for (const [control, disabled] of controls) control.disabled = disabled;
  }
};
let finishNotice = null;
export const endConversation = mountConversationStop({
  view: {
    stop: $("stop"),
    forceStop: $("force-stop"),
    status: $("attachment-status"),
  },
  current: () => current?.session ?? null,
  ask,
  notify: (session, message) => notice(sessionTitle(session) + " · " + message),
  rpc,
  t,
  refresh,
  error,
});
export function ask(message) {
  if (finishNotice) finishNotice(false);
  showNotice(message);
  $("confirm-notice").hidden = false;
  return new Promise((resolve) => {
    finishNotice = resolve;
  });
}
$("confirm-notice").onclick = () => {
  const done = finishNotice;
  finishNotice = null;
  $("notice-dialog").close();
  if (done) done(true);
};
$("notice-dialog").addEventListener("close", () => {
  if (finishNotice) {
    finishNotice(false);
    finishNotice = null;
  }
});
function showNotice(message) {
  $("confirm-notice").hidden = true;
  $("notice-text").textContent = message;
  $("notice-dialog").showModal();
}
$("close-notice").onclick = () => $("notice-dialog").close();
exposeToScripts(
  { draw, openNew, refresh },
  {
    current: () => current,
    generation: () => generation,
    refreshPromise: () => refreshPromise,
    sessionSubmitting: () => sessionSubmitting,
  },
);
