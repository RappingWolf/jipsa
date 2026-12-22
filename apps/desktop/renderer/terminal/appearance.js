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
const darkAnsi = {
  black: "#484f58",
  red: "#ff7b72",
  green: "#3fb950",
  yellow: "#d29922",
  blue: "#58a6ff",
  magenta: "#bc8cff",
  cyan: "#39c5cf",
  white: "#b1bac4",
  brightBlack: "#6e7681",
  brightRed: "#ffa198",
  brightGreen: "#56d364",
  brightYellow: "#e3b341",
  brightBlue: "#79c0ff",
  brightMagenta: "#d2a8ff",
  brightCyan: "#56d4dd",
  brightWhite: "#ffffff",
};
const dark = () => document.documentElement.dataset.mode === "dark";
export const terminalContrast = () => (dark() ? 4.5 : 1);
export function terminalColors() {
  const { foreground, background } = terminalTheme();
  return { foreground, background };
}
export function terminalTheme() {
  const style = getComputedStyle(document.documentElement);
  const color = (name) => style.getPropertyValue(name).trim();
  return {
    ...(dark() ? darkAnsi : ansi),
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
  const rgb = (value) =>
    `rgb(${value >> 16}, ${(value >> 8) & 255}, ${value & 255})`;
  const background = 0x444444,
    attachment = 0x79b4f9;
  const fill = rgb(background);
  const foreground = new Map([
    [rgb(0xeeeeee), ""],
    [rgb(attachment), "rgb(28, 100, 200)"],
  ]);
  // Codex truncates each channel after mixing in 2% black on a light surface.
  const channels = ["r", "g", "b"].map((c) => `round(down, ${c} * 0.98, 1)`);
  const historyFill = `rgb(from var(--surface) ${channels.join(" ")})`;

  // xterm replaces the spans again when a selection changes, without onRender.
  new MutationObserver(() => {
    const buffer = term.buffer.active;
    const rowAt = (y) => {
      const line = buffer.getLine(y);
      const cell = line?.getCell(0);
      if (cell?.getBgColor() !== background) return;
      const text = cell.getChars();
      if (text === prompt && cell.isDim()) return "prompt";
      if (
        cell.getFgColor() === attachment &&
        /^\s+\[Image #\d+\]$/.test(line.translateToString(true))
      )
        return "prompt";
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
        const color = foreground.get(style.color);
        if (color !== undefined) style.color = color;
      }
    }
  }).observe(grid, { childList: true, subtree: true });
}
