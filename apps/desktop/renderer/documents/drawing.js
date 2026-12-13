import {
  $,
  button,
  dragStarted,
  element,
  error,
  mac,
  rpc,
  selected,
} from "../common.js";
import { t, uiLanguage } from "../i18n.js";
import { commandKey } from "../packages/contracts/shared.js";
import { openMacros } from "../macros/index.js";
import {
  drawingPayload,
  drawingSendMax,
  drawingShortcut,
  drawingsLimit,
  drawingsMax,
} from "../packages/documents/shared.js";

const SVG = "http://www.w3.org/2000/svg";
const colors = [
  "#e5484d",
  "#f76b15",
  "#f5c400",
  "#30a46c",
  "#0090ff",
  "#1c2024",
];
const widths = [2, 4, 7];
const icons = {
  draw: '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/>',
  select: '<path d="M6 3l12 9-5 1 3 6-3 1-3-6-4 4z"/>',
  pen: '<path d="M4 20l4-1 11-11-3-3L5 16z"/>',
  marker:
    '<path d="M5 19l3-6 8-8 3 3-8 8z"/><path d="M4 21h8" stroke-width="3"/>',
  line: '<path d="M5 19L19 5"/>',
  arrow: '<path d="M5 19L19 5"/><path d="M10 5h9v9"/>',
  rect: '<rect x="4" y="6" width="16" height="12" rx="1.5"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="8" ry="6"/>',
  text: '<path d="M6 6h12"/><path d="M12 6v13"/>',
  eraser: '<path d="M7 21h10"/><path d="M5 15l9-9 5 5-7 7H8z"/>',
  fill: '<rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor" fill-opacity=".35"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 000 12h3"/>',
  clear:
    '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
};
const toolNames = {
  select: "선택·옮기기",
  pen: "펜",
  marker: "형광펜",
  line: "직선",
  arrow: "화살표",
  rect: "네모",
  ellipse: "동그라미",
  text: "글",
  eraser: "지우개",
};
let current = null;

