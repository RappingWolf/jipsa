import { $, exposeToScripts, listing } from "../common.js";
import { languageText, uiLanguage } from "../i18n.js";
export const stepBoardKinds = {
  read: {
    icon: "📖",
    color: "#8b6cc9",
    what: ["파일", "file"],
    done: ["읽음", "Read"],
    doing: ["읽는 중", "Reading"],
    grouped: true,
  },
  edit: {
    icon: "✏️",
    color: "#4a6fd8",
    what: ["파일", "file"],
    done: ["고침", "Edited"],
    doing: ["고치는 중", "Editing"],
  },
  search: {
    icon: "🔍",
    color: "#2f9c9c",
    what: ["", ""],
    done: ["찾음", "Searched"],
    doing: ["찾는 중", "Searching"],
    grouped: true,
  },
  command: {
    icon: "⚙️",
    color: "#7a5a46",
    what: ["명령", "command"],
    done: ["실행함", "Ran"],
    doing: ["실행 중", "Running"],
    grouped: true,
  },
  web: {
    icon: "🌐",
    color: "#d0743c",
    what: ["웹", "the web"],
    done: ["봄", "Browsed"],
    doing: ["보는 중", "Browsing"],
    grouped: true,
  },
  agent: {
    icon: "🤖",
    color: "#c2549a",
    what: ["일", "work"],
    done: ["맡김", "Delegated"],
    doing: ["맡기는 중", "Delegating"],
  },
  other: {
    icon: "🧩",
    color: "#6b7486",
    what: ["도구", "a tool"],
    done: ["사용함", "Used"],
    doing: ["사용 중", "Using"],
  },
};
export const stepBoardState = {
  session: null,
  agent: null,
  state: null,
  back: null,
  boards: [],
  signature: "",
  index: -1,
  time: null,
  playing: false,
  speed: 10,
  pick: null,
  details: new Map(),
  panel: "",
  last: 0,
  looping: false,
  terminal: null,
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
export function stepBoardDuration(seconds) {
  if (seconds < 1) return languageText("1초 미만", "<1s");
  const s = Math.round(seconds);
  if (s < 60) return languageText(`${s}초`, `${s}s`);
  const m = Math.floor(s / 60),
    r = s % 60;
  if (m < 60)
    return r
      ? languageText(`${m}분 ${r}초`, `${m}m ${r}s`)
      : languageText(`${m}분`, `${m}m`);
  return languageText(
    `${Math.floor(m / 60)}시간 ${m % 60}분`,
    `${Math.floor(m / 60)}h ${m % 60}m`,
  );
}
export const stepBoardBetween = (from, to) =>
  stepBoardDuration(
    to - from < 1 ? to - from : Math.floor(to) - Math.floor(from),
  );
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
export function stepBoardLines(step) {
  if (!step.assignee) return [stepBoardName(step)];
  const named = step.assignee + " · ",
    what = step.note?.startsWith(named)
      ? step.note.slice(named.length)
      : step.prompt?.split("\n")[0];
  return what ? [step.assignee, what] : [step.assignee];
}
export const stepBoardAgentWords = {
  working: ["일하는 중", "working"],
  done: ["끝남", "done"],
  stopped: ["멈춤", "stopped"],
};
export const stepBoardAgentColor = (agent) =>
  agent === "codex" ? "#2a9d8f" : "#e07a5f";
export const stepBoardAgentBusy = (step) =>
  !!step.agent &&
  (step.agent.ended === null
    ? step.agent.state === "working"
    : (stepBoardState.time ?? stepBoardNow()) < step.agent.ended);
export const stepBoardSpan = (step) =>
  step.agent && (step.agent.ended !== null || step.agent.state === "working")
    ? step.agent
    : step;
export const stepBoardFailColor = "#e0574f";
export const stepBoardFailed = (step) => step.ok === false;
export function stepBoardSentence(step, running) {
  const [ko, en] = running
    ? stepBoardKinds[step.kind].doing
    : stepBoardKinds[step.kind].done;
  const name = stepBoardClip(stepBoardName(step), 48);
  if (step.agent)
    return `${name} · 🤖 ${languageText(...stepBoardAgentWords[step.agent.state])}`;
  const failed =
    !running && stepBoardFailed(step)
      ? languageText(" · 실패", " · failed")
      : "";
  return languageText(`${name} ${ko}`, `${en} ${name}`) + failed;
}
export function stepBoardIcon(step, running) {
  if (!running && stepBoardFailed(step)) return "💥";
  if (!running && step.kind === "command") return "✅";
  return stepBoardKinds[step.kind].icon;
}
function stepBoardPlace(step, cwd) {
  if (step.kind === "command") return languageText("⚙️ 명령", "⚙️ Command");
  if (step.kind === "web") return languageText("🌐 웹", "🌐 Web");
  if (step.kind === "other") return languageText("🧩 도구", "🧩 Tool");
  if (step.kind === "agent") return languageText("🤖 맡긴 일", "🤖 Delegated");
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
export function stepBoardStatus(b) {
  if (b.answered !== null) return "done";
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
    b.answered !== null &&
    stepBoardState.state === "waiting"
  );
}

export function stepBoardTiles(b, cwd) {
  const tiles = [{ kind: "start", items: [] }];
  b.steps.forEach((step, i) => {
    const item = { ...step, i, place: stepBoardPlace(step, cwd) };
    const last = tiles.at(-1);
    if (
      last.kind === "step" &&
      step.ended !== null &&
      stepBoardKinds[step.kind].grouped &&
      last.items.every(
        (x) =>
          x.kind === step.kind && x.place === item.place && x.ended !== null,
      )
    )
      last.items.push(item);
    else tiles.push({ kind: "step", items: [item] });
  });
  if (b.answered !== null) tiles.push({ kind: "turn", items: [] });
  return tiles;
}
exposeToScripts({}, { stepBoardState: () => stepBoardState });
