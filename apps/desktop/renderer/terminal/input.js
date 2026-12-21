import { agents } from "../packages/agents/shared.js";
const promptPrefix = new RegExp(
  `^\\s*[${Object.values(agents)
    .map((agent) => agent.prompt ?? "")
    .join("")}]\\s`,
);
export function attachTerminalInput(term, send) {
  let enter,
    committed = "",
    emptyCommit = false,
    queuedEnter = "",
    timer = 0;
  const flushEnter = () => {
    clearTimeout(timer);
    committed = "";
    emptyCommit = false;
    if (queuedEnter) send(queuedEnter);
    queuedEnter = "";
  };
  term.textarea.addEventListener("compositionend", (event) => {
    emptyCommit = false;
    if (!queuedEnter) committed += event.data;
    clearTimeout(timer);
    timer = setTimeout(flushEnter, 0);
  });
  term.onKey(({ key, domEvent }) => {
    enter =
      key === "\r" &&
      domEvent.key === "Enter" &&
      !domEvent.altKey &&
      !domEvent.ctrlKey &&
      !domEvent.metaKey
        ? domEvent
        : null;
    if (emptyCommit && enter?.type === "keydown") {
      send(committed);
      flushEnter();
    }
    if (committed && enter?.type === "keypress") enter.preventDefault();
  });
  term.onData((data) => {
    if (/^\x1b\[<\d+;(?!\d+;\d+[mM]$)/.test(data)) return;
    emptyCommit =
      !data && !!committed && term.textarea.value.endsWith(committed);
    if (emptyCommit) return;
    const input = enter?.shiftKey && data === "\r" ? "\x1b\r" : data;
    const defer = committed && enter?.type === "keypress" && data === "\r";
    enter = null;
    if (defer) {
      queuedEnter += input;
      return;
    }
    if (!committed || !input.startsWith(committed)) return send(input);
    const end = queuedEnter ? committed.length : input.length;
    send(input.slice(0, end));
    flushEnter();
    if (end < input.length) send(input.slice(end));
  });
}

function terminalPromptStart(line, agent) {
  const prompt = agents[agent]?.prompt ?? null;
  if (!prompt) return -1;
  const text = line.translateToString(false);
  const prefix = text.match(promptPrefix);
  return prefix && prefix[0].trim() === prompt ? prefix[0].length : -1;
}

export function isTerminalPlaceholder(line, cursorX, agent) {
  if (terminalPromptStart(line, agent) !== cursorX) return false;
  let hasText = false;
  for (let x = cursorX; x < line.length; x++) {
    const cell = line.getCell(x);
    if (!cell?.getChars().trim()) continue;
    hasText = true;
    if (!cell.isDim() && cell.isFgDefault()) return false;
  }
  return hasText;
}

export function compositionRest(line, cursorX, agent) {
  return line && !isTerminalPlaceholder(line, cursorX, agent)
    ? line.translateToString(true, cursorX)
    : "";
}

export function attachInputPresentation(term, agent) {
  const kind = typeof agent === "function" ? agent : () => agent;
  const screen = term.element.querySelector(".xterm-screen");
  const composition = term.element.querySelector(".composition-view");
  const band = document.createElement("div");
  band.className = "terminal-input-band";
  band.setAttribute("aria-hidden", "true");
  band.hidden = true;
  screen.prepend(band);
  const cursor = () => {
    const buffer = term.buffer.active;
    const x = buffer.cursorX;
    const y = buffer.baseY + buffer.cursorY;
    const line = buffer.getLine(y);
    const agent = kind();
    const start = line ? terminalPromptStart(line, agent) : -1;
    return {
      x,
      y: y - buffer.viewportY,
      prompt: start >= 0,
      placeholder: start === x && isTerminalPlaceholder(line, x, agent),
      rest: compositionRest(line, x, agent),
    };
  };
  let rendered = cursor();
  const paintComposition = () => {
    const { x, y, placeholder, rest } = rendered;
    const width = screen.clientWidth;
    const left = (width * Math.min(x, term.cols - 1)) / term.cols;
    screen.style.setProperty("--ime-left", left + "px");
    screen.style.setProperty(
      "--ime-top",
      (screen.clientHeight * y) / term.rows + "px",
    );
    composition.style.setProperty("--ime-cover-width", width - left + "px");
    composition.classList.toggle("ime-placeholder", placeholder);
    composition.dataset.rest = rest;
  };
  const paint = () => {
    if (term.modes.synchronizedOutputMode) return;
    rendered = cursor();
    if (composition.classList.contains("active")) paintComposition();
    const { prompt, y: visibleY } = rendered;
    const valid = prompt && visibleY >= 0 && visibleY < term.rows;
    band.hidden = !valid;
    if (!valid) return;
    const height = screen.clientHeight / term.rows;
    band.style.top = Math.max(0, visibleY * height - 4) + "px";
    band.style.height = height + 8 + "px";
  };
  term.onRender(paint);
  term.onScroll(paint);
  term.onResize(paint);
  let reentering = false,
    reenteredAt = 0;
  for (const type of ["blur", "focus"])
    term.textarea.addEventListener(
      type,
      (event) => {
        if (reentering) event.stopImmediatePropagation();
      },
      true,
    );
  const reenter = () => {
    if (
      reentering ||
      Date.now() - reenteredAt < 3000 ||
      composition.classList.contains("active")
    )
      return;
    reentering = true;
    term.textarea.blur();
    if (!document.activeElement || document.activeElement === document.body)
      term.focus();
    window.jipsa
      .refocus()
      .catch(() => {})
      .finally(() => {
        reentering = false;
        reenteredAt = Date.now();
      });
  };
  globalThis.addEventListener?.("focus", (event) => {
    if (
      event.target === event.currentTarget &&
      document.activeElement === term.textarea
    )
      reenter();
  });
  term.textarea.addEventListener(
    "keydown",
    (event) => {
      if (
        event.keyCode !== 229 &&
        !event.isComposing &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        /^[\u3131-\u318e]$/.test(event.key ?? "")
      ) {
        reenter();
      }
    },
    true,
  );
  term.textarea.addEventListener(
    "compositionstart",
    () => {
      const end = term.textarea.value.length;
      if (term.textarea.selectionStart !== end)
        term.textarea.setSelectionRange(end, end);
    },
    true,
  );
  term.textarea.addEventListener("compositionstart", paintComposition);
  term.textarea.addEventListener("compositionend", () =>
    composition.classList.remove("ime-placeholder"),
  );
  term.textarea.addEventListener("blur", () =>
    composition.classList.remove("ime-placeholder"),
  );
}