function svg(tag, attrs = {}) {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs))
    node.setAttribute(key, value);
  return node;
}
function iconButton(name, title, run) {
  const b = button("", run, "draw-tool");
  b.innerHTML = `<svg viewBox="0 0 24 24">${icons[name]}</svg>`;
  b.dataset.tip = title;
  b.setAttribute("aria-label", title);
  b.dataset.tool = name;
  return b;
}
function box(shape) {
  const xs = shape.points
      ? shape.points.map((p) => p[0])
      : [shape.x1, shape.x2],
    ys = shape.points ? shape.points.map((p) => p[1]) : [shape.y1, shape.y2];
  if (shape.type === "text") {
    const size = 12 + shape.width * 2;
    return {
      x: shape.x1,
      y: shape.y1 - size,
      w: Math.max(20, shape.text.length * size * 0.9),
      h: size * 1.3,
    };
  }
  const x = Math.min(...xs),
    y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
function moved(shape, dx, dy) {
  if (shape.points)
    return { ...shape, points: shape.points.map(([x, y]) => [x + dx, y + dy]) };
  return {
    ...shape,
    x1: shape.x1 + dx,
    y1: shape.y1 + dy,
    x2: shape.x2 + dx,
    y2: shape.y2 + dy,
  };
}
function scaled(shape, from, to) {
  const sx = from.w ? to.w / from.w : 1,
    sy = from.h ? to.h / from.h : 1,
    f = ([x, y]) => [from.x + (x - from.x) * sx, from.y + (y - from.y) * sy];
  if (shape.points) return { ...shape, points: shape.points.map(f) };
  const [x1, y1] = f([shape.x1, shape.y1]),
    [x2, y2] = f([shape.x2, shape.y2]);
  return { ...shape, x1, y1, x2, y2 };
}
function straight(x1, y1, x2, y2, type) {
  const dx = x2 - x1,
    dy = y2 - y1;
  if (type === "rect" || type === "ellipse") {
    const s = Math.max(Math.abs(dx), Math.abs(dy));
    return [x1 + Math.sign(dx || 1) * s, y1 + Math.sign(dy || 1) * s];
  }
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4),
    length = Math.hypot(dx, dy);
  return [x1 + Math.cos(angle) * length, y1 + Math.sin(angle) * length];
}
function draw(shape, selectedN) {
  const g = svg("g", { "data-n": shape.n }),
    stroke = shape.color,
    w = widths[shape.width - 1] ?? 4,
    fill = shape.fill ? stroke : "none";
  const line = (d, extra = {}) =>
    svg("path", {
      d,
      stroke,
      "stroke-width": w,
      fill: "none",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      ...extra,
    });
  if (shape.type === "pen" || shape.type === "marker") {
    const d = "M" + shape.points.map((p) => p.join(" ")).join(" L");
    g.append(
      line(
        d,
        shape.type === "marker"
          ? { "stroke-width": w * 4, "stroke-opacity": 0.35 }
          : {},
      ),
      svg("path", {
        d,
        stroke: "transparent",
        "stroke-width": Math.max(16, w * 4),
        fill: "none",
        class: "draw-hit",
      }),
    );
  } else if (shape.type === "line" || shape.type === "arrow") {
    const d = `M${shape.x1} ${shape.y1} L${shape.x2} ${shape.y2}`;
    g.append(
      line(d),
      svg("path", {
        d,
        stroke: "transparent",
        "stroke-width": 16,
        class: "draw-hit",
      }),
    );
    if (shape.type === "arrow") {
      const a = Math.atan2(shape.y2 - shape.y1, shape.x2 - shape.x1),
        head = 10 + w * 2,
        p = (o) =>
          [
            shape.x2 - head * Math.cos(a + o),
            shape.y2 - head * Math.sin(a + o),
          ].join(" ");
      g.append(line(`M${p(0.45)} L${shape.x2} ${shape.y2} L${p(-0.45)}`));
    }
  } else if (shape.type === "rect" || shape.type === "ellipse") {
    const b = box(shape),
      attrs = {
        stroke,
        "stroke-width": w,
        fill,
        "fill-opacity": 0.18,
        "pointer-events": "all",
        class: "draw-hit",
      };
    g.append(
      shape.type === "rect"
        ? svg("rect", {
            x: b.x,
            y: b.y,
            width: b.w,
            height: b.h,
            rx: 4,
            ...attrs,
          })
        : svg("ellipse", {
            cx: b.x + b.w / 2,
            cy: b.y + b.h / 2,
            rx: b.w / 2,
            ry: b.h / 2,
            ...attrs,
          }),
    );
  } else if (shape.type === "text") {
    const text = svg("text", {
      x: shape.x1,
      y: shape.y1,
      fill: stroke,
      "font-size": 12 + shape.width * 2,
      "font-weight": 600,
      class: "draw-hit",
    });
    text.textContent = shape.text;
    g.append(text);
  }
  if (shape.n === selectedN) {
    const b = box(shape);
    g.append(
      svg("rect", {
        x: b.x - 6,
        y: b.y - 6,
        width: b.w + 12,
        height: b.h + 12,
        class: "draw-selection",
      }),
      svg("rect", {
        x: b.x + b.w + 1,
        y: b.y + b.h + 1,
        width: 10,
        height: 10,
        class: "draw-handle",
      }),
    );
  }
  return g;
}

