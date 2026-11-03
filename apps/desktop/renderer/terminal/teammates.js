function panel(term) {
  const buffer = term.buffer.active,
    lines = [];
  for (let y = buffer.viewportY; y < buffer.viewportY + term.rows; y++)
    lines.push(buffer.getLine(y)?.translateToString(true) ?? "");
  const row = (line) => /^\s*(❯)?\s*\S\s+(\S+)(?:\s|$)/.exec(line),
    main = lines.findLastIndex((line) => row(line)?.[2] === "main");
  if (main < 0) return null;
  const rows = [];
  for (let y = main; y < lines.length && row(lines[y]); y++)
    rows.push(row(lines[y]));
  return {
    names: rows.map((found) => found[2]),
    at: rows.findIndex((found) => found[1]),
  };
}
const next = (term, ok) =>
  new Promise((resolve) => {
    const done = (value) => {
      clearTimeout(timer);
      watch.dispose();
      resolve(value);
    };
    const watch = term.onWriteParsed(() => {
      const now = panel(term);
      if (now && ok(now)) done(now);
    });
    const timer = setTimeout(() => done(null), 1000);
  });
export async function openTeammate(term, send, name) {
  const arrow = (down) =>
    send(
      "\x1b" +
        (term.modes.applicationCursorKeysMode ? "O" : "[") +
        (down ? "B" : "A"),
    );
  let now = panel(term);
  if (!now) {
    arrow(true);
    now = await next(term, () => true);
  }
  const target = now?.names.indexOf(name) ?? -1;
  if (target < 0) return false;
  for (let step = 0; step <= now.names.length && now.at !== target; step++) {
    const before = now.at;
    arrow(before < target);
    now = await next(term, (seen) => seen.at !== before);
    if (!now || now.names[target] !== name) return false;
  }
  if (now.at !== target) return false;
  send("\r");
  return true;
}
