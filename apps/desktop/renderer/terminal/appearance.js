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
