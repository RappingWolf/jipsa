import { $ } from "../common.js";
import { languageText } from "../i18n.js";
import { duration } from "../time.js";
import {
  stepBoardAgentBusy,
  stepBoardAgentColor,
  stepBoardBetween,
  stepBoardClock,
  stepBoardEnd,
  stepBoardEnding,
  stepBoardFailColor,
  stepBoardFailed,
  stepBoardSpan,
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
    board,
    boardWidth,
    actionTile,
    tileWidth,
    count,
    summary,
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
      { class: "token", cx: 0, cy: -1, rx: 19, ry: 5, fill: color },
      g,
    );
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
    return g;
  }
  function textLine(parent, x, y, size, fill, weight = 500, anchor = "middle") {
    return stepBoardSvg(
      "text",
      {
        x,
        y,
        fill,
        "font-size": size,
        "font-weight": weight,
        "text-anchor": anchor,
      },
      parent,
    );
  }
  function fit(text, value, width) {
    text.textContent = value;
    if (text.getComputedTextLength() <= width) return;
    const chars = Array.from(value);
    let low = 0,
      high = chars.length;
    while (low + 1 < high) {
      const n = Math.floor((low + high) / 2);
      text.textContent = chars.slice(0, n).join("") + "…";
      if (text.getComputedTextLength() <= width) low = n;
      else high = n;
    }
    text.textContent = chars.slice(0, low).join("") + "…";
    stepBoardSvg("title", {}, text).textContent = value;
  }
  function build(b, session, width) {
    const all = stepBoardTiles(b, session.cwd);
    const cols = Math.max(2, Math.min(5, Math.floor(width / 124)));
    const rows = Math.ceil(all.length / cols);
    const actionRow = actionTile === null ? -1 : Math.floor(actionTile / cols);
    const actionSpace = actionRow < 0 ? 0 : 52;
    const pitch = (width - 32) / cols;
    tileWidth = Math.min(109, pitch - 26);
    const rowHeight = 128,
      top = 93;
    svg.replaceChildren();
    svg.setAttribute(
      "viewBox",
      `0 0 ${width} ${top + (rows - 1) * rowHeight + 84 + actionSpace}`,
    );
    points = all.map((_, i) => {
      const row = Math.floor(i / cols);
      const col = row % 2 ? cols - 1 - (i % cols) : i % cols;
      const x = 16 + pitch * (col + 0.5),
        y = top + row * rowHeight + (row > actionRow ? actionSpace : 0);
      const edge = row % 2 ? width - 16 : 16;
      const bend = row % 2 ? 22 : -22;
      const path =
        i === 0
          ? `M${x},${y}`
          : i % cols
            ? `H${x}`
            : `H${edge - bend}q${bend} 0 ${bend} 22V${y - 22}q0 22 ${-bend} 22H${x}`;
      return { x, y, path, edge };
    });
    road = stepBoardSvg(
      "path",
      {
        class: "step-board-road",
        fill: "none",
        stroke: "var(--line)",
        "stroke-width": 15,
        "stroke-linecap": "round",
      },
      svg,
    );
    dash = stepBoardSvg(
      "path",
      {
        fill: "none",
        stroke: "var(--surface)",
        "stroke-width": 3,
        "stroke-dasharray": "1 8",
        "stroke-linecap": "round",
      },
      svg,
    );
    think = stepBoardSvg("g", {}, svg);
    const layer = stepBoardSvg("g", {}, svg);
    tiles = all.map((tile, k) => {
      const g = stepBoardSvg(
        "g",
        {
          transform: `translate(${points[k].x},${points[k].y})`,
        },
        layer,
      );
      g.addEventListener("click", () =>
        stepBoardPick(tile.kind === "step" ? { tile: k } : null),
      );
      g.addEventListener("animationend", (e) => {
        if (
          !g.classList.contains("fail") ||
          e.animationName === "step-board-wobble"
        )
          g.classList.remove("new");
      });
      return { ...tile, g, sig: "" };
    });
    chick = chickToken(stepBoardAgentColor(session.agent));
    svg.append(chick);
    hop = { at: -1, from: 0, progress: 1 };
    started = -1;
    fresh = true;
    count = textLine(svg, 16, 24, 13, "var(--ink)", 620, "start");
    meta = textLine(svg, width - 16, 24, 12, "var(--muted)", 450, "end");
    summary = "";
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
  function face(tile, state) {
    if (tile.kind === "start")
      return {
        kind: "start",
        color: "#586372",
        band: stepBoardState.agent
          ? languageText("맡긴 일", "Task")
          : languageText("내 질문", "My question"),
        art: `<path d="M-7 -9h14q6 0 6 6v5q0 6 -6 6H0l-6 5V8h-1q-6 0 -6 -6v-5q0 -6 6 -6Z" stroke="#586170" fill="#edf0f4"/>
        <path d="M-6 0h.1 M0 0h.1 M6 0h.1" stroke="#586170" stroke-width="3"/>`,
      };
    if (tile.kind === "turn")
      return {
        kind: "turn",
        color: "#db811c",
        band: stepBoardState.agent
          ? languageText("보고", "Report")
          : languageText("내 차례", "My turn"),
        art: "",
      };
    const first = state.items[0],
      type = stepBoardKinds[first.kind];
    if (state.status === "run")
      return {
        kind: "run",
        color: type.color,
        band: languageText(...type.doing),
        art: type.art,
      };
    if (state.items.some(stepBoardFailed))
      return {
        kind: "fail",
        color: stepBoardFailColor,
        band: languageText("실패", "Failed"),
        art: `<circle r="12" fill="#d14c47" stroke="#c63732"/>
        <path d="M-5 -5L5 5 M-5 5L5 -5" stroke="white" stroke-width="2.8"/>`,
      };
    if (first.kind === "command")
      return {
        kind: "win",
        color: "#b77917",
        band: languageText("명령 성공", "Success"),
        art: `<rect x="-11" y="-11" width="22" height="22" rx="6" fill="#36a467" stroke="#258452"/>
        <path d="M-6 0l4 4l8 -9" stroke="white" stroke-width="2.8"/>`,
      };
    return {
      kind: first.kind,
      color: type.color,
      band: languageText(...type.band),
      art: type.art,
    };
  }
  function labels(tile, state, b) {
    if (tile.kind === "start") return [stepBoardClock(b.asked)];
    if (tile.kind === "turn")
      return [
        stepBoardState.agent
          ? languageText("보고함", "Reported")
          : stepBoardWaiting(b)
            ? languageText("확인 기다림", "Waiting")
            : languageText("답변 완료", "Answered"),
      ];
    const first = state.items[0],
      n = state.items.length;
    if (n === 1) return stepBoardLines(first);
    const amount = languageText(`${n}개`, `${n} steps`);
    return [
      stepBoardKinds[first.kind].place
        ? amount
        : first.place.replace(/^📁 /, "") + " · " + amount,
    ];
  }
  function draw(tile, state, b) {
    const g = tile.g;
    g.replaceChildren();
    const { kind, color, band, art } = face(tile, state);
    g.setAttribute("class", `step-board-tile ${kind}`);
    const tf = stepBoardSvg("g", { class: "tf" }, g);
    const w = tileWidth;
    const ring = { x: -w / 2 - 4, y: -47, width: w + 8, height: 95, rx: 14 };
    if (kind === "turn")
      stepBoardSvg("rect", { ...ring, class: "glow", fill: color }, tf);
    stepBoardSvg("rect", { ...ring, class: "tsel" }, tf);
    const base = { x: -w / 2, width: w, height: 87, rx: 11 };
    stepBoardSvg("rect", { ...base, y: -39, fill: "var(--line)" }, tf);
    const paper =
      kind === "fail"
        ? "var(--danger-soft)"
        : kind === "turn"
          ? "var(--attention-soft)"
          : "var(--surface)";
    stepBoardSvg(
      "rect",
      {
        ...base,
        y: -43,
        class: "tbase",
        fill: paper,
        stroke: color,
        "stroke-width": 2,
      },
      tf,
    );
    stepBoardSvg(
      "path",
      {
        d: `M${-w / 2} -20v-12q0 -11 11 -11h${w - 22}q11 0 11 11v12Z`,
        fill: `color-mix(in srgb, ${color} 85%, #101729)`,
      },
      tf,
    );
    fit(textLine(tf, 0, -27, 12, "white", 630), band, w - 8);
    const lines = labels(tile, state, b);
    const icon = stepBoardSvg(
      "g",
      {
        transform:
          lines.length > 1 ? "translate(0,-5) scale(.75)" : "translate(0,3)",
        fill: "none",
        "stroke-width": 1.5,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      },
      tf,
    );
    stepBoardSvg("g", { class: "ico" }, icon).innerHTML = art;
    for (const [i, line] of lines.entries())
      fit(
        textLine(
          tf,
          0,
          34 - (lines.length - 1 - i) * 15,
          11.8,
          kind === "fail" ? "var(--danger)" : "var(--ink)",
        ),
        line,
        w - 8,
      );
    if (tile.kind === "start") return;
    tile.caption = textLine(
      g,
      0,
      64,
      11.5,
      kind === "turn" ? "var(--attention)" : "var(--muted)",
      kind === "turn" ? 600 : 450,
    );
    tile.captionText = "";
    const sign = stepBoardTileSign(tile.items),
      noted = sign.replace("★", "");
    if (noted) {
      const paper = `var(--memo-${noted})`,
        flag = stepBoardSvg(
          "g",
          {
            class: "step-board-tile-note",
            transform: `translate(${w / 2 - 3},-41) rotate(7) scale(.7)`,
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
        {
          transform: `translate(${noted ? -w / 2 + 3 : w / 2 - 3},-41) scale(.75)`,
        },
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
  }
  function caption(tile, state, b, T) {
    if (tile.kind === "turn") {
      const next = stepBoardState.boards[stepBoardState.boards.indexOf(b) + 1];
      if (next) {
        const gap = duration(next.asked - b.answered);
        return languageText(`${gap} 뒤 답함`, `Replied in ${gap}`);
      }
      if (stepBoardWaiting(b)) {
        const gap = duration(stepBoardNow() - b.answered);
        return languageText(`${gap}째 기다림`, `Waiting ${gap}`);
      }
      return stepBoardState.agent
        ? stepBoardClock(b.answered)
        : languageText("답 없음", "No reply");
    }
    const first = state.items[0],
      last = state.items.at(-1);
    const n =
      first === last ? `${first.i + 1}` : `${first.i + 1}–${last.i + 1}`;
    const number = languageText(`${n}번`, `#${n}`);
    if (first.agent && first.agent.ended === null && !stepBoardAgentBusy(first))
      return number + languageText(" · 멈춤", " · stopped");
    const took = state.items.reduce((total, item) => {
      const span = stepBoardSpan(item);
      const at = item.agent ? (stepBoardState.time ?? stepBoardNow()) : T;
      return total + Math.max(0, Math.min(span.ended ?? at, at) - span.started);
    }, 0);
    return (
      number +
      " · " +
      duration(took) +
      (state.status === "run" ? languageText("째", "") : "")
    );
  }
  function route(b, on) {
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
      const x = a.y === c.y ? (a.x + c.x) / 2 : c.edge;
      const gap = stepBoardSvg(
        "g",
        { transform: `translate(${x},${(a.y + c.y) / 2})` },
        think,
      );
      const seconds = begin - prevEnd;
      stepBoardSvg("title", {}, gap).textContent = languageText(
        `${duration(seconds)} 생각`,
        `Thought for ${duration(seconds)}`,
      );
      stepBoardSvg(
        "rect",
        {
          x: -13,
          y: -9,
          width: 26,
          height: 18,
          rx: 7,
          fill: "var(--surface)",
          stroke: "var(--line)",
        },
        gap,
      );
      fit(textLine(gap, 0, 3.5, 10, "var(--muted)"), duration(seconds, 1), 25);
    }
    const path = points
      .slice(0, on + 1)
      .map((p) => p.path)
      .join(" ");
    road.setAttribute("d", path);
    dash.setAttribute("d", path);
  }
  function render(b, session, smooth, dt, actions) {
    const width = Math.max(280, svg.clientWidth);
    if (b !== board || width !== boardWidth || actions !== actionTile) {
      actionTile = actions;
      board = b;
      boardWidth = width;
      build(b, session, width);
    }
    const T = stepBoardTime(b);
    let on = 0,
      stepCount = 0;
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
      stepCount += state.items.length;
      const waiting = tile.kind === "turn" && stepBoardWaiting(b);
      const sig = `${state.status}|${state.items.length}|${stepBoardTileSign(tile.items)}|${waiting}`;
      if (sig !== tile.sig) {
        tile.g.style.display = "";
        tile.sig = sig;
        draw(tile, state, b);
        if (smooth && k > 0 && !fresh) tile.g.classList.add("new");
      }
      tile.g.classList.toggle("selected", stepBoardState.pick?.tile === k);
      tile.g.classList.toggle("wait", waiting);
      if (tile.caption) {
        const text = caption(tile, state, b, T);
        if (text !== tile.captionText) {
          tile.captionText = text;
          fit(tile.caption, text, tileWidth + 18);
        }
      }
    });
    if (on !== started) {
      started = on;
      route(b, on);
    }
    if (on !== hop.at)
      hop = {
        at: on,
        from: hop.at < 0 || !smooth || on !== hop.at + 1 ? on : hop.at,
        progress: 0,
      };
    hop.progress = Math.min(1, hop.progress + dt / 0.55);
    const spot = (k) =>
      tiles[k].kind === "turn"
        ? { x: points[k].x, y: points[k].y + 20, scale: 0.78 }
        : {
            x: points[k].x + tileWidth / 2 - 6,
            y: points[k].y + 13,
            scale: 0.6,
          };
    const a = spot(hop.from),
      c = spot(hop.at),
      e =
        hop.progress < 0.5
          ? 2 * hop.progress ** 2
          : 1 - (-2 * hop.progress + 2) ** 2 / 2;
    const x = a.x + (c.x - a.x) * e,
      y =
        a.y +
        (c.y - a.y) * e -
        (hop.from !== hop.at ? Math.sin(Math.PI * hop.progress) * 45 : 0);
    chick.setAttribute(
      "transform",
      `translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${a.scale + (c.scale - a.scale) * e})`,
    );
    chick.classList.toggle(
      "wave",
      tiles[on].kind === "turn" && stepBoardWaiting(b),
    );
    const end = stepBoardEnd(b);
    const live = stepBoardStatus(b) === "live";
    const signature = `${stepCount}|${Math.floor(end)}|${live}`;
    if (signature !== summary) {
      summary = signature;
      count.textContent = languageText(
        `작업 ${stepCount}단계`,
        stepBoardSteps(stepCount),
      );
      const span = stepBoardBetween(b.asked, end);
      const time = live
        ? languageText(`진행 중 · ${span}`, `Live · ${span}`)
        : `${stepBoardClock(b.asked)} → ${stepBoardClock(end)} · ${span}`;
      fit(
        meta,
        time + stepBoardEnding(b),
        width - 46 - count.getComputedTextLength(),
      );
    }
    fresh = false;
  }
  return { render, reset: () => (board = null), tile: (k) => tiles[k].g };
})();
