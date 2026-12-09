import {
  $,
  button,
  element,
  error,
  exposeToScripts,
  rpc,
  sessionTitle,
} from "../common.js";
import { renderDocumentMarkdown } from "../documents/markdown.js";
import { claudeToolKinds } from "../packages/activity/shared.js";
import { languageText } from "../i18n.js";
import { drawBoardAsk } from "./ask.js";
import { stepBoardBoardSign, stepBoardMark, stepBoardMarked } from "./notes.js";
import { stepBoardDraw, stepBoardShowAgent } from "./index.js";
import {
  stepBoardAgentColor,
  stepBoardAgentWords,
  stepBoardBetween,
  stepBoardClip,
  stepBoardClock,
  stepBoardCurrent,
  stepBoardDuration,
  stepBoardEnd,
  stepBoardIcon,
  stepBoardIndex,
  stepBoardKinds,
  stepBoardLines,
  stepBoardName,
  stepBoardNow,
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
export function stepBoardChips() {
  const host = $("step-board-chips");
  const signature = JSON.stringify([
    stepBoardState.session,
    stepBoardState.agent?.id,
    stepBoardIndex(),
    stepBoardState.boards.map((b) => [
      b.asked,
      b.answered,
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
  if (i !== null) stepBoardSeek(i);
  stepBoardDraw();
}
export function stepBoardStrip(b) {
  const start = b.asked,
    end = stepBoardEnd(b),
    span = Math.max(1, end - start),
    T = stepBoardTime(b);
  const host = $("step-board-segments");
  if (
    host.dataset.key !==
    `${stepBoardState.session}|${stepBoardIndex()}|${b.steps.length}`
  ) {
    host.dataset.key = `${stepBoardState.session}|${stepBoardIndex()}|${b.steps.length}`;
    host.replaceChildren(
      ...b.steps.map((step, i) => {
        const seg = button("", () => stepBoardSeek(i), "");
        seg.title = stepBoardSentence(step, step.ended === null);
        seg.style.background =
          step.kind === "command" && step.ok === false
            ? "#e0574f"
            : stepBoardKinds[step.kind].color;
        return seg;
      }),
    );
  }
  [...host.children].forEach((seg, i) => {
    const step = b.steps[i],
      left = ((step.started - start) / span) * 100,
      right =
        (((step.ended ?? Math.min(T, stepBoardNow())) - start) / span) * 100;
    seg.style.left = `${Math.min(99.4, left)}%`;
    seg.style.width = `${Math.max(0.6, right - left)}%`;
    seg.classList.toggle("future", T < step.started);
    seg.classList.toggle("selected", stepBoardPicked()?.i === i);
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
export function stepBoardSeek(i) {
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
function stepBoardSource(step) {
  const claude = stepBoardSession()?.agent === "claude";
  const tools =
    Object.keys(claudeToolKinds)
      .filter((tool) => claudeToolKinds[tool] === step.kind)
      .join(" / ") || "tool_use";
  const source = claude
    ? tools +
      ({
        edit: " · structuredPatch",
        command: " · stdout/stderr, is_error",
        agent: " · subagents/agent-*.jsonl",
      }[step.kind] ?? "")
    : {
        read: "parsed_cmd: read",
        edit: "FileChange · unified_diff",
        search: "parsed_cmd: search / list_files",
        command: "CommandExecution · exit_code, aggregated_output",
        web: "web.search",
        agent: "CollabAgentToolCall / SubAgentActivity",
        other: "McpToolCall",
      }[step.kind];
  return languageText(
    `가져오는 곳: ${claude ? "Claude" : "Codex"} 기록의 ${source}`,
    `Source: ${claude ? "Claude" : "Codex"} transcript ${source}`,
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
function stepBoardStepCard(b, step) {
  const card = [];
  const running = step.ended === null && stepBoardTime(b) >= step.started;
  const span = stepBoardSpan(step),
    failed = !running && step.kind === "command" && step.ok === false,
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
    ? stepBoardAgentWords[step.agent.state]
    : running
      ? ["진행 중", "In progress"]
      : failed
        ? ["실패", "Failed"]
        : ["끝남", "Done"];
  head.append(
    element("span", stepBoardIcon(step, running), "step-board-face"),
    named,
    element(
      "span",
      `${languageText(...state)} · ${stepBoardBetween(span.started, span.ended ?? stepBoardNow())}${span.ended === null ? languageText("째", "") : ""}`,
      "step-board-pill " +
        (step.agent?.state === "working" || (!step.agent && running)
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
      (prevEnd == null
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
  const detail = step.agent ? null : stepBoardState.details.get(step.id);
  if (
    !step.agent &&
    step.ended !== null &&
    !stepBoardState.details.has(step.id)
  )
    stepBoardDetail(step);
  if (detail === undefined && step.ended !== null)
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
            "Truncated in the transcript",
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
    stepBoardSeek(step.i - 1),
  );
  previous.disabled = step.i === 0;
  const next = button(languageText("다음 ▶", "Next ▶"), () =>
    stepBoardSeek(step.i + 1),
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
function stepBoardGroupCard(tile) {
  const first = tile.items[0];
  const took = tile.items.reduce((n, x) => n + (x.ended - x.started), 0);
  const list = element("ol", undefined, "step-board-steps");
  tile.items.forEach((item, j) => {
    const entry = button(
      `${stepBoardIcon(item, false)} ${stepBoardSentence(item, false)}`,
      () => stepBoardPick({ ...stepBoardState.pick, item: j }),
    );
    entry.append(
      element(
        "small",
        `${stepBoardClock(item.started)} → ${stepBoardClock(item.ended)} · ⏱ ${stepBoardBetween(item.started, item.ended)}`,
      ),
    );
    const li = element("li");
    li.append(entry);
    list.append(li);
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
      [languageText("시작", "Started"), stepBoardClock(first.started)],
      [languageText("끝", "Ended"), stepBoardClock(tile.items.at(-1).ended)],
      [languageText("걸린 시간", "Took"), stepBoardDuration(took)],
    ]),
    list,
  ];
}
function stepBoardTalk(b) {
  const T = stepBoardTime(b),
    me = element("div", undefined, "step-board-me"),
    label = element(
      "small",
      stepBoardState.agent
        ? languageText("받은 지시", "Instructions received")
        : languageText("내 질문", "My question"),
    ),
    reveal =
      !stepBoardState.agent &&
      b.question &&
      stepBoardState.terminal?.(stepBoardState.session);
  if (reveal)
    label.append(
      button(
        languageText("터미널에서 보기", "Show in terminal"),
        () => reveal(b.question),
        "step-board-terminal",
      ),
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
  if (b.answer && b.answered !== null && T >= b.answered) {
    const reply = element("div", undefined, "step-board-reply");
    reply.append(
      element("small", languageText("AI 답", "AI answer")),
      renderDocumentMarkdown(b.answer, stepBoardSession()?.work_id),
    );
    talk.push(reply);
  }
  return talk;
}
export function stepBoardPanel(b) {
  const T = stepBoardTime(b),
    picked = stepBoardPicked();
  const live =
    stepBoardStatus(b) === "live" ||
    stepBoardWaiting(b) ||
    stepBoardState.playing ||
    stepBoardState.time !== null;
  const key = JSON.stringify([
    stepBoardState.session,
    stepBoardIndex(),
    stepBoardState.pick,
    b.steps.length,
    b.answered,
    (b.said ?? []).filter((s) => T >= s.at).length,
    b.steps.filter((s) => T >= s.started).length,
    b.steps.filter((s) => s.ended !== null && T >= s.ended).length,
    live ? Math.floor(stepBoardNow()) : 0,
    stepBoardState.details.size,
    !!stepBoardState.terminal?.(stepBoardState.session),
  ]);
  if (key === stepBoardState.panel) return;
  stepBoardState.panel = key;
  const tile = stepBoardState.pick
    ? stepBoardTiles(b, stepBoardSession()?.cwd || "")[stepBoardState.pick.tile]
    : null;
  $("step-board-talk").replaceChildren(...stepBoardTalk(b));
  $("step-board-detail").replaceChildren(
    ...(picked
      ? stepBoardStepCard(b, picked)
      : tile
        ? stepBoardGroupCard(tile)
        : []),
  );
  $("step-board-detail").hidden = !picked && !tile;
  drawBoardAsk();
  const color = stepBoardAgentColor(stepBoardSession()?.agent);
  $("step-board-steps").replaceChildren(
    ...b.steps.map((step, i) => {
      const running = step.ended === null && T >= step.started;
      const entry = button(
        "",
        () => stepBoardSeek(i),
        picked?.i === i ? "selected" : "",
      );
      const number = element("span", String(i + 1), "step-board-n");
      number.style.background = color;
      entry.append(
        number,
        `${stepBoardIcon(step, running)} ${stepBoardSentence(step, running)}`,
      );
      const span = stepBoardSpan(step);
      entry.append(
        element(
          "small",
          span.ended === null
            ? `${stepBoardClock(span.started)} · ⏱ ${stepBoardBetween(span.started, stepBoardNow())}${languageText("째", "")}`
            : `${stepBoardClock(span.started)} → ${stepBoardClock(span.ended)} · ⏱ ${stepBoardBetween(span.started, span.ended)}`,
        ),
      );
      const li = element(
        "li",
        undefined,
        [
          T < step.started && "future",
          step.kind === "command" && step.ok === false && "bad",
        ]
          .filter(Boolean)
          .join(" ") || undefined,
      );
      const marked = stepBoardMarked(step),
        mark = button(
          marked ? "★" : "☆",
          () => stepBoardMark(step),
          "step-board-mark",
        );
      mark.setAttribute("aria-pressed", String(marked));
      mark.title = languageText("즐겨찾기", "Favorite");
      li.append(entry, mark);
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
  $("step-board-viewer-title").textContent = `${stepBoardIcon(step, false)} ${
    step.assignee
      ? languageText(`${step.assignee}에게 맡김`, `Handed to ${step.assignee}`)
      : stepBoardClip(
          step.kind === "agent" ? stepBoardName(step) : step.path || step.title,
          160,
        )
  }`;
  $("step-board-viewer-sub").textContent =
    step.kind === "read" && detail.start
      ? languageText(
          `${detail.start}~${detail.start + lines.length - 1}줄${detail.total ? ` · 파일 전체 ${detail.total}줄` : ""} · ${stepBoardClock(step.ended)}에 읽은 내용`,
          `Lines ${detail.start}–${detail.start + lines.length - 1}${detail.total ? ` of ${detail.total}` : ""} · read at ${stepBoardClock(step.ended)}`,
        )
      : `${stepBoardSentence(step, false)} · ${stepBoardClock(step.ended)}`;
  $("step-board-viewer-foot").textContent =
    languageText(
      "기록에 남은 그대로입니다. 지금 파일과 다를 수 있습니다. ",
      "As recorded in the transcript; the file may have changed since. ",
    ) +
    (detail.truncated
      ? languageText(
          "기록에 잘린 채 남아 있습니다. ",
          "Truncated in the transcript. ",
        )
      : "") +
    stepBoardSource(step);
  $("step-board-viewer").showModal();
  body.scrollTop = 0;
}
$("step-board-viewer-close").onclick = () => $("step-board-viewer").close();
exposeToScripts({ stepBoardSeek }, {});