export function attachDrawing(work, doc) {
  current?.closeEdit?.();
  current?.keys?.close();
  const content = $("document-content");
  content.classList.remove("drawing");
  const frame = content.querySelector(".document-html"),
    host = frame || content,
    iframe = frame?.querySelector("iframe"),
    key = { work_id: work, document_id: doc.document_id, version: doc.version };
  const state = (current = {
    host,
    iframe,
    keys: null,
    key,
    shapes: [],
    past: [],
    future: [],
    tool: null,
    color: colors[0],
    width: 2,
    fill: false,
    style: "postit",
    selectedN: null,
    closeEdit: null,
    scroll: [0, 0],
    undo: () => {},
    redo: () => {},
    close: () => {},
  });
  host.classList.add("drawing-host");
  const clip = element("div", undefined, "draw-clip"),
    layer = element("div", undefined, "draw-layer"),
    canvas = svg("svg", { class: "draw-canvas" }),
    notes = element("div", undefined, "draw-notes");
  layer.append(canvas, notes);
  clip.append(layer);
  const bar = element("div", undefined, "draw-bar"),
    tools = element("div", undefined, "draw-tools"),
    start = iconButton("draw", t("그리기"), () => open(true));
  start.classList.add("draw-start");
  const send = element("div", undefined, "draw-send"),
    count = element("span"),
    sendButton = button(
      t("AI에게 보내기"),
      () => sendDrawings().catch(error),
      "draw-send-button",
    );
  send.append(count, sendButton);
  bar.append(start, tools);
  host.prepend(bar);
  host.append(clip, send);
  const local = (event) => {
    const r = host.getBoundingClientRect(),
      [sx, sy] = iframe ? state.scroll : [0, 0];
    return [event.clientX - r.left + sx, event.clientY - r.top + sy];
  };
  let saveTimer = 0;
  const save = () => {
    const shapes = state.shapes;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(
      () => rpc("document_drawing_save", { ...key, shapes }).catch(error),
      250,
    );
  };
  const commit = (next) => {
    const payload = drawingPayload(next);
    if ("error" in payload) {
      render();
      error(payload.error);
      return;
    }
    state.past.push(state.shapes);
    state.future = [];
    state.shapes = next;
    render();
    save();
  };
  const history = (from, to) => {
    if (!from.length) return;
    to.push(state.shapes);
    state.shapes = from.pop();
    state.selectedN = null;
    render();
    save();
  };
  state.undo = () => history(state.past, state.future);
  state.redo = () => history(state.future, state.past);
  const nextN = () => Math.max(0, ...state.shapes.map((s) => s.n)) + 1;
  const lineAt = (y) => {
    if (iframe) return null;
    let found = null;
    for (const block of content.querySelectorAll("[data-source-line]")) {
      if (block.offsetTop > y + 4) break;
      found = Number(block.dataset.sourceLine);
    }
    return found ?? 1;
  };
  function render() {
    const size = iframe
      ? [4000, 20000]
      : [content.scrollWidth, content.scrollHeight];
    canvas.setAttribute("width", size[0]);
    canvas.setAttribute("height", size[1]);
    layer.style.transform = iframe
      ? `translate(${-state.scroll[0]}px,${-state.scroll[1]}px)`
      : "";
    state.closeEdit?.();
    canvas.replaceChildren(
      ...state.shapes.map((s) => draw(s, state.selectedN)),
    );
    notes.replaceChildren();
    for (const shape of state.shapes) {
      const b = box(shape),
        badge = button(String(shape.n), () => editNote(shape.n), "draw-badge");
      badge.style.left = b.x - 11 + "px";
      badge.style.top = b.y - 11 + "px";
      badge.style.background = shape.color;
      badge.title = t("말 적기");
      notes.append(badge);
      if (shape.note?.text) {
        const note = element(
          "div",
          shape.note.text,
          "draw-note " + (shape.note.style || "postit"),
        );
        const [dx, dy] = noteSpot(shape.note);
        note.style.left = b.x + dx + "px";
        note.style.top = b.y + dy + "px";
        if (shape.note.opacity)
          note.style.setProperty("--note-opacity", String(shape.note.opacity));
        note.onclick = () => editNote(shape.n);
        note.onpointerdown = (down) => dragNote(shape, note, down);
        notes.append(note);
        if (Number.isFinite(shape.note.dx)) linkNote(shape, b, note);
        else keepInView(note, b);
      }
    }
    count.textContent =
      t("그림") + " " + state.shapes.length + (uiLanguage === "en" ? "" : "개");
    send.hidden = !state.shapes.length;
    for (const b of tools.querySelectorAll("[data-tool]"))
      b.classList.toggle("on", b.dataset.tool === state.tool);
    for (const b of tools.querySelectorAll("[data-color]"))
      b.classList.toggle("on", b.dataset.color === state.color);
    for (const b of tools.querySelectorAll("[data-width]"))
      b.classList.toggle("on", Number(b.dataset.width) === state.width);
    tools.querySelector(".draw-fill")?.classList.toggle("on", state.fill);
  }
  function noteSpot(note) {
    return Number.isFinite(note?.dx) ? [note.dx, note.dy] : [14, -8];
  }
  function linkNote(shape, b, note) {
    const n = {
        x: parseFloat(note.style.left),
        y: parseFloat(note.style.top),
        w: note.offsetWidth,
        h: note.offsetHeight,
      },
      near = (r, x, y) => [
        Math.max(r.x, Math.min(x, r.x + r.w)),
        Math.max(r.y, Math.min(y, r.y + r.h)),
      ],
      to = near(n, b.x + b.w / 2, b.y + b.h / 2),
      from = near(b, to[0], to[1]);
    if (Math.hypot(to[0] - from[0], to[1] - from[1]) < 12) return;
    canvas.append(
      svg("path", {
        d: `M${from[0]} ${from[1]} L${to[0]} ${to[1]}`,
        stroke: shape.color,
        class: "draw-link",
      }),
    );
  }
  function dragNote(shape, note, down) {
    if (down.button !== 0) return;
    const x = parseFloat(note.style.left),
      y = parseFloat(note.style.top);
    let dragged = false;
    const move = (next) => {
      const dx = next.clientX - down.clientX,
        dy = next.clientY - down.clientY;
      if (!dragged && !dragStarted(dx, dy)) return;
      dragged = true;
      note.classList.add("dragging");
      note.style.left = x + dx + "px";
      note.style.top = y + dy + "px";
    };
    const up = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      if (!dragged) return;
      const b = box(shape);
      commit(
        state.shapes.map((s) =>
          s.n === shape.n
            ? {
                ...s,
                note: {
                  ...s.note,
                  dx: parseFloat(note.style.left) - b.x,
                  dy: parseFloat(note.style.top) - b.y,
                },
              }
            : s,
        ),
      );
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
  }
  function keepInView(node, b) {
    const area = clip.getBoundingClientRect(),
      pane = $("documents-pane").getBoundingClientRect(),
      toolbar = bar.getBoundingClientRect(),
      r = node.getBoundingClientRect(),
      right =
        Math.min(area.right, toolbar.width ? toolbar.left : area.right) - 8,
      bottom = Math.min(area.bottom, iframe ? area.bottom : pane.bottom) - 8;
    if (r.right > right)
      node.style.left =
        Math.max(
          b.x - r.width - 14,
          area.left - r.left + parseFloat(node.style.left),
        ) + "px";
    if (r.bottom > bottom)
      node.style.top = Math.max(0, b.y - r.height - 14) + "px";
  }
  function editNote(n) {
    state.closeEdit?.();
    notes.querySelector(".draw-edit")?.remove();
    const shape = state.shapes.find((s) => s.n === n);
    if (!shape) return;
    const b = box(shape),
      edit = element("div", undefined, "draw-edit"),
      area = element("textarea"),
      styles = element("div", undefined, "draw-edit-styles"),
      fade = element("label", t("투명도"), "draw-edit-opacity"),
      opacity = element("input"),
      [dx, dy] = noteSpot(shape.note),
      seeThrough = shape.note?.opacity || 1;
    const before = shape.note?.style || state.style;
    let style = before;
    opacity.type = "range";
    opacity.min = "20";
    opacity.max = "100";
    opacity.value = String(Math.round(seeThrough * 100));
    const percent = element("span", opacity.value + "%");
    opacity.oninput = () => {
      percent.textContent = opacity.value + "%";
      edit.classList.add("fading");
      edit.style.setProperty("--note-opacity", String(opacity.value / 100));
    };
    fade.append(opacity, percent);
    area.value = shape.note?.text || "";
    area.placeholder = "#" + n + " " + t("에 할 말");
    for (const [value, label] of [
      ["postit", t("포스트잇")],
      ["plain", t("글만")],
    ]) {
      const choice = button(label, () => {
        style = value;
        for (const c of styles.children) c.classList.toggle("on", c === choice);
        area.focus();
      });
      choice.classList.toggle("on", value === style);
      choice.onmousedown = (event) => event.preventDefault();
      styles.append(choice);
    }
    edit.append(area, styles, fade);
    edit.style.left = b.x + dx + "px";
    edit.style.top = b.y + dy + "px";
    notes.append(edit);
    keepInView(edit, b);
    area.focus();
    const done = () => {
      if (state.closeEdit !== done) return;
      state.closeEdit = null;
      const text = area.value.trim(),
        see = Number(opacity.value) / 100;
      edit.remove();
      state.style = style;
      if (
        text === (shape.note?.text || "") &&
        style === before &&
        see === seeThrough
      )
        return;
      commit(
        state.shapes.map((s) =>
          s.n === n
            ? {
                ...s,
                note: text
                  ? {
                      ...s.note,
                      text,
                      style,
                      opacity: see < 1 ? see : undefined,
                    }
                  : undefined,
              }
            : s,
        ),
      );
    };
    state.closeEdit = done;
    area.onblur = opacity.onblur = (blur) => {
      edit.classList.remove("fading");
      if (!edit.contains(blur.relatedTarget)) done();
    };
    area.onkeydown = (event) => {
      if (event.key === "Escape") area.blur();
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        area.blur();
      }
    };
  }
  function writeText(x, y) {
    const input = element("input", undefined, "draw-text-input");
    input.style.left = x + "px";
    input.style.top = y - 18 + "px";
    input.style.color = state.color;
    notes.append(input);
    input.focus();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      state.closeEdit = null;
      const text = input.value.trim();
      input.remove();
      if (text)
        commit([
          ...state.shapes,
          {
            n: nextN(),
            type: "text",
            color: state.color,
            width: state.width,
            x1: x,
            y1: y,
            x2: x,
            y2: y,
            text,
            line: lineAt(y),
          },
        ]);
    };
    state.closeEdit = finish;
    input.onblur = finish;
    input.onkeydown = (event) => {
      if (event.isComposing) return;
      if (event.key === "Enter") finish();
      if (event.key === "Escape") {
        input.value = "";
        finish();
      }
    };
  }
  clip.onpointerdown = (down) => {
    if (
      !state.tool ||
      down.button !== 0 ||
      down.target.closest(".draw-badge,.draw-note,.draw-edit,.draw-text-input")
    )
      return;
    down.preventDefault();
    const [x, y] = local(down),
      hit = down.target.closest("[data-n]"),
      hitN = hit ? Number(hit.dataset.n) : null;
    if (state.tool === "eraser") {
      if (hitN !== null) commit(state.shapes.filter((s) => s.n !== hitN));
      return;
    }
    if (state.tool !== "select" && state.shapes.length >= drawingsMax)
      return error(drawingsLimit);
    if (state.tool === "text") {
      writeText(x, y);
      return;
    }
    if (state.tool === "select") {
      const handle = down.target.classList.contains("draw-handle");
      state.selectedN = handle ? state.selectedN : hitN;
      render();
      const shape = state.shapes.find((s) => s.n === state.selectedN);
      if (!shape) return;
      const from = box(shape);
      let next = shape;
      const move = (event) => {
        const [mx, my] = local(event);
        next = handle
          ? scaled(shape, from, {
              ...from,
              w: Math.max(8, from.w + mx - x),
              h: Math.max(8, from.h + my - y),
            })
          : moved(shape, mx - x, my - y);
        state.shapes = state.shapes.map((s) => (s.n === shape.n ? next : s));
        render();
      };
      const up = () => {
        removeEventListener("pointermove", move);
        removeEventListener("pointerup", up);
        removeEventListener("pointercancel", up);
        state.shapes = state.shapes.map((s) => (s.n === shape.n ? shape : s));
        if (next !== shape)
          commit(state.shapes.map((s) => (s.n === shape.n ? next : s)));
      };
      addEventListener("pointermove", move);
      addEventListener("pointerup", up);
      addEventListener("pointercancel", up);
      return;
    }
    const shape = {
      n: nextN(),
      type: state.tool,
      color: state.color,
      width: state.width,
      fill: state.fill,
    };
    if (state.tool === "pen" || state.tool === "marker")
      shape.points = [[x, y]];
    else Object.assign(shape, { x1: x, y1: y, x2: x, y2: y });
    const before = state.shapes;
    const move = (event) => {
      const [mx, my] = local(event);
      if (shape.points) shape.points.push([mx, my]);
      else
        [shape.x2, shape.y2] = event.shiftKey
          ? straight(x, y, mx, my, shape.type)
          : [mx, my];
      state.shapes = [...before, { ...shape }];
      render();
    };
    const up = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      state.shapes = before;
      const b = box(shape);
      if (shape.points ? shape.points.length < 2 : b.w < 3 && b.h < 3)
        return render();
      commit([...before, { ...shape, line: lineAt(b.y) }]);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
  };
  function open(on) {
    state.tool = on ? state.tool || "pen" : null;
    state.selectedN = null;
    bar.classList.toggle("open", on);
    host.classList.toggle("drawing", on);
    render();
    if (!on) start.focus({ preventScroll: true });
  }
  state.close = () => open(false);
  for (const tool of Object.keys(toolNames))
    tools.append(
      iconButton(tool, t(toolNames[tool]), () => {
        state.tool = tool;
        state.selectedN = null;
        render();
      }),
    );
  tools.append(element("hr"));
  for (const color of colors) {
    const swatch = button(
      "",
      () => {
        state.color = color;
        render();
      },
      "draw-color",
    );
    swatch.dataset.color = color;
    swatch.style.setProperty("--swatch", color);
    swatch.dataset.tip = t("색");
    swatch.setAttribute("aria-label", t("색"));
    tools.append(swatch);
  }
  tools.append(element("hr"));
  widths.forEach((w, i) => {
    const thick = button(
      "",
      () => {
        state.width = i + 1;
        render();
      },
      "draw-width",
    );
    thick.dataset.width = i + 1;
    thick.style.setProperty("--dot", w + 2 + "px");
    thick.dataset.tip = [t("가늘게"), t("보통"), t("굵게")][i];
    thick.setAttribute("aria-label", thick.dataset.tip);
    tools.append(thick);
  });
  const fill = iconButton("fill", t("채우기"), () => {
    state.fill = !state.fill;
    render();
  });
  fill.classList.add("draw-fill");
  delete fill.dataset.tool;
  tools.append(fill, element("hr"));
  for (const [name, title, run] of [
    ["undo", t("되돌리기") + (mac ? " · ⌘Z" : " · Ctrl+Z"), () => state.undo()],
    [
      "redo",
      t("다시 하기") + (mac ? " · ⇧⌘Z" : " · Ctrl+Y"),
      () => state.redo(),
    ],
    ["clear", t("모두 지우기"), () => state.shapes.length && commit([])],
    ["close", t("그리기 닫기"), () => open(false)],
  ]) {
    const b = iconButton(name, title, run);
    delete b.dataset.tool;
    tools.append(b);
  }
  const headerBottom = () =>
    iframe
      ? 0
      : (document
          .querySelector("#documents-pane .document-heading")
          ?.getBoundingClientRect().bottom ?? 0);
  async function sendDrawings() {
    const sid = selected;
    if (!sid) throw Error(t("그림을 보낼 대화를 먼저 고르세요."));
    const pane = $("documents-pane"),
      marks = [];
    if (state.shapes.length > drawingSendMax)
      throw Error(t(`보낼 그림을 1~${drawingSendMax}개 고르세요`));
    host.classList.add("capturing");
    try {
      for (const shape of [...state.shapes].sort((a, b) => a.n - b.n)) {
        const b = box(shape),
          pad = 48,
          area = {
            x: b.x - pad,
            y: b.y - pad,
            w: b.w + pad * 2,
            h: b.h + pad * 2,
          };
        if (iframe) {
          iframe.contentWindow.postMessage(
            { jipsaScrollTo: [0, Math.max(0, area.y)] },
            "*",
          );
          await new Promise((r) => setTimeout(r, 150));
        } else {
          const top =
            host.getBoundingClientRect().top +
            area.y -
            pane.getBoundingClientRect().top;
          pane.scrollTop +=
            top - headerBottom() + pane.getBoundingClientRect().top - 8;
        }
        render();
        await new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        );
        const r = host.getBoundingClientRect(),
          view = pane.getBoundingClientRect(),
          [sx, sy] = iframe ? state.scroll : [0, 0],
          left = Math.max(view.left, r.left + area.x - sx),
          top = Math.max(view.top, headerBottom(), r.top + area.y - sy),
          right = Math.min(view.right, r.left + area.x - sx + area.w),
          bottom = Math.min(view.bottom, r.top + area.y - sy + area.h);
        const { path } = await window.jipsa.capture(sid, {
          x: left,
          y: top,
          width: right - left,
          height: bottom - top,
        });
        marks.push({
          n: shape.n,
          line: shape.line,
          text: shape.note?.text || "",
          image: path,
        });
      }
    } finally {
      host.classList.remove("capturing");
    }
    const result = await rpc("document_drawing_prepare", {
      ...key,
      marks,
      language: uiLanguage,
    });
    await openMacros(null, result);
  }
  render();
  rpc("document_drawing", key)
    .then((saved) => {
      if (current !== state || !host.isConnected) return;
      state.shapes = saved.shapes;
      render();
    })
    .catch(error);
}
const heading = document.querySelector("#documents-pane .document-heading");
if (heading)
  new ResizeObserver(() =>
    $("documents-pane").style.setProperty(
      "--document-heading",
      heading.getBoundingClientRect().bottom -
        $("documents-pane").getBoundingClientRect().top +
        "px",
    ),
  ).observe(heading);
