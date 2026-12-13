import { $, button, element, error, exposeToScripts, rpc } from "../common.js";
import { sessionTitle } from "../conversations/names.js";
import { renderDocumentMarkdown } from "../documents/markdown.js";
import { claudeToolKinds } from "../packages/activity/shared.js";
import { languageText } from "../i18n.js";
import { duration } from "../time.js";
import { drawBoardAsk } from "./ask.js";
import { stepBoardBoardSign, stepBoardMark, stepBoardMarked } from "./notes.js";
import { stepBoardDraw, stepBoardShowAgent } from "./index.js";
import {
  stepBoardAgentWords,
  stepBoardAnswered,
  stepBoardBetween,
  stepBoardClip,
  stepBoardClock,
  stepBoardCurrent,
  stepBoardCursor,
  stepBoardEnd,
  stepBoardFailColor,
  stepBoardGroup,
  stepBoardIcon,
  stepBoardIndex,
  stepBoardKinds,
  stepBoardLines,
  stepBoardName,
  stepBoardNow,
  stepBoardProgress,
  stepBoardSentence,
  stepBoardSession,
  stepBoardSpan,
  stepBoardState,
  stepBoardStatus,
  stepBoardSteps,
  stepBoardTiles,
  stepBoardTime,
  stepBoardWaiting,
} from "./model.js";
/** @import { ActivityBoard, ActivityStep } from "../packages/activity/shared.js" */
/** @import { BoardItem } from "./model.js" */
export function stepBoardChips() {
  const host = $("step-board-chips");
  const signature = JSON.stringify([
    stepBoardState.session,
    stepBoardState.agent?.id,
    stepBoardIndex(),
    stepBoardState.boards.map((b) => [
      b.asked,
      b.answered,
      stepBoardStatus(b),
      stepBoardWaiting(b),
      b.question,
      stepBoardBoardSign(b),
    ]),
  ]);
  if (host.dataset.signature === signature) return;
  host.dataset.signature = signature;
  host.replaceChildren();
  if (stepBoardState.agent) {
    const back = button("", () => stepBoardShowAgent(null));
    back.append(
      element("b", languageText("← 메인 기보", "← Main record")),
      element("small", sessionTitle(stepBoardSession())),
    );
    host.append(back);
  }
  stepBoardState.boards.forEach((b, k) => {
    const status = {
      live: languageText("● 진행 중", "● in progress"),
      continued: languageText("↪ 이어짐", "↪ continued"),
      stopped: languageText("■ 멈춤", "■ stopped"),
      done: stepBoardWaiting(b)
        ? languageText("🙋 내 차례", "🙋 my turn")
        : "✓",
    }[stepBoardStatus(b)];
    const chip = button(
      "",
      () => stepBoardGo(k),
      k === stepBoardIndex() ? "selected" : "",
    );
    chip.append(
      element("b", languageText(`${k + 1}판 · `, `Board ${k + 1} · `) + status),
      element(
        "small",
        b.question || languageText("(질문 없음)", "(no question)"),
      ),
    );
    const sign = stepBoardBoardSign(b);
    if (sign.startsWith("★"))
      chip.firstChild.append(element("span", " ★", "step-board-star-mark"));
    for (const color of sign.replace("★", "").split(" ").filter(Boolean)) {
      const piece = element("span", undefined, "step-board-piece");
      piece.dataset.color = color;
      chip.append(piece);
    }
    host.append(chip);
  });
  const chosen = host.querySelector(".selected");
  if (!chosen) host.scrollLeft = host.scrollWidth;
  else {
    const box = host.getBoundingClientRect(),
      chip = chosen.getBoundingClientRect();
    host.scrollLeft += chip.left - box.left - (box.width - chip.width) / 2;
  }
}

