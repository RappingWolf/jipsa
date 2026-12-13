import { $, exposeToScripts, listing } from "../common.js";
import { languageText, uiLanguage } from "../i18n.js";
import { duration } from "../time.js";
/** @import { ActivityAgent, ActivityBoard, ActivityStep, ActivitySummary } from "../packages/activity/shared.js" */
/** @typedef {ActivityStep & { i: number, place: string }} BoardItem */
/** @typedef {{kind: "step", items: BoardItem[], started: number, ended: number | null}} StepTile */
/** @typedef {[string, string]} Wording */
/** @type {Record<ActivityStep["kind"], {
 *   band: Wording, what: Wording, done: Wording, doing: Wording,
 *   art: string, icon: string, color: string, codexSource: Record<NonNullable<ActivityBoard["codexFormat"]>, string>,
 *   grouped?: boolean, place?: Wording, claudeFields?: string,
 *   success?: {kind: string, art: string, icon: string, color: string}
 * }>} */
export const stepBoardKinds = {
  read: {
    band: ["파일 읽기", "Read file"],
    art: `<path d="M-13 -8h26v18H-13Z" stroke="#7357b2" fill="#bfa5f1"/>
      <path d="M-12 -10Q-5 -12 0 -8Q5 -12 12 -10V7Q6 5 0 9Q-6 5 -12 7Z M0 -8V9" stroke="#7053ad" fill="#faf8ff"/>
      <path d="M-9 -5l5 1 M-9 -1l5 1 M4 -4l5 -1 M4 0l5 -1" stroke="#9673d5"/>`,
    icon: "📖",
    color: "#8b6cc9",
    what: ["파일", "file"],
    done: ["읽음", "Read"],
    doing: ["읽는 중", "Reading"],
    grouped: true,
    codexSource: {
      transcript: "parsed_cmd: read",
      "app-server": "commandActions: read",
    },
  },
  edit: {
    band: ["파일 수정", "Edit file"],
    art: `<g transform="rotate(42)" stroke="#8b642c" stroke-width="1.2">
      <rect x="-4" y="-14" width="8" height="23" rx="2" fill="#ffc855"/>
      <rect x="-4" y="-14" width="8" height="5" rx="1" fill="#fa9796" stroke="#93544c"/>
      <path d="M-4 -7H4" stroke="#f6f7ff" stroke-width="3"/>
      <path d="M-4 9L0 15L4 9Z" fill="#fff2d1"/>
      <path d="M0 12V15" stroke="#3d4352" stroke-width="2"/>
      <path d="M-1 -4V7" stroke="#fff1bc"/></g>
      <path d="M-2 11H12" stroke="#486eda"/>`,
    icon: "✏️",
    color: "#4a6fd8",
    what: ["파일", "file"],
    done: ["고침", "Edited"],
    doing: ["고치는 중", "Editing"],
    claudeFields: " · structuredPatch",
    codexSource: {
      transcript: "FileChange · unified_diff / content",
      "app-server": "fileChange · changes.diff",
    },
  },
  search: {
    band: ["검색", "Search"],
    art: `<circle cx="-3" cy="-3" r="9" fill="#daf6f5" stroke="#257e83" stroke-width="2"/>
      <path d="M-8 -3Q-8 -8 -3 -8" stroke="white" stroke-width="3"/>
      <path d="M4 4L12 12" stroke="#257e83" stroke-width="4"/>`,
    icon: "🔍",
    color: "#2f9c9c",
    what: ["", ""],
    done: ["찾음", "Searched"],
    doing: ["찾는 중", "Searching"],
    grouped: true,
    codexSource: {
      transcript: "parsed_cmd: search / list_files",
      "app-server": "commandActions: search / listFiles",
    },
  },
  command: {
    band: ["명령 성공", "Success"],
    success: {
      icon: "✅",
      kind: "win",
      color: "#b77917",
      art: `<rect x="-11" y="-11" width="22" height="22" rx="6" fill="#36a467" stroke="#258452"/>
        <path d="M-6 0l4 4l8 -9" stroke="white" stroke-width="2.8"/>`,
    },
    art: `<rect x="-13" y="-10" width="26" height="20" rx="4" fill="#525963" stroke="#353b44"/>
      <path d="M-8 -4l5 4-5 4M0 4h7" stroke="#fff" stroke-width="2"/>`,
    icon: "⚙️",
    color: "#7a5a46",
    what: ["명령", "command"],
    done: ["실행함", "Ran"],
    doing: ["실행 중", "Running"],
    grouped: true,
    place: ["명령", "Command"],
    claudeFields: " · stdout/stderr, is_error",
    codexSource: {
      transcript: "CommandExecution · exit_code, aggregated_output",
      "app-server": "commandExecution · exitCode, aggregatedOutput",
    },
  },
  web: {
    band: ["웹 탐색", "Browse"],
    art: `<g stroke="#377fbb">
      <circle r="12" fill="#ddf4fc"/><ellipse rx="5" ry="12"/>
      <path d="M-12 0H12 M-10 -6Q0 -3 10 -6 M-10 6Q0 3 10 6"/></g>`,
    icon: "🌐",
    color: "#d0743c",
    what: ["웹", "the web"],
    done: ["봄", "Browsed"],
    doing: ["보는 중", "Browsing"],
    grouped: true,
    place: ["웹", "Web"],
    codexSource: { transcript: "web.search", "app-server": "webSearch" },
  },
  agent: {
    band: ["맡긴 일", "Delegated"],
    art: `<g stroke="#905395"><path d="M0 -9V-13 M-13 -2v4 M13 -2v4" stroke-width="2"/>
      <rect x="-11" y="-9" width="22" height="18" rx="5" fill="#fbe4f5"/>
      <path d="M-5 -3v3 M5 -3v3 M-3 4h6" stroke-width="2.5"/></g>`,
    icon: "🤖",
    color: "#c2549a",
    what: ["일", "work"],
    done: ["맡김", "Delegated"],
    doing: ["맡기는 중", "Delegating"],
    place: ["맡긴 일", "Delegated"],
    claudeFields: " · subagents/agent-*.jsonl",
    codexSource: {
      transcript: "CollabAgentToolCall / SubAgentActivity",
      "app-server": "collabAgentToolCall",
    },
  },
  other: {
    band: ["도구 사용", "Tool"],
    art: `<path d="M-11 -9H-4a4 4 0 1 1 8 0h6v6a4 4 0 1 0 0 8v6h-21v-6a4 4 0 1 0 0 -8Z" fill="#e1e8f5" stroke="#667792"/>`,
    icon: "🧩",
    color: "#6b7486",
    what: ["도구", "a tool"],
    done: ["사용함", "Used"],
    doing: ["사용 중", "Using"],
    place: ["도구", "Tool"],
    codexSource: { transcript: "McpToolCall", "app-server": "mcpToolCall" },
  },
};
export const stepBoardState = {
  session: /** @type {string|null} */ (null),
  agent: /** @type {(ActivityAgent & {name:string})|null} */ (null),
  state: /** @type {ActivitySummary["state"] | null} */ (null),
  back: null,
  boards: /** @type {ActivityBoard[]} */ ([]),
  signature: "",
  index: -1,
  time: /** @type {number | null} */ (null),
  playing: false,
  speed: 10,
  pick: null,
  details: new Map(),
  panel: "",
  last: 0,
  looping: false,
};

