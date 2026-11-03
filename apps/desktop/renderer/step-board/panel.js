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
  stepBoardClip,
  stepBoardClock,
  stepBoardCurrent,
  stepBoardDuration,
  stepBoardEnd,
  stepBoardIcon,
  stepBoardIndex,
  stepBoardKinds,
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
  $("step-board-axis-span").textContent = stepBoardDuration(span);
  $("step-board-axis-end").textContent =
    stepBoardStatus(b) === "live"
      ? languageText("지금", "now")
      : stepBoardClock(end);
  $("step-board-clock").textContent =
    `🕒 ${stepBoardClock(T)} · ${languageText("질문 후", "after question")} ${stepBoardDuration(T - start)}`;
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
function stepBoardStepCard(b, step) {
  const card = [];
  const running = step.ended === null && stepBoardTime(b) >= step.started;
  const took = (step.ended ?? stepBoardNow()) - step.started;
  const title = element(
    "h4",
    `${step.i + 1}. ${stepBoardIcon(step, running)} ${stepBoardSentence(step, running)}`,
  );
  card.push(title);
  card.push(
    stepBoardTimes([
      [languageText("시작", "Started"), stepBoardClock(step.started)],
      [
        languageText("끝", "Ended"),
        step.ended === null
          ? languageText("진행 중", "In progress")
          : stepBoardClock(step.ended),
        step.ended === null ? "live" : "",
      ],
      [
        languageText("걸린 시간", "Took"),
        stepBoardDuration(took) +
          (step.ended === null ? languageText("째", "") : ""),
        step.ended === null ? "live" : took >= 10 ? "long" : "",
      ],
    ]),
  );
  const prevEnd = step.i === 0 ? b.asked : b.steps[step.i - 1].ended;
  if (prevEnd != null)
    card.push(
      element(
        "div",
        languageText(
          `${step.i === 0 ? "질문을 받고" : "앞 일이 끝나고"} ${stepBoardDuration(step.started - prevEnd)} 뒤에 시작 · 💭 생각한 시간`,
          `Started ${stepBoardDuration(step.started - prevEnd)} after the ${step.i === 0 ? "question" : "previous step"} · 💭 thinking time`,
        ),
        "muted",
      ),
    );
  card.push(element("div", step.path || step.title, "step-board-path"));
  if (step.note && step.path) card.push(element("div", step.note, "muted"));
  if (step.agent)
    card.push(
      stepBoardTimes([
        [
          languageText("맡긴 일 시작", "Agent started"),
          stepBoardClock(step.agent.started),
        ],
        [
          languageText("맡긴 일 끝", "Agent ended"),
          step.agent.ended === null
            ? languageText(...stepBoardAgentWords[step.agent.state])
            : stepBoardClock(step.agent.ended),
          step.agent.state === "working" ? "live" : "",
        ],
        [
          languageText("맡긴 일 단계", "Agent steps"),
          stepBoardSteps(step.agent.steps),
        ],
      ]),
      button(
        languageText("🤖 맡긴 일 기보 보기 →", "🤖 Open the agent's record →"),
        () => stepBoardShowAgent({ ...step.agent, name: stepBoardName(step) }),
        "step-board-more",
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
  if (detail) {
    const lines = detail.text.split("\n");
    card.push(element("pre", lines.slice(0, 4).join("\n")));
    const full = button(
      languageText(
        `전체 보기 · ${lines.length}줄`,
        `Show all · ${lines.length} lines`,
      ),
      () => stepBoardViewer(step, detail),
      "step-board-more",
    );
    card.push(full);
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
  card.push(element("div", stepBoardSource(step), "step-board-source"));
  const nav = element("div", undefined, "step-board-nav");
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
  card.push(nav);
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
        `${stepBoardClock(item.started)} → ${stepBoardClock(item.ended)} · ⏱ ${stepBoardDuration(item.ended - item.started)}`,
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
        ? languageText("맡긴 일", "Task")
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
  me.append(
    label,
    element(
      "div",
      b.question || languageText("(질문 없음)", "(no question)"),
      "step-board-question",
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
            ? `${stepBoardClock(span.started)} · ⏱ ${stepBoardDuration(stepBoardNow() - span.started)}${languageText("째", "")}`
            : `${stepBoardClock(span.started)} → ${stepBoardClock(span.ended)} · ⏱ ${stepBoardDuration(span.ended - span.started)}`,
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
  $("step-board-viewer-title").textContent =
    `${stepBoardIcon(step, false)} ${stepBoardClip(step.path || step.title, 160)}`;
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