export function stepBoardGo(k, i = null) {
  stepBoardState.index = k === stepBoardState.boards.length - 1 ? -1 : k;
  stepBoardState.time = null;
  stepBoardState.playing = false;
  stepBoardState.pick = null;
  if (i !== null) stepBoardSeekStep(i);
  stepBoardDraw();
}
/** @type {ActivityBoard | undefined} */
let stripBoard;
/** @param {ActivityBoard} b */
export function stepBoardStrip(b, picked) {
  const start = b.asked,
    end = stepBoardEnd(b),
    span = Math.max(1, end - start),
    T = stepBoardTime(b);
  const host = $("step-board-segments");
  if (stripBoard !== b) {
    stripBoard = b;
    host.replaceChildren(
      ...b.steps.map((_, i) => button("", () => stepBoardSeekStep(i), "")),
    );
  }
  [...host.children].forEach((seg, i) => {
    const step = b.steps[i],
      left = ((step.started - start) / span) * 100,
      right =
        (((step.ended ?? Math.min(T, stepBoardNow())) - start) / span) * 100;
    const progress = stepBoardProgress(step, T);
    if (seg.dataset.progress !== progress) {
      seg.dataset.progress = progress;
      seg.title = stepBoardSentence(step, progress);
      seg.style.background =
        progress === "fail"
          ? stepBoardFailColor
          : stepBoardKinds[step.kind].color;
    }
    seg.style.left = `${Math.min(99.4, left)}%`;
    seg.style.width = `${Math.max(0.6, right - left)}%`;
    seg.classList.toggle("future", progress === "future");
    seg.classList.toggle("selected", picked?.i === i);
  });
  $("step-board-head").style.left =
    `${Math.min(100, Math.max(0, ((T - start) / span) * 100))}%`;
  $("step-board-axis-start").textContent = stepBoardClock(start);
  $("step-board-axis-span").textContent = stepBoardBetween(start, end);
  $("step-board-axis-end").textContent =
    stepBoardStatus(b) === "live"
      ? languageText("지금", "now")
      : stepBoardClock(end);
  $("step-board-clock").textContent =
    `🕒 ${stepBoardClock(T)} · ${languageText("질문 후", "after question")} ${stepBoardBetween(start, T)}`;
  $("step-board-play").textContent = stepBoardState.playing
    ? languageText("⏸ 멈춤", "⏸ Pause")
    : languageText("▶ 다시 보기", "▶ Replay");
  const live = $("step-board-live");
  live.hidden = stepBoardState.time === null && !stepBoardState.playing;
  live.textContent =
    stepBoardStatus(b) === "live"
      ? languageText("● 실시간으로", "● Go live")
      : languageText("⏭ 끝으로", "⏭ To end");
}
function stepBoardScrub(event) {
  const b = stepBoardCurrent();
  if (!b) return;
  const rect = $("step-board-strip").getBoundingClientRect(),
    k = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
  stepBoardState.time = b.asked + k * (stepBoardEnd(b) - b.asked);
  stepBoardState.playing = false;
}
$("step-board-strip").onpointerdown = (event) => {
  if (event.target.tagName === "BUTTON") return;
  $("step-board-strip").setPointerCapture(event.pointerId);
  stepBoardScrub(event);
};
$("step-board-strip").onpointermove = (event) => {
  if ($("step-board-strip").hasPointerCapture(event.pointerId))
    stepBoardScrub(event);
};
$("step-board-play").onclick = () => {
  const b = stepBoardCurrent();
  if (!b) return;
  if (stepBoardState.playing) {
    stepBoardState.playing = false;
    return;
  }
  if (stepBoardTime(b) >= stepBoardEnd(b) - 0.5) stepBoardState.time = b.asked;
  stepBoardState.time ??= b.asked;
  stepBoardState.playing = true;
};
$("step-board-live").onclick = () => {
  stepBoardState.time = null;
  stepBoardState.playing = false;
};