export function stepBoardSvg(tag, attrs, parent) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const key in attrs) node.setAttribute(key, attrs[key]);
  if (parent) parent.append(node);
  return node;
}
export const stepBoardNow = () => Date.now() / 1000;
export const stepBoardClip = (text, n) =>
  text.length > n ? text.slice(0, n - 1) + "…" : text;
export function stepBoardClock(seconds) {
  return new Date(seconds * 1000).toLocaleTimeString(
    uiLanguage === "ko" ? "ko-KR" : "en-US",
    { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false },
  );
}
export const stepBoardBetween = (from, to) =>
  duration(to - from < 1 ? to - from : Math.floor(to) - Math.floor(from));
/** @param {ActivityStep} step */
export function stepBoardName(step) {
  if (step.note) return step.note;
  if (step.kind === "command")
    return (
      step.title
        .split(/&&|;|\|\|/)
        .map((part) => part.trim())
        .find((part) => part && !/^(cd|export)\b|^\w+=/.test(part)) ||
      step.title
    );
  if (!step.path) return step.title;
  const parts = step.path.split(/[\\/]/);
  const last = parts.at(-1);
  return last.startsWith("index.") && parts.length > 1
    ? parts.slice(-2).join("/")
    : last;
}
/** @param {ActivityStep} step */
export function stepBoardLines(step) {
  if (!step.assignee) return [stepBoardName(step)];
  const named = step.assignee + " · ",
    what = step.note?.startsWith(named)
      ? step.note.slice(named.length)
      : step.prompt?.split("\n")[0];
  return what ? [step.assignee, what] : [step.assignee];
}
/** @satisfies {Record<ActivityAgent["state"], Wording>} */
export const stepBoardAgentWords = {
  working: ["일하는 중", "working"],
  done: ["끝남", "done"],
  stopped: ["멈춤", "stopped"],
};
export const stepBoardAgentColor = (agent) =>
  agent === "codex" ? "#2a9d8f" : "#e07a5f";