addEventListener(
  "keydown",
  (event) => {
    const state = current;
    if (!state?.host.offsetParent || document.querySelector("dialog:modal"))
      return;
    const drawing = state.host.classList.contains("drawing");
    if (
      event.target.closest?.(
        drawing
          ? "input,textarea:not(.xterm-helper-textarea),select,[contenteditable]"
          : "input,textarea,select,[contenteditable]",
      )
    )
      return;
    const action = commandKey(event, mac) && drawingShortcut(event, mac);
    if (action) {
      event.preventDefault();
      event.stopPropagation();
      state[action]();
    } else if (drawing && event.key === "Escape") state.close();
  },
  true,
);
addEventListener("message", (event) => {
  const state = current;
  if (!state?.iframe || event.source !== state.iframe.contentWindow) return;
  if (event.data?.jipsaDrawingKeys && !state.keys && event.ports[0]) {
    state.keys = event.ports[0];
    state.keys.onmessage = ({ data: action }) => {
      if (
        (action === "undo" || action === "redo") &&
        current === state &&
        document.activeElement === state.iframe &&
        state.host.offsetParent &&
        navigator.userActivation.isActive
      )
        state[action]();
    };
  }
  if (!Array.isArray(event.data?.jipsaScroll)) return;
  state.scroll = event.data.jipsaScroll.map(Number);
  state.host.querySelector(".draw-layer").style.transform =
    `translate(${-state.scroll[0]}px,${-state.scroll[1]}px)`;
});