export function stepBoardPicked() {
  const b = stepBoardCurrent(),
    pick = stepBoardState.pick;
  if (!b || !pick) return null;
  const tile = stepBoardTiles(b, stepBoardSession()?.cwd || "")[pick.tile];
  if (!tile) return null;
  return pick.item !== undefined
    ? tile.items[pick.item]
    : tile.items.length === 1
      ? tile.items[0]
      : null;
}
export function stepBoardPick(pick) {
  stepBoardState.pick = pick;
  stepBoardState.playing = false;
  stepBoardState.panel = "";
}
export function stepBoardSeekStep(i) {
  const b = stepBoardCurrent(),
    tiles = stepBoardTiles(b, stepBoardSession()?.cwd || "");
  const k = tiles.findIndex((tile) => tile.items.some((x) => x.i === i));
  stepBoardPick(
    tiles[k].items.length > 1
      ? { tile: k, item: tiles[k].items.findIndex((x) => x.i === i) }
      : { tile: k },
  );
  const step = b.steps[i];
  if (stepBoardTime(b) < step.started || stepBoardState.time !== null)
    stepBoardState.time = step.ended ?? null;
}
async function stepBoardDetail(step) {
  if (stepBoardState.details.has(step.id))
    return stepBoardState.details.get(step.id);
  stepBoardState.details.set(step.id, undefined);
  try {
    const { detail } = await rpc("activity_detail", {
      step: step.id,
      subagent: stepBoardState.agent?.id,
    });
    stepBoardState.details.set(step.id, detail);
  } catch (e) {
    stepBoardState.details.delete(step.id);
    error(e);
  }
  stepBoardState.panel = "";
}
/** @param {Pick<ActivityStep, "kind">} step */
function stepBoardSource(step) {
  const format = stepBoardCurrent()?.codexFormat;
  if (format) {
    const source = stepBoardKinds[step.kind].codexSource[format];
    return languageText(
      `가져오는 곳: Codex ${format}의 ${source}`,
      `Source: Codex ${format} · ${source}`,
    );
  }
  if (stepBoardSession()?.agent !== "claude")
    return languageText("가져오는 곳: Codex 기록", "Source: Codex");
  const tools =
    Object.keys(claudeToolKinds)
      .filter((tool) => claudeToolKinds[tool] === step.kind)
      .join(" / ") || "tool_use";
  const source = tools + (stepBoardKinds[step.kind].claudeFields ?? "");
  return languageText(
    `가져오는 곳: Claude 기록의 ${source}`,
    `Source: Claude · ${source}`,
  );
}
function stepBoardTimes(cells) {
  const grid = element("div", undefined, "step-board-times");
  for (const [label, value, cls] of cells) {
    const cell = element("div", value, cls || undefined);
    cell.prepend(element("small", label));
    grid.append(cell);
  }
  return grid;
}
function stepBoardBox(label, text, open) {
  const lines = text.split("\n"),
    box = element("div", undefined, "step-board-box");
  box.append(
    element("small", label),
    element("pre", lines.slice(0, 4).join("\n")),
  );
  return open
    ? [
        box,
        button(
          languageText(
            `전체 보기 · ${lines.length}줄`,
            `Show all · ${lines.length} lines`,
          ),
          open,
          "step-board-more",
        ),
      ]
    : [box];
}
/** @param {ActivityBoard} b @param {BoardItem} step @param {number} T */
function stepBoardStepCard(b, step, T) {
  const progress = stepBoardProgress(step, T);
  if (progress === "future") return [];
  const card = [];
  const span = stepBoardSpan(step),
    running = progress === "run",
    failed = progress === "fail",
    [what, whatEn] = stepBoardKinds[step.kind].what,
    [verb, verbEn] = running
      ? stepBoardKinds[step.kind].doing
      : stepBoardKinds[step.kind].done;
  const head = element("div", undefined, "step-board-who");
  const named = element("div");
  named.append(
    element(
      "h4",
      step.assignee
        ? languageText(
            `${step.assignee}에게 맡김`,
            `Handed to ${step.assignee}`,
          )
        : languageText(`${what} ${verb}`.trim(), `${verbEn} ${whatEn}`.trim()),
    ),
  );
  const sub =
    step.kind === "agent"
      ? step.assignee
        ? stepBoardLines(step)[1]
        : stepBoardName(step)
      : step.kind === "command"
        ? step.note
        : step.path || stepBoardName(step);
  if (sub) named.append(element("small", sub));
  const state = step.agent
    ? stepBoardAgentWords[running ? "working" : step.agent.state]
    : running
      ? ["진행 중", "In progress"]
      : failed
        ? ["실패", "Failed"]
        : ["끝남", "Done"];
  head.append(
    element("span", stepBoardIcon(step, progress), "step-board-face"),
    named,
    element(
      "span",
      `${languageText(...state)} · ${stepBoardBetween(span.started, running ? stepBoardCursor(step, T) : span.ended)}${running ? languageText("째", "") : ""}`,
      "step-board-pill " +
        (running
          ? "run"
          : failed
            ? "fail"
            : step.agent?.state === "stopped"
              ? ""
              : "done"),
    ),
  );
  card.push(head);
  const prevEnd = step.i === 0 ? b.asked : b.steps[step.i - 1].ended,
    start = stepBoardClock(step.started),
    thought = prevEnd == null ? "" : stepBoardBetween(prevEnd, step.started),
    before = prevEnd == null ? "" : stepBoardClock(prevEnd);
  card.push(
    element(
      "div",
      (prevEnd == null || prevEnd > step.started
        ? languageText(`${start} 시작`, `Started ${start}`)
        : step.i === 0
          ? languageText(
              `질문 ${before} → 💭 ${thought} 생각 → ${start} 시작`,
              `Asked ${before} → 💭 thought ${thought} → started ${start}`,
            )
          : languageText(
              `앞 단계 끝 ${before} → 💭 ${thought} 생각 → ${start} 시작`,
              `Previous step ended ${before} → 💭 thought ${thought} → started ${start}`,
            )) + (step.agent ? ` · ${stepBoardSteps(step.agent.steps)}` : ""),
      "step-board-meta",
    ),
  );
  const show = (text) => () =>
    stepBoardViewer(step, { text, start: null, total: null, truncated: false });
  if (step.prompt)
    card.push(
      ...stepBoardBox(
        languageText("시킨 일", "Instructions"),
        step.prompt,
        step.prompt.split("\n").length > 4 && show(step.prompt),
      ),
    );
  else if (step.kind === "command")
    card.push(
      ...stepBoardBox(
        languageText("명령", "Command"),
        step.title,
        step.title.split("\n").length > 4 && show(step.title),
      ),
    );
  const detail =
    step.agent || running ? null : stepBoardState.details.get(step.id);
  if (detail === undefined && !stepBoardState.details.has(step.id))
    stepBoardDetail(step);
  if (detail === undefined)
    card.push(
      element("div", languageText("불러오는 중…", "Loading…"), "muted"),
    );
  if (detail && detail.text !== step.prompt) {
    card.push(
      ...stepBoardBox(languageText("결과", "Result"), detail.text, () =>
        stepBoardViewer(step, detail),
      ),
    );
    if (detail.truncated)
      card.push(
        element(
          "div",
          languageText(
            "기록에 잘린 채 남아 있습니다",
            "Truncated in the saved record",
          ),
          "muted",
        ),
      );
  }
  const actions = element("div", undefined, "step-board-actions");
  if (step.agent)
    actions.append(
      button(
        step.assignee
          ? languageText(
              `🤖 ${step.assignee} 기보 보기 →`,
              `🤖 Open ${step.assignee}'s record →`,
            )
          : languageText(
              "🤖 맡긴 일 기보 보기 →",
              "🤖 Open the agent's record →",
            ),
        () => stepBoardShowAgent({ ...step.agent, name: stepBoardName(step) }),
        "step-board-open",
      ),
    );
  const nav = element("span", undefined, "step-board-nav");
  const previous = button(languageText("◀ 이전", "◀ Previous"), () =>
    stepBoardSeekStep(step.i - 1),
  );
  previous.disabled = step.i === 0;
  const next = button(languageText("다음 ▶", "Next ▶"), () =>
    stepBoardSeekStep(step.i + 1),
  );
  next.disabled = step.i + 1 >= b.steps.length;
  nav.append(
    previous,
    button(
      languageText("이 장면 보기", "Show this moment"),
      () => (stepBoardState.time = step.ended ?? null),
    ),
    next,
  );
  actions.append(nav);
  card.push(actions);
  return card;
}
/** @param {ActivityStep} step @param {number} T @param {HTMLButtonElement} entry */
function stepBoardRow(step, T, entry) {
  const progress = stepBoardProgress(step, T);
  const { started, ended } = stepBoardSpan(step);
  const start = stepBoardClock(started);
  const time =
    progress === "future"
      ? start
      : progress === "run"
        ? `${start} · ⏱ ${stepBoardBetween(started, stepBoardCursor(step, T))}${languageText("째", "")}`
        : `${start} → ${stepBoardClock(ended)} · ⏱ ${stepBoardBetween(started, ended)}`;
  entry.append(
    `${stepBoardIcon(step, progress)} ${stepBoardSentence(step, progress)}`,
    element("small", time),
  );
  const li = element("li");
  li.classList.toggle("future", progress === "future");
  li.classList.toggle("bad", progress === "fail");
  li.append(entry);
  return li;
}
/** @param {number} T */
function stepBoardGroupCard(tile, T) {
  const { items, status, elapsed } = stepBoardGroup(tile.items, T);
  const first = items[0];
  if (!first) return [];
  const list = element("ol", undefined, "step-board-steps");
  tile.items.forEach((item, j) => {
    const entry = button("", () =>
      item.started > T
        ? stepBoardSeekStep(item.i)
        : stepBoardPick({ ...stepBoardState.pick, item: j }),
    );
    list.append(stepBoardRow(item, T, entry));
  });
  return [
    element(
      "h4",
      `${stepBoardKinds[first.kind].icon} ${first.place} · ${languageText(`${tile.items.length}개`, `${tile.items.length} steps`)}`,
    ),
    element(
      "div",
      languageText(
        "같은 곳에서 같은 일을 연달아 해서 한 칸으로 묶었습니다",
        "Consecutive steps of the same kind and place share one tile",
      ),
      "muted",
    ),
    stepBoardTimes([
      [languageText("시작", "Started"), stepBoardClock(tile.started)],
      [
        languageText("끝", "Ended"),
        status === "run" || items.length < tile.items.length
          ? "—"
          : stepBoardClock(tile.ended),
      ],
      [languageText("걸린 시간", "Took"), duration(elapsed)],
    ]),
    list,
  ];
}
/** @param {ActivityBoard} b @param {number} T @param {boolean} showAnswer */
function stepBoardTalk(b, T, showAnswer) {
  const me = element("div", undefined, "step-board-me"),
    label = element(
      "small",
      stepBoardState.agent
        ? languageText("받은 지시", "Instructions received")
        : languageText("내 질문", "My question"),
    );
  const agent = stepBoardState.agent,
    asked = b.question || languageText("(질문 없음)", "(no question)"),
    lines = asked.split("\n");
  if (agent) {
    const from = sessionTitle(stepBoardSession());
    me.append(
      element(
        "small",
        languageText(
          `${from}에서 맡김 · ${agent.name}`,
          `Handed over by ${from} · ${agent.name}`,
        ),
        "step-board-from",
      ),
    );
  }
  me.append(
    label,
    element(
      "div",
      agent ? lines.slice(0, 4).join("\n") : asked,
      "step-board-question",
    ),
  );
  if (agent && lines.length > 4)
    me.append(
      button(
        languageText(
          `전체 보기 · ${lines.length}줄`,
          `Show all · ${lines.length} lines`,
        ),
        () =>
          stepBoardViewer(
            {
              kind: "agent",
              title: agent.name,
              note: agent.name,
              path: null,
              ended: b.asked,
            },
            { text: asked, start: null, total: null, truncated: false },
          ),
        "step-board-more",
      ),
    );
  for (const said of (b.said ?? []).filter((s) => T >= s.at))
    me.append(
      element(
        "small",
        languageText("도중에 보낸 말 · ", "Sent while working · ") +
          stepBoardClock(said.at),
      ),
      element("div", said.text, "step-board-said"),
    );
  const talk = [me];
  if (showAnswer) {
    const reply = element("div", undefined, "step-board-reply");
    reply.append(
      element("small", languageText("AI 답", "AI answer")),
      renderDocumentMarkdown(b.answer, stepBoardSession()?.work_id),
    );
    talk.push(reply);
  }
  return talk;
}
/** @type {ActivityBoard | undefined} */
let panelBoard;
/** @param {ActivityBoard} b */
export function stepBoardPanel(b, picked) {
  const T = stepBoardTime(b);
  const showAnswer = stepBoardAnswered(b) && T >= b.answered;
  const key = JSON.stringify([
    stepBoardState.session,
    stepBoardIndex(),
    stepBoardState.pick,
    showAnswer,
    (b.said ?? []).filter((s) => T >= s.at).length,
    b.steps.map((s) => stepBoardProgress(s, T)),
    Math.floor(
      stepBoardState.time ??
        (b.steps.some((s) => s.agent?.state === "working")
          ? stepBoardNow()
          : T),
    ),
    stepBoardState.details.size,
  ]);
  if (panelBoard === b && key === stepBoardState.panel) return;
  panelBoard = b;
  stepBoardState.panel = key;
  const tile = stepBoardState.pick
    ? stepBoardTiles(b, stepBoardSession()?.cwd || "")[stepBoardState.pick.tile]
    : null;
  $("step-board-talk").replaceChildren(...stepBoardTalk(b, T, showAnswer));
  const detail = picked
    ? stepBoardStepCard(b, picked, T)
    : tile
      ? stepBoardGroupCard(tile, T)
      : [];
  $("step-board-detail").replaceChildren(...detail);
  $("step-board-detail").hidden = !detail.length;
  drawBoardAsk();
  $("step-board-steps").replaceChildren(
    ...b.steps.map((step, i) => {
      const entry = button(
        "",
        () => stepBoardSeekStep(i),
        picked?.i === i ? "selected" : "",
      );
      entry.append(element("span", String(i + 1), "step-board-n"));
      const li = stepBoardRow(step, T, entry);
      const marked = stepBoardMarked(step),
        mark = button(
          marked ? "★" : "☆",
          () => stepBoardMark(step),
          "step-board-mark",
        );
      mark.setAttribute("aria-pressed", String(marked));
      mark.title = languageText("즐겨찾기", "Favorite");
      li.append(mark);
      return li;
    }),
  );
}