/** @param {ActivityStep} step */
export const stepBoardAgentBusy = (step) =>
  !!step.agent &&
  (step.agent.ended === null
    ? step.agent.state === "working"
    : (stepBoardState.time ?? stepBoardNow()) < step.agent.ended);
/** @param {ActivityStep} step */
export const stepBoardSpan = (step) =>
  step.agent && (step.agent.ended !== null || step.agent.state === "working")
    ? step.agent
    : step;
export const stepBoardFailColor = "#e0574f";
/** @param {ActivityStep} step @param {number} at */
export function stepBoardProgress(step, at) {
  if (at < step.started) return "future";
  if (step.ended === null || at < step.ended || stepBoardAgentBusy(step))
    return "run";
  return step.ok === false ? "fail" : "done";
}
/** @param {ActivityStep} step @param {number} at */
export const stepBoardCursor = (step, at) =>
  step.agent ? (stepBoardState.time ?? stepBoardNow()) : at;
/** @param {BoardItem[]} steps @param {number} at */
export function stepBoardGroup(steps, at) {
  const items = steps.filter((item) => item.started <= at);
  const ordered =
    items.length > 1 ? items.toSorted((a, b) => a.started - b.started) : items;
  let status = "done",
    elapsed = 0,
    through = -Infinity;
  for (const item of ordered) {
    const progress = stepBoardProgress(item, at);
    if (progress === "run" || (progress === "fail" && status !== "run"))
      status = progress;
    const span = stepBoardSpan(item);
    const end = Math.min(span.ended ?? Infinity, stepBoardCursor(item, at));
    elapsed += Math.max(0, end - Math.max(through, span.started));
    through = Math.max(through, end);
  }
  return { items, status, elapsed };
}
/** @param {ActivityStep} step */
export function stepBoardSentence(
  step,
  progress = stepBoardProgress(step, Infinity),
) {
  const name = stepBoardClip(stepBoardName(step), 48);
  if (progress === "future")
    return name + languageText(" · 시작 전", " · not started");
  const running = progress === "run";
  const [ko, en] = running
    ? stepBoardKinds[step.kind].doing
    : stepBoardKinds[step.kind].done;
  if (step.agent)
    return `${name} · 🤖 ${languageText(...stepBoardAgentWords[running ? "working" : step.agent.state])}`;
  const failed =
    progress === "fail" ? languageText(" · 실패", " · failed") : "";
  return languageText(`${name} ${ko}`, `${en} ${name}`) + failed;
}
/** @param {ActivityStep} step */
export function stepBoardIcon(
  step,
  progress = stepBoardProgress(step, Infinity),
) {
  if (progress === "fail") return "💥";
  const kind = stepBoardKinds[step.kind];
  return progress === "done" && kind.success ? kind.success.icon : kind.icon;
}
/** @param {ActivityStep} step @param {string} cwd */
function stepBoardPlace(step, cwd) {
  const place = stepBoardKinds[step.kind].place;
  if (place) return languageText(...place);
  const home = cwd.split(/[\\/]/).at(-1) || "/";
  if (!step.path) return "📁 " + home;
  const inside =
    cwd &&
    (step.path.startsWith(cwd + "/") || step.path.startsWith(cwd + "\\"));
  const parts = (inside ? step.path.slice(cwd.length + 1) : step.path)
    .split(/[\\/]/)
    .filter(Boolean);
  if (parts.length < 2) return "📁 " + home;
  return (
    "📁 " +
    (inside || !/^([\\/]|[A-Za-z]:)/.test(step.path) ? parts[0] : parts.at(-2))
  );
}
export const stepBoardSession = () =>
  listing.sessions.find((s) => s.id === stepBoardState.session) || null;
