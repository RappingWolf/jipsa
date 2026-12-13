const ansi = {
  black: "#24292f",
  red: "#cf222e",
  green: "#116329",
  yellow: "#4d2d00",
  blue: "#0969da",
  magenta: "#8250df",
  cyan: "#1b7c83",
  white: "#6e7781",
  brightBlack: "#57606a",
  brightRed: "#a40e26",
  brightGreen: "#1a7f37",
  brightYellow: "#633c01",
  brightBlue: "#218bff",
  brightMagenta: "#a475f9",
  brightCyan: "#3192aa",
  brightWhite: "#8c959f",
};
export function terminalColors() {
  const { foreground, background } = terminalTheme();
  return { foreground, background };
}
export function terminalTheme() {
  const style = getComputedStyle(document.documentElement);
  const color = (name) => style.getPropertyValue(name).trim();
  return {
    ...ansi,
    background: color("--surface"),
    foreground: color("--ink"),
    cursor: color("--accent"),
    selectionBackground: color("--progress-line"),
    selectionInactiveBackground: color("--progress-soft"),
    selectionForeground: color("--ink"),
  };
}

// Codex falls back to light grey on dark grey when its initial OSC colour
// query times out. Only adjust submitted prompts, never the underlying PTY.
export function attachCodexHistory(term, prompt) {
  const grid = term.element.querySelector(".xterm-rows");
  const grey = (value) => `rgb(${value}, ${value}, ${value})`;
  const background = 68;
  const fill = grey(background),
    ink = grey(238);
  // Codex truncates each channel after mixing in 2% black on a light surface.
  const channels = ["r", "g", "b"].map((c) => `round(down, ${c} * 0.98, 1)`);
  const historyFill = `rgb(from var(--surface) ${channels.join(" ")})`;

  // xterm replaces the spans again when a selection changes, without onRender.
  new MutationObserver(() => {
    const buffer = term.buffer.active;
    const rowAt = (y) => {
      const line = buffer.getLine(y);
      const cell = line?.getCell(0);
      if (cell?.getBgColor() !== background * 0x010101) return;
      const text = cell.getChars();
      if (text === prompt && cell.isDim()) return "prompt";
      if (line.isWrapped || !text.trim()) return "padding";
    };
    let y = buffer.viewportY;
    while (y > 0 && rowAt(y) === "padding") y--;
    let submitted = rowAt(y) === "prompt";
    for (let i = 0; i < grid.children.length; i++) {
      const line = buffer.viewportY + i;
      const row = rowAt(line);
      if (!row) {
        submitted = false;
        continue;
      }
      submitted ||= row === "prompt" || rowAt(line + 1) === "prompt";
      if (!submitted) continue;
      for (const { style } of grid.children[i].children) {
        if (style.backgroundColor !== fill) continue;
        style.backgroundColor = historyFill;
        if (style.color === ink) style.color = "var(--ink)";
      }
    }
  }).observe(grid, { childList: true, subtree: true });
}
