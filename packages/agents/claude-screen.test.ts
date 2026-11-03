import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import {
  claudeScreen,
  claudeScreenBounces,
  claudeScreenTimes,
} from "./claude-screen";

const title = (text: string) => `\x1b]0;${text}\x07`,
  list = title("3 awaiting input · claude agents"),
  chat = title("✳ refund-api"),
  leftKey = "\x1b[D";
function screen(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const written: string[] = [],
    state = { left: 0, strayed: 0, background: false },
    it = claudeScreen({
      write: (text) => written.push(text),
      leave: () => state.left++,
      stray: () => state.strayed++,
      background: () => state.background,
    }),
    sent = (...keys: string[]) => keys.map((key) => it.input(key));
  return { it, written, state, sent };
}

test("the agent list opened by ← on an empty prompt is left at once with Enter, repeated until the chat is back, and keys pressed meanwhile never reach the list", (t) => {
  const { it, written, state, sent } = screen(t);
  it.output(chat);
  assert.deepEqual(sent(leftKey, "\x1b[B", "\r"), [leftKey, null, null]);
  it.output(list);
  assert.deepEqual(written, ["\r"]);
  assert.deepEqual(sent("x"), [null], "typing waits until the chat is back");
  t.mock.timers.tick(claudeScreenTimes.again);
  assert.deepEqual(written, ["\r", "\r"], "Enter again while the list stays");
  it.output(chat);
  assert.deepEqual(sent("x"), ["x"]);
  assert.equal(state.left, 0);
  t.mock.timers.tick(claudeScreenTimes.hold + claudeScreenTimes.again);
  assert.deepEqual(
    written,
    ["\r", "\r"],
    "the held keys were dropped, and Enter stops once the chat is back",
  );
});

test("← on an empty prompt that opens no list only delays the next keys briefly", (t) => {
  const { written, sent } = screen(t);
  assert.deepEqual(sent(leftKey, "a", "b"), [leftKey, null, null]);
  t.mock.timers.tick(claudeScreenTimes.hold - 1);
  assert.deepEqual(written, []);
  t.mock.timers.tick(1);
  assert.deepEqual(written, ["a", "b"]);
});

test("← inside typed text moves the cursor and holds nothing", (t) => {
  const { sent } = screen(t);
  assert.deepEqual(sent("h", "i", leftKey, "!"), ["h", "i", leftKey, "!"]);
  assert.deepEqual(sent("\r", leftKey, "x"), ["\r", leftKey, null]);
});

test("in a conversation already in the background, a list right after /exit, Ctrl+C or Ctrl+Z means the person left it", (t) => {
  for (const keys of [
    ["/", "e", "x", "i", "t", "\r"],
    ["\x03", "\x03"],
    ["\x1a"],
  ]) {
    const { it, written, state, sent } = screen(t);
    state.background = true;
    it.output(chat);
    sent(...keys);
    it.output(list);
    assert.equal(state.left, 1, JSON.stringify(keys));
    assert.deepEqual(written, []);
    t.mock.timers.reset();
  }
});

test("← pressed while the AI works opens the list seconds later; whatever was typed meanwhile, the conversation is brought back, never ended", (t) => {
  for (const background of [false, true]) {
    const { it, written, state, sent } = screen(t);
    state.background = background;
    it.output(chat);
    sent(leftKey);
    t.mock.timers.tick(claudeScreenTimes.hold);
    sent("n", "e", "x", "t", "\r");
    t.mock.timers.tick(10000 - claudeScreenTimes.hold);
    it.output(list);
    assert.equal(state.left, 0, "background " + background);
    t.mock.timers.tick(claudeScreenTimes.escape);
    assert.deepEqual(written, ["\x1b"]);
    t.mock.timers.reset();
  }
});

test("a list in a conversation that is not in the background yet is never taken as leaving", (t) => {
  const { it, written, state, sent } = screen(t);
  it.output(chat);
  sent("\r");
  it.output(list);
  assert.equal(state.left, 0);
  t.mock.timers.tick(claudeScreenTimes.escape);
  assert.deepEqual(written, ["\x1b"]);
});

test("a list opened by ← when keys were not being held is left with one late Esc, which cannot start anything in the list", (t) => {
  const { it, written, state, sent } = screen(t);
  sent("a", "\x7f", leftKey);
  it.output(list);
  assert.deepEqual(written, []);
  t.mock.timers.tick(claudeScreenTimes.escape);
  assert.deepEqual(written, ["\x1b"]);
  t.mock.timers.tick(claudeScreenTimes.back);
  assert.deepEqual(written, ["\x1b"]);
  assert.equal(state.left, 0);
});

test("focus and mouse reports from the terminal do not count as keys", (t) => {
  const { it, written, state, sent } = screen(t);
  assert.deepEqual(sent(leftKey, "\x1b[I", "\x1b[<0;10;5M"), [
    leftKey,
    "\x1b[I",
    "\x1b[<0;10;5M",
  ]);
  it.output(list);
  assert.deepEqual(written, ["\r"]);
  assert.equal(state.left, 0);
});

test("after five returns in a minute, or when Esc does not bring the chat back, the list is left alone and typing works again", (t) => {
  const { it, written, sent } = screen(t);
  for (let i = 0; i < claudeScreenBounces; i++) {
    sent(leftKey);
    it.output(list);
    it.output(chat);
  }
  assert.equal(written.length, claudeScreenBounces);
  sent(leftKey);
  it.output(list);
  assert.equal(written.length, claudeScreenBounces, "no sixth Esc");
  assert.deepEqual(sent("x"), ["x"]);
  it.output(chat);
  t.mock.timers.tick(claudeScreenTimes.window);
  sent(leftKey);
  it.output(list);
  assert.equal(written.length, claudeScreenBounces + 1);
  assert.deepEqual(sent("x"), [null]);
  t.mock.timers.tick(claudeScreenTimes.back);
  const tried = written.length;
  assert.deepEqual(sent("x"), ["x"], "a list that stays is not a trap");
  t.mock.timers.tick(claudeScreenTimes.back);
  assert.equal(written.length, tried, "and Enter is no longer sent");
});

test("when the list was left alone and the person opens another conversation from it, the screen is closed; coming back to the own conversation closes nothing", (t) => {
  const { it, state, sent } = screen(t),
    stuck = () => {
      for (let i = 0; i <= claudeScreenBounces; i++) {
        it.output(chat);
        sent(leftKey);
        it.output(list);
      }
    };
  stuck();
  assert.deepEqual(sent("\x1b"), ["\x1b"]);
  it.output(title("⠂ refund-api"));
  assert.equal(
    state.strayed,
    0,
    "the own conversation, whatever its status mark",
  );
  t.mock.timers.tick(claudeScreenTimes.window);
  stuck();
  assert.deepEqual(sent("\x1b[B", "\r"), ["\x1b[B", "\r"]);
  it.output(title("✳ billing-review"));
  assert.equal(state.strayed, 1);
});

test("a list that Jipsa itself left never closes the screen, even when the conversation comes back under another name", (t) => {
  const { it, state, sent } = screen(t);
  it.output(chat);
  sent(leftKey);
  it.output(list);
  sent("\x1b[B", "\r");
  it.output(title("✳ refund-api (2)"));
  assert.equal(state.strayed, 0);
});