export const stepBoardCurrent = () =>
  stepBoardState.boards[
    stepBoardState.index < 0
      ? stepBoardState.boards.length - 1
      : stepBoardState.index
  ] || null;
export const stepBoardIndex = () =>
  stepBoardState.index < 0
    ? stepBoardState.boards.length - 1
    : stepBoardState.index;
export const stepBoardVisible = () =>
  $("document-split").dataset.pane === "step-board" &&
  $("document-split").dataset.view !== "conversation";
const stepBoardNext = (b) =>
  stepBoardState.boards[stepBoardState.boards.indexOf(b) + 1] || null;
/** @param {ActivityBoard} b @returns {b is ActivityBoard & {answered: number, answer: string}} */
export const stepBoardAnswered = (b) =>
  b.answered !== null && !!b.answer?.trim();
export function stepBoardStatus(b) {
  if (b.answered !== null) return stepBoardAnswered(b) ? "done" : "stopped";
  if (stepBoardNext(b)) return "continued";
  const alive = stepBoardState.agent
    ? stepBoardState.agent.state === "working"
    : stepBoardState.state === "working";
  return alive ? "live" : "stopped";
}
export function stepBoardAt(boards, at) {
  const index = Math.max(
    0,
    boards.findLastIndex((board) => board.asked <= at),
  );
  const answered = boards[index].answered;
  return boards[index + 1] && answered !== null && at > answered
    ? index + 1
    : index;
}
export function stepBoardEnd(b) {
  if (b.answered !== null) return b.answered;
  if (stepBoardNext(b)) return stepBoardNext(b).asked;
  const last = Math.max(b.asked, ...b.steps.map((s) => s.ended ?? s.started));
  return stepBoardStatus(b) === "live" ? Math.max(stepBoardNow(), last) : last;
}
export const stepBoardTime = (b) =>
  stepBoardState.time ??
  (stepBoardStatus(b) === "live" ? stepBoardNow() : stepBoardEnd(b));
export const stepBoardSteps = (n) =>
  languageText(`단계 ${n}개`, `${n} step${n === 1 ? "" : "s"}`);
export const stepBoardEnding = (b) =>
  ({
    continued: languageText(
      " · 다음 질문으로 이어짐",
      " · continued by the next question",
    ),
    stopped: languageText(" · 답 없이 멈춤", " · stopped without an answer"),
  })[stepBoardStatus(b)] || "";
export function stepBoardWaiting(b) {
  return (
    !stepBoardState.agent &&
    b === stepBoardState.boards.at(-1) &&
    stepBoardAnswered(b) &&
    stepBoardState.state === "waiting"
  );
}

/** @param {ActivityBoard} b @param {string} cwd */
export function stepBoardTiles(b, cwd) {
  /** @type {(StepTile | {kind: "start" | "turn", items: []})[]} */
  const tiles = [{ kind: "start", items: [] }];
  b.steps.forEach((step, i) => {
    const item = { ...step, i, place: stepBoardPlace(step, cwd) };
    const last = tiles.at(-1);
    if (
      last?.kind === "step" &&
      step.ended !== null &&
      stepBoardKinds[step.kind].grouped &&
      last.ended !== null &&
      last.items[0].kind === step.kind &&
      last.items[0].place === item.place
    ) {
      last.items.push(item);
      last.started = Math.min(last.started, item.started);
      last.ended = Math.max(last.ended, step.ended);
    } else
      tiles.push({
        kind: "step",
        items: [item],
        started: item.started,
        ended: item.ended,
      });
  });
  if (stepBoardAnswered(b)) tiles.push({ kind: "turn", items: [] });
  return tiles;
}
exposeToScripts({}, { stepBoardState: () => stepBoardState });
