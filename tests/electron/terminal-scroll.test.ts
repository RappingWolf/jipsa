import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
const { attachTerminalScroll } = require(
  join(__dirname, "../../apps/desktop/renderer/terminal/scroll.js"),
);

function fixture(viewportY = 100) {
  const buffer = { baseY: 100, viewportY };
  const events: Record<string, () => void> = {};
  const term = {
    buffer: { active: buffer },
    onScroll: () => {},
    scrollToBottom: () => {
      buffer.viewportY = buffer.baseY;
    },
    scrollToLine: (line: number) => {
      buffer.viewportY = Math.min(line, buffer.baseY);
    },
  };
  const scroll = attachTerminalScroll(
    term,
    {
      addEventListener: (event: string, handler: () => void) => {
        events[event] = handler;
      },
    },
    () => {},
  );
  return { buffer, events, scroll, term };
}

test("output redraw and resize keep a following viewport at the bottom", () => {
  const { buffer, scroll } = fixture();
  const restore = scroll.capture();
  buffer.baseY = 120;
  buffer.viewportY = 0;
  restore();
  assert.equal(buffer.viewportY, 120);
});

test("reading history preserves position and explicit bottom resumes following", () => {
  const { buffer, scroll } = fixture(30);
  const restore = scroll.capture();
  buffer.baseY = 120;
  buffer.viewportY = 0;
  restore();
  assert.equal(buffer.viewportY, 30);
  scroll.bottom();
  assert.equal(buffer.viewportY, 120);
});

test("user scrolling during asynchronous output takes priority over captured position", () => {
  const { buffer, events, scroll } = fixture();
  const restore = scroll.capture();
  events.wheel();
  buffer.viewportY = 40;
  restore();
  assert.equal(buffer.viewportY, 40);
  const reading = scroll.capture();
  scroll.bottom();
  reading();
  assert.equal(buffer.viewportY, 100);
});

test("switching terminal buffers never restores a position from the other buffer", () => {
  const { scroll, term } = fixture(30);
  const restore = scroll.capture();
  term.buffer.active = { baseY: 0, viewportY: 0 };
  restore();
  assert.equal(term.buffer.active.viewportY, 0);
});