function stepBoardViewer(step, detail) {
  const body = $("step-board-viewer-body"),
    lines = detail.text.split("\n"),
    rows = [];
  const row = (cls, a, b, sign, text) => {
    const r = element(
      "div",
      undefined,
      "document-diff-row" + (cls ? " " + cls : ""),
    );
    r.append(
      element("span", a ?? "", "document-diff-number"),
      element("span", b ?? "", "document-diff-number"),
      element("span", sign),
      element("code", text),
    );
    rows.push(r);
  };
  if (step.kind === "edit") {
    let oldNo = 1,
      newNo = 1;
    for (const line of lines) {
      const hunk = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/);
      if (hunk) {
        oldNo = Number(hunk[1]);
        newNo = Number(hunk[2]);
        row("hunk", "", "", "", line);
      } else if (line.startsWith("+++") || line.startsWith("---"))
        row("hunk", "", "", "", line);
      else if (line.startsWith("+"))
        row("add", "", newNo++, "+", line.slice(1));
      else if (line.startsWith("-"))
        row("remove", oldNo++, "", "−", line.slice(1));
      else row("", oldNo++, newNo++, "", line.replace(/^ /, ""));
    }
  } else if (step.kind === "search") {
    for (const [k, line] of lines.entries()) {
      const r = element("div", undefined, "document-diff-row");
      const code = element("code");
      line.split(step.title).forEach((part, j) => {
        if (j) code.append(element("mark", step.title));
        code.append(part);
      });
      r.append(
        element("span", k + 1, "document-diff-number"),
        element("span", "", "document-diff-number"),
        element("span", ""),
        code,
      );
      rows.push(r);
    }
  } else
    lines.forEach((line, k) => row("", (detail.start ?? 1) + k, "", "", line));
  body.replaceChildren(...rows);
  const progress = stepBoardProgress(step, stepBoardTime(stepBoardCurrent()));
  $("step-board-viewer-title").textContent =
    `${stepBoardIcon(step, progress)} ${
      step.assignee
        ? languageText(
            `${step.assignee}에게 맡김`,
            `Handed to ${step.assignee}`,
          )
        : stepBoardClip(
            step.kind === "agent"
              ? stepBoardName(step)
              : step.path || step.title,
            160,
          )
    }`;
  $("step-board-viewer-sub").textContent =
    step.kind === "read" && detail.start
      ? languageText(
          `${detail.start}~${detail.start + lines.length - 1}줄${detail.total ? ` · 파일 전체 ${detail.total}줄` : ""} · ${stepBoardClock(step.ended)}에 읽은 내용`,
          `Lines ${detail.start}–${detail.start + lines.length - 1}${detail.total ? ` of ${detail.total}` : ""} · read at ${stepBoardClock(step.ended)}`,
        )
      : `${stepBoardSentence(step, progress)} · ${stepBoardClock(progress === "run" ? step.started : step.ended)}`;
  $("step-board-viewer-foot").textContent =
    languageText(
      "기록에 남은 그대로입니다. 지금 파일과 다를 수 있습니다. ",
      "The file may have changed since this was recorded. ",
    ) +
    (detail.truncated
      ? languageText(
          "기록에 잘린 채 남아 있습니다. ",
          "Truncated in the saved record. ",
        )
      : "") +
    stepBoardSource(step);
  $("step-board-viewer").showModal();
  body.scrollTop = 0;
}
$("step-board-viewer-close").onclick = () => $("step-board-viewer").close();
exposeToScripts({ stepBoardSeekStep }, {});
