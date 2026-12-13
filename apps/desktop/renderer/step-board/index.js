import { $, element, error, rpc, selected } from "../common.js";
import { sessionTitle } from "../conversations/names.js";
import { languageText, t } from "../i18n.js";
import {
  stepBoardAt,
  stepBoardCurrent,
  stepBoardEnd,
  stepBoardSession,
  stepBoardState,
  stepBoardTime,
  stepBoardVisible,
} from "./model.js";
import { stepBoardNotes, stepBoardNotesLoad, stepBoardPop } from "./notes.js";
import {
  stepBoardChips,
  stepBoardPanel,
  stepBoardPicked,
  stepBoardStrip,
} from "./panel.js";
import { stepBoardView } from "./view.js";
let pendingSeek = null;
export async function stepBoardSeek(at) {
  if (!Number.isFinite(at) || at < 0) return;
  pendingSeek = at;
  if (stepBoardState.agent) {
    stepBoardState.agent = null;
    stepBoardState.signature = "";
    stepBoardState.boards = [];
  }
  await stepBoardRefresh();
}
function applySeek() {
  if (pendingSeek === null || !stepBoardState.boards.length) return;
  const at = pendingSeek;
  pendingSeek = null;
  const index = stepBoardAt(stepBoardState.boards, at);
  const board = stepBoardState.boards[index];
  Object.assign(stepBoardState, {
    index,
    time: Math.max(board.asked, Math.min(at, stepBoardEnd(board))),
    playing: false,
    pick: null,
    panel: "",
  });
  stepBoardView.reset();
}
export function stepBoardDraw() {
  const b = stepBoardCurrent(),
    session = stepBoardSession();
  $("step-board-title").textContent = session
    ? `${t("기보")} · ${sessionTitle(session)}${stepBoardState.agent ? ` › 🤖 ${[stepBoardState.agent.name, stepBoardState.agent.model, stepBoardState.agent.effort].filter(Boolean).join(" · ")}` : ""}`
    : t("기보");
  stepBoardChips();
  stepBoardNotes();
  const empty = !b || !session;
  for (const id of ["step-board-svg", "step-board-steps"]) $(id).hidden = empty;
  $("step-board-strip").parentElement.hidden = empty;
  if (empty) {
    $("step-board-detail").replaceChildren(
      element(
        "div",
        session
          ? languageText(
              "아직 이 대화의 기록이 없습니다. 실행 중이면 첫 질문 뒤에 나타납니다.",
              "No transcript for this conversation yet. It appears after the first question.",
            )
          : t("대화를 선택하세요"),
        "muted",
      ),
    );
    stepBoardState.panel = "";
    stepBoardPop(null);
    return;
  }
  renderBoard(b, session, false, 1);
}
function renderBoard(b, session, smooth, dt) {
  const picked = stepBoardPicked();
  const actions =
    picked &&
    !stepBoardState.agent &&
    !stepBoardState.playing &&
    picked.started <= stepBoardTime(b)
      ? picked
      : null;
  stepBoardView.render(
    b,
    session,
    smooth,
    dt,
    actions ? stepBoardState.pick.tile : null,
  );
  stepBoardStrip(b, picked);
  stepBoardPanel(b, picked);
  stepBoardPop(actions);
}
function stepBoardFrame(now) {
  if (!stepBoardVisible()) {
    stepBoardState.looping = false;
    return;
  }
  const dt = Math.min(0.1, (now - stepBoardState.last) / 1000);
  stepBoardState.last = now;
  const b = stepBoardCurrent(),
    session = stepBoardSession();
  if (b && session) {
    if (stepBoardState.playing) {
      stepBoardState.time = Math.min(
        stepBoardEnd(b),
        stepBoardTime(b) + dt * stepBoardState.speed,
      );
      if (stepBoardState.time >= stepBoardEnd(b)) {
        stepBoardState.playing = false;
        stepBoardState.time = null;
      }
    }
    renderBoard(
      b,
      session,
      stepBoardState.playing || stepBoardState.time === null,
      dt,
    );
  }
  requestAnimationFrame(stepBoardFrame);
}
export async function stepBoardRefresh() {
  if (!stepBoardVisible()) return;
  if (stepBoardState.session !== selected) {
    Object.assign(stepBoardState, {
      session: selected,
      agent: null,
      state: null,
      boards: [],
      signature: "",
      index: -1,
      time: null,
      playing: false,
      pick: null,
      panel: "",
    });
    stepBoardState.details.clear();
    stepBoardView.reset();
  }
  if (selected) {
    const sid = selected,
      subagent = stepBoardState.agent?.id;
    const { boards, agent, state } = await rpc("activity_boards", {
      subagent,
    });
    if (
      sid !== selected ||
      stepBoardState.session !== sid ||
      stepBoardState.agent?.id !== subagent
    )
      return;
    stepBoardState.state = state;
    if (agent && stepBoardState.agent)
      stepBoardState.agent = { ...agent, name: stepBoardState.agent.name };
    await stepBoardNotesLoad();
    const signature = JSON.stringify(boards);
    if (signature !== stepBoardState.signature) {
      stepBoardState.signature = signature;
      stepBoardState.boards = boards;
    }
  }
  applySeek();
  stepBoardDraw();
}
export function stepBoardShowAgent(agent) {
  const back =
    agent && !stepBoardState.agent
      ? { index: stepBoardState.index, pick: stepBoardState.pick }
      : stepBoardState.back;
  Object.assign(stepBoardState, {
    agent,
    back,
    boards: [],
    signature: "",
    index: agent ? -1 : (back?.index ?? -1),
    time: null,
    playing: false,
    pick: agent ? null : (back?.pick ?? null),
    panel: "",
  });
  stepBoardState.details.clear();
  stepBoardView.reset();
  stepBoardRefresh().catch(error);
}
export function stepBoardStart() {
  stepBoardState.last = performance.now();
  if (!stepBoardState.looping) {
    stepBoardState.looping = true;
    requestAnimationFrame(stepBoardFrame);
  }
  stepBoardRefresh().catch(error);
}
