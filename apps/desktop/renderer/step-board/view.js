import { $ } from "../common.js";
import { languageText } from "../i18n.js";
import {
  stepBoardAgentBusy,
  stepBoardAgentColor,
  stepBoardBetween,
  stepBoardClip,
  stepBoardClock,
  stepBoardDuration,
  stepBoardEnd,
  stepBoardEnding,
  stepBoardFailColor,
  stepBoardFailed,
  stepBoardIcon,
  stepBoardIndex,
  stepBoardKinds,
  stepBoardLines,
  stepBoardNow,
  stepBoardState,
  stepBoardStatus,
  stepBoardSteps,
  stepBoardSvg,
  stepBoardTiles,
  stepBoardTime,
  stepBoardWaiting,
} from "./model.js";
import { stepBoardTileSign } from "./notes.js";
import { stepBoardPick } from "./panel.js";
export const stepBoardView = (() => {
  const svg = $("step-board-svg");
  let fresh = false,
    key = "",
    tiles = [],
    points = [],
    road,
    dash,
    think,
    chick,
    meta,
    started = -1,
    hop = { at: -1, from: 0, progress: 1 };
  function chickToken(color) {
    const g = stepBoardSvg("g", { class: "step-board-chick" });
    stepBoardSvg(
      "ellipse",
      { cx: 0, cy: 2, rx: 23, ry: 8, fill: "#00000022" },
      g,
    );
    stepBoardSvg("ellipse", { cx: 0, cy: -1, rx: 21, ry: 7, fill: color }, g);
    const body = stepBoardSvg("g", { class: "bw" }, g);
    body.innerHTML = `
      <ellipse cx="-15" cy="-20" rx="5" ry="8" fill="#ffcd2e" transform="rotate(20 -15 -20)"/>
      <g transform="translate(13,-26)"><g class="wr"><ellipse cx="2" cy="7" rx="5" ry="8" fill="#ffcd2e" transform="rotate(-20)"/></g></g>
      <ellipse cx="0" cy="-22" rx="17" ry="16" fill="#ffd84d" stroke="#e8b730" stroke-width="2"/>
      <path d="M-3,-37q2,-7 6,-1q2,-6 6,1" fill="none" stroke="#e8b730" stroke-width="2" stroke-linecap="round"/>
      <circle cx="-6" cy="-26" r="2.6" fill="#263348"/><circle cx="6" cy="-26" r="2.6" fill="#263348"/>
      <circle cx="-5.2" cy="-27" r="0.9" fill="#fff"/><circle cx="6.8" cy="-27" r="0.9" fill="#fff"/>
      <ellipse cx="-11" cy="-21" rx="3.2" ry="2" fill="#ffad9e"/><ellipse cx="11" cy="-21" rx="3.2" ry="2" fill="#ffad9e"/>
      <path d="M-3,-22L0,-17.5L3,-22Z" fill="#f59e3b"/>`;
    const say = stepBoardSvg(
      "g",
      { class: "say", transform: "translate(0,-60)" },
      g,
    );
    stepBoardSvg(
      "rect",
      {
        x: -62,
        y: -15,
        width: 124,
        height: 30,
        rx: 15,
        fill: "#fff",
        stroke: "#f0b46a",
        "stroke-width": 2,
      },
      say,
    );
    stepBoardSvg(
      "text",
      {
        "text-anchor": "middle",
        "dominant-baseline": "central",
        y: 1,
        "font-size": 15,
        fill: "#a8500a",
      },
      say,
    ).textContent = languageText("확인해 주세요!", "Your turn!");
    return g;
  }
  function fitRect(rect, text, pad, left) {
    const width = text.getComputedTextLength() + pad;
    rect.setAttribute("width", width.toFixed(0));
    rect.setAttribute("x", (left ? 0 : -width / 2).toFixed(0));
  }
  function build(b, session) {
    const cols = Math.max(
      2,
      Math.min(6, Math.floor((svg.clientWidth || 600) / 150)),
    );
    const all = stepBoardTiles(b, session.cwd);
    const rows = Math.ceil(all.length / cols),
      width = 80 + cols * 170,
      height = 183 + rows * 172;
    svg.replaceChildren();
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    points = all.map((_, i) => {
      const r = Math.floor(i / cols),
        c = r % 2 ? cols - 1 - (i % cols) : i % cols;
      return { x: 120 + c * 170, y: 236 + r * 172 };
    });
    road = stepBoardSvg(
      "polyline",
      {
        fill: "none",
        stroke: "var(--line)",
        "stroke-width": 42,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      },
      svg,
    );
    dash = stepBoardSvg(
      "polyline",
      {
        fill: "none",
        stroke: "var(--surface)",
        "stroke-width": 4,
        "stroke-dasharray": "2 12",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      },
      svg,
    );
    think = stepBoardSvg("g", {}, svg);
    const layer = stepBoardSvg("g", {}, svg);
    tiles = all.map((tile, k) => {
      const g = stepBoardSvg(
        "g",
        { transform: `translate(${points[k].x},${points[k].y})` },
        layer,
      );
      g.addEventListener("click", () =>
        stepBoardPick(k > 0 && tile.kind === "step" ? { tile: k } : null),
      );
      g.addEventListener("animationend", (e) => {
        if (
          !g.classList.contains("fail") ||
          e.animationName === "step-board-wobble"
        )
          g.classList.remove("new");
      });
      return { ...tile, g, sig: "", pill: null, pillText: "" };
    });
    chick = chickToken(stepBoardAgentColor(session.agent));
    svg.append(chick);
    hop = { at: -1, from: 0, progress: 1 };
    started = -1;
    fresh = true;
    stepBoardSvg(
      "circle",
      {
        cx: 44,
        cy: 52,
        r: 22,
        fill: "#fff",
        stroke: "var(--line)",
        "stroke-width": 3,
      },
      svg,
    );
    stepBoardSvg(
      "text",
      {
        x: 44,
        y: 53,
        "text-anchor": "middle",
        "dominant-baseline": "central",
        "font-size": 22,
      },
      svg,
    ).textContent = stepBoardState.agent ? "🤖" : "🙋";
    const bubble = stepBoardSvg("g", { transform: "translate(76,52)" }, svg);
    const rect = stepBoardSvg(
      "rect",
      {
        y: -21,
        height: 42,
        rx: 16,
        fill: "#fff",
        stroke: "var(--line)",
        "stroke-width": 2.5,
      },
      bubble,
    );
    const text = stepBoardSvg(
      "text",
      {
        x: 14,
        y: 1,
        "dominant-baseline": "central",
        "font-size": 17,
        fill: "var(--ink)",
      },
      bubble,
    );
    text.textContent = stepBoardClip(
      b.question || languageText("(질문 없음)", "(no question)"),
      Math.floor((width - 130) / 17),
    );
    fitRect(rect, text, 28, true);
    meta = stepBoardSvg(
      "text",
      { x: 26, y: 102, "font-size": 15, fill: "var(--muted)" },
      svg,
    );
  }
  function tileState(tile, b, T) {
    if (tile.kind === "start") return { on: true, status: "done", items: [] };
    if (tile.kind === "turn")
      return { on: T >= b.answered, status: "done", items: [] };
    const items = tile.items.filter((x) => T >= x.started);
    if (!items.length) return { on: false };
    const last = items.at(-1);
    return {
      on: true,
      status:
        last.ended === null || T < last.ended || stepBoardAgentBusy(last)
          ? "run"
          : "done",
      items,
    };
  }
  function draw(tile, k, state, b, session) {
    const g = tile.g;
    g.replaceChildren();
    const first = state.items[0];
    let kind = tile.kind;
    if (kind === "step")
      kind =
        state.status === "run"
          ? "run"
          : state.items.some(stepBoardFailed)
            ? "fail"
            : first.kind === "command"
              ? "win"
              : first.kind;
    g.setAttribute("class", `step-board-tile ${kind}`);
    const tf = stepBoardSvg("g", { class: "tf" }, g);
    const color =
      kind === "fail"
        ? stepBoardFailColor
        : kind === "win"
          ? "#e9b44c"
          : kind === "start"
            ? "var(--muted)"
            : kind === "turn"
              ? "#e5932b"
              : stepBoardKinds[first.kind].color;
    if (kind === "turn")
      stepBoardSvg(
        "rect",
        {
          class: "glow",
          x: -72,
          y: -72,
          width: 144,
          height: 144,
          rx: 30,
          fill: "#ffc876",
        },
        tf,
      );
    stepBoardSvg(
      "rect",
      { class: "tsel", x: -68, y: -68, width: 136, height: 136, rx: 27 },
      tf,
    );
    stepBoardSvg(
      "rect",
      { x: -59, y: -53, width: 118, height: 118, rx: 20, fill: "var(--line)" },
      tf,
    );
    stepBoardSvg(
      "rect",
      {
        class: "tbase",
        x: -59,
        y: -59,
        width: 118,
        height: 118,
        rx: 20,
        fill: kind === "fail" ? "#fdeceb" : kind === "win" ? "#fffbea" : "#fff",
        stroke: color,
        "stroke-width": 5,
      },
      tf,
    );
    stepBoardSvg(
      "path",
      {
        d: "M-59,-33V-39A20,20 0 0 1 -39,-59H39A20,20 0 0 1 59,-39V-33Z",
        fill: color,
      },
      tf,
    );
    const band =
      kind === "start"
        ? stepBoardState.agent
          ? languageText("🤖 맡긴 일", "🤖 Task")
          : languageText("🙋 내 질문", "🙋 Question")
        : kind === "turn"
          ? stepBoardState.agent
            ? languageText("📨 보고", "📨 Report")
            : languageText("🙋 내 차례", "🙋 My turn")
          : first.place;
    stepBoardSvg(
      "text",
      {
        y: -45,
        "text-anchor": "middle",
        "dominant-baseline": "central",
        "font-size": 14,
        fill: "#fff",
      },
      tf,
    ).textContent = stepBoardClip(band, 14);
    const ico = stepBoardSvg("g", { class: "ico" }, tf);
    stepBoardSvg(
      "text",
      {
        y: 2,
        "text-anchor": "middle",
        "dominant-baseline": "central",
        "font-size": 40,
      },
      ico,
    ).textContent =
      kind === "start"
        ? "💬"
        : kind === "turn"
          ? stepBoardState.agent
            ? "📨"
            : "🙋"
          : stepBoardIcon(first, state.status === "run");
    if (state.items.length > 1)
      stepBoardSvg(
        "text",
        {
          x: 34,
          y: 20,
          "text-anchor": "middle",
          "font-size": 18,
          fill: "var(--ink)",
        },
        tf,
      ).textContent = `×${state.items.length}`;
    const label =
      kind === "start"
        ? stepBoardClock(b.asked)
        : kind === "turn"
          ? stepBoardState.agent
            ? languageText("보고함", "Reported")
            : languageText("확인 기다림", "Waiting for me")
          : state.items.length > 1
            ? languageText(
                `${state.items.length}개`,
                `${state.items.length} steps`,
              )
            : stepBoardLines(first);
    const lines = [label].flat();
    for (const [n, line] of lines.entries())
      stepBoardSvg(
        "text",
        {
          y: 40 + (2 * n + 1 - lines.length) * 9,
          "text-anchor": "middle",
          "dominant-baseline": "central",
          "font-size": 14,
          fill: kind === "fail" ? "#b42318" : "var(--ink)",
        },
        tf,
      ).textContent = stepBoardClip(line, 13);
    tile.pill = null;
    if (kind === "start") return;
    if (kind !== "turn") {
      const number =
        state.items.length > 1
          ? `${first.i + 1}–${state.items.at(-1).i + 1}`
          : `${first.i + 1}`;
      const badge = stepBoardSvg("g", { transform: "translate(-50,-52)" }, tf);
      const rect = stepBoardSvg(
        "rect",
        {
          y: -15,
          height: 30,
          rx: 15,
          fill: stepBoardAgentColor(session.agent),
          stroke: "#fff",
          "stroke-width": 3,
        },
        badge,
      );
      const text = stepBoardSvg(
        "text",
        {
          "text-anchor": "middle",
          "dominant-baseline": "central",
          y: 1,
          "font-size": 15,
          fill: "#fff",
        },
        badge,
      );
      text.textContent = number;
      fitRect(rect, text, 18);
      if (Number(rect.getAttribute("width")) < 30) {
        rect.setAttribute("width", 30);
        rect.setAttribute("x", -15);
      }
    }
    const sign = stepBoardTileSign(tile.items),
      noted = sign.replace("★", "");
    if (noted) {
      const paper = `var(--memo-${noted})`,
        flag = stepBoardSvg(
          "g",
          {
            class: "step-board-tile-note",
            transform: "translate(47,-58) rotate(7)",
          },
          tf,
        );
      stepBoardSvg(
        "rect",
        {
          x: -14,
          y: -13,
          width: 28,
          height: 27,
          fill: paper,
          stroke: `color-mix(in srgb, ${paper} 82%, var(--ink))`,
        },
        flag,
      );
      stepBoardSvg(
        "path",
        {
          d: "M5,14 L14,5 L14,14 Z",
          fill: `color-mix(in srgb, ${paper} 72%, var(--ink))`,
        },
        flag,
      );
      stepBoardSvg(
        "path",
        {
          d: "M-8,-5 H7 M-8,1 H3",
          stroke: `color-mix(in srgb, ${paper} 55%, var(--ink))`,
          "stroke-width": 1.6,
          "stroke-linecap": "round",
        },
        flag,
      );
    }
    if (sign.startsWith("★")) {
      const star = stepBoardSvg(
        "g",
        { transform: `translate(${noted ? 20 : 50},-54)` },
        tf,
      );
      stepBoardSvg(
        "circle",
        {
          r: 13,
          fill: "var(--surface)",
          stroke: "var(--attention-line)",
          "stroke-width": 1.5,
        },
        star,
      );
      stepBoardSvg(
        "text",
        {
          "text-anchor": "middle",
          "dominant-baseline": "central",
          y: 1,
          "font-size": 16,
          fill: "var(--attention-mark)",
        },
        star,
      ).textContent = "★";
    }
    tile.pill = stepBoardSvg("g", { transform: "translate(0,78)" }, g);
    tile.pillRect = stepBoardSvg(
      "rect",
      { y: -13, height: 26, rx: 13, "stroke-width": 1.5 },
      tile.pill,
    );
    tile.pillText = "";
    tile.pillLabel = stepBoardSvg(
      "text",
      {
        "text-anchor": "middle",
        "dominant-baseline": "central",
        y: 1,
        "font-size": 14,
      },
      tile.pill,
    );
  }
  function pill(tile, state, b, T) {
    if (tile.kind === "turn") {
      const next = stepBoardState.boards[stepBoardState.boards.indexOf(b) + 1];
      if (next)
        return [
          languageText(
            `💬 ${stepBoardDuration(next.asked - b.answered)} 뒤 답함`,
            `💬 replied after ${stepBoardDuration(next.asked - b.answered)}`,
          ),
          "turn",
        ];
      if (stepBoardWaiting(b))
        return [
          languageText(
            `🙋 ${stepBoardDuration(stepBoardNow() - b.answered)}째 기다림`,
            `🙋 waiting ${stepBoardDuration(stepBoardNow() - b.answered)}`,
          ),
          "turn",
        ];
      if (stepBoardState.agent)
        return [`📨 ${stepBoardClock(b.answered)}`, "turn"];
      return [languageText("답 없음", "No reply"), ""];
    }
    const agent = state.items.length === 1 && state.items[0].agent;
    if (agent) {
      const busy = stepBoardAgentBusy(state.items[0]),
        at = stepBoardState.time ?? stepBoardNow();
      if (!busy && agent.ended === null)
        return [languageText("■ 멈춤", "■ stopped"), ""];
      const took = Math.min(agent.ended ?? at, at) - agent.started;
      return [
        `🤖 ${stepBoardDuration(took)}${busy ? languageText("째", "") : ""}`,
        busy ? "run" : took >= 10 ? "long" : "",
      ];
    }
    const took = state.items.reduce(
      (n, x) => n + (Math.min(x.ended ?? T, T) - x.started),
      0,
    );
    if (state.status === "run")
      return [
        `⏱ ${stepBoardDuration(took)}${languageText("째", "")}`,
        took >= 10 ? "long" : "run",
      ];
    return [`⏱ ${stepBoardDuration(took)}`, took >= 10 ? "long" : ""];
  }
  const tones = {
    "": ["#fff", "var(--line)", "var(--ink)"],
    long: ["#fff4e0", "#f0c48a", "#9a5b0a"],
    run: ["#eef2ff", "#b9c7f3", "#2a46b0"],
    turn: ["#fff1dc", "#f0c48a", "#a8500a"],
  };
  function render(b, session, smooth, dt) {
    const nextKey = `${stepBoardState.session}|${stepBoardIndex()}|${b.steps.length}|${b.answered}|${Math.max(2, Math.min(6, Math.floor((svg.clientWidth || 600) / 150)))}`;
    if (nextKey !== key) {
      key = nextKey;
      build(b, session);
    }
    const T = stepBoardTime(b);
    let on = 0;
    tiles.forEach((tile, k) => {
      const state = tileState(tile, b, T);
      if (!state.on) {
        if (tile.sig !== "off") {
          tile.sig = "off";
          tile.g.style.display = "none";
        }
        return;
      }
      on = k;
      tile.g.style.display = "";
      const sig = `${state.status}|${state.items.length}|${stepBoardTileSign(tile.items)}`;
      if (sig !== tile.sig) {
        tile.sig = sig;
        draw(tile, k, state, b, session);
        if (smooth && k > 0 && !fresh) tile.g.classList.add("new");
      }
      tile.g.classList.toggle("selected", stepBoardState.pick?.tile === k);
      tile.g.classList.toggle(
        "wait",
        tile.kind === "turn" && stepBoardWaiting(b),
      );
      if (tile.pill) {
        const [text, tone] = pill(tile, state, b, T);
        if (text !== tile.pillText) {
          tile.pillText = text;
          const [fill, stroke, color] = tones[tone];
          tile.pillRect.setAttribute("fill", fill);
          tile.pillRect.setAttribute("stroke", stroke);
          tile.pillLabel.setAttribute("fill", color);
          tile.pillLabel.textContent = text;
          fitRect(tile.pillRect, tile.pillLabel, 22);
        }
      }
    });
    if (on !== started) {
      started = on;
      think.replaceChildren();
      for (let k = 1; k <= on; k++) {
        const prev = tiles[k - 1],
          tile = tiles[k];
        const prevEnd =
          prev.kind === "start" ? b.asked : prev.items.at(-1)?.ended;
        const begin = tile.kind === "turn" ? b.answered : tile.items[0].started;
        if (prevEnd == null || begin - prevEnd < 8) continue;
        const a = points[k - 1],
          c = points[k];
        const g = stepBoardSvg(
          "g",
          { transform: `translate(${(a.x + c.x) / 2},${(a.y + c.y) / 2})` },
          think,
        );
        const rect = stepBoardSvg(
          "rect",
          {
            y: -12,
            height: 24,
            rx: 12,
            fill: "var(--surface)",
            stroke: "var(--line)",
            "stroke-width": 1.5,
          },
          g,
        );
        const text = stepBoardSvg(
          "text",
          {
            "text-anchor": "middle",
            "dominant-baseline": "central",
            y: 1,
            "font-size": 13,
            fill: "var(--muted)",
          },
          g,
        );
        text.textContent = `💭 ${stepBoardDuration(begin - prevEnd)}`;
        fitRect(rect, text, 14);
      }
      const line = points
        .slice(0, on + 1)
        .map((p) => `${p.x},${p.y}`)
        .join(" ");
      road.setAttribute("points", line);
      dash.setAttribute("points", line);
    }
    if (on !== hop.at)
      hop = {
        at: on,
        from: hop.at < 0 || !smooth || on !== hop.at + 1 ? on : hop.at,
        progress: 0,
      };
    hop.progress = Math.min(1, hop.progress + dt / 0.55);
    const corner = (k) => ({ x: points[k].x + 52, y: points[k].y - 44 });
    const a = corner(hop.from),
      c = corner(hop.at),
      e =
        hop.progress < 0.5
          ? 2 * hop.progress ** 2
          : 1 - (-2 * hop.progress + 2) ** 2 / 2;
    const x = a.x + (c.x - a.x) * e,
      y =
        a.y +
        (c.y - a.y) * e -
        (hop.from !== hop.at ? Math.sin(Math.PI * hop.progress) * 50 : 0);
    chick.setAttribute(
      "transform",
      `translate(${x.toFixed(1)},${y.toFixed(1)})`,
    );
    chick.classList.toggle(
      "wave",
      tiles[on]?.kind === "turn" && stepBoardWaiting(b),
    );
    const end = stepBoardEnd(b);
    meta.textContent =
      stepBoardStatus(b) === "live"
        ? languageText(
            `🕒 ${stepBoardClock(b.asked)} 시작 · 진행 중 ${stepBoardBetween(b.asked, stepBoardNow())}째 · ${stepBoardSteps(b.steps.filter((s) => T >= s.started).length)}`,
            `🕒 ${stepBoardClock(b.asked)} · in progress ${stepBoardBetween(b.asked, stepBoardNow())} · ${stepBoardSteps(b.steps.filter((s) => T >= s.started).length)}`,
          )
        : `🕒 ${stepBoardClock(b.asked)} → ${stepBoardClock(end)} · ${languageText("걸린 시간", "took")} ${stepBoardBetween(b.asked, end)} · ${stepBoardSteps(b.steps.length)}${stepBoardEnding(b)}`;
    fresh = false;
  }
  return { render, reset: () => (key = ""), tile: (k) => tiles[k].g };
})();
