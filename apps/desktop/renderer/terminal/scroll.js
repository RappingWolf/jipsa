export function attachTerminalScroll(term, host, changed) {
  let revision = 0;
  for (const event of ["wheel", "pointerdown", "touchstart", "keydown"])
    host.addEventListener(event, () => revision++, {
      capture: true,
      passive: true,
    });
  term.onScroll(changed);
  return {
    bottom() {
      revision++;
      term.scrollToBottom();
      changed();
    },
    capture() {
      const buffer = term.buffer.active;
      const line = buffer.viewportY;
      const following = line >= buffer.baseY;
      const capturedRevision = revision;
      return () => {
        if (revision === capturedRevision && term.buffer.active === buffer) {
          if (following) term.scrollToBottom();
          else term.scrollToLine(line);
        }
        changed();
      };
    },
  };
}
