export function withTyping(stored = "", start = "", typed = "", gap = "\n\n") {
  if (stored === start) return typed;
  return (
    stored +
    gap +
    (typed.startsWith(start) ? typed.slice(start.length).trim() : typed)
  );
}
