import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
const api = require(
  join(__dirname, "../../apps/desktop/renderer/terminal/input.js"),
);
test("Shift+Enter translation preserves committed Korean before newline and leaves ordinary input unchanged", () => {
  let onKey: (event: any) => void = () => {};
  let onData: (data: string) => void = () => {};
  const sent: string[] = [];
  api.attachTerminalInput(
    {
      textarea: new EventTarget(),
      onKey: (handler: typeof onKey) => {
        onKey = handler;
      },
      onData: (handler: typeof onData) => {
        onData = handler;
      },
    },
    (data: string) => sent.push(data),
  );
  onData("구");
  onData("나");
  onKey({ key: "\r", domEvent: { key: "Enter", shiftKey: true } });
  onData("\r");
  onData("다음");
  onKey({ key: "\r", domEvent: { key: "Enter", shiftKey: false } });
  onData("\r");
  onKey({
    key: "\x1b\r",
    domEvent: { key: "Enter", shiftKey: true, altKey: true },
  });
  onData("\x1b\r");
  onData("\x1b[200~붙여넣기\x1b[201~");
  assert.deepEqual(sent, [
    "구",
    "나",
    "\x1b\r",
    "다음",
    "\r",
    "\x1b\r",
    "\x1b[200~붙여넣기\x1b[201~",
  ]);
});
test("a Shift+Enter keypress between two IME commits stays between them when xterm sends both at once", () => {
  const textarea = new EventTarget();
  const sent: string[] = [];
  let key: (event: any) => void = () => {};
  let data: (text: string) => void = () => {};
  api.attachTerminalInput(
    {
      textarea,
      onKey: (handler: typeof key) => (key = handler),
      onData: (handler: typeof data) => (data = handler),
    },
    (text: string) => sent.push(text),
  );
  const commit = (text: string) =>
    textarea.dispatchEvent(
      Object.assign(new Event("compositionend"), { data: text }),
    );
  commit("끝");
  const domEvent = Object.assign(new Event("keypress", { cancelable: true }), {
    key: "Enter",
    shiftKey: true,
  });
  key({ key: "\r", domEvent });
  data("\r");
  assert.equal(domEvent.defaultPrevented, true);
  commit("다");
  data("끝다");
  assert.deepEqual(sent, ["끝", "\x1b\r", "다"]);
});
test("Enter recovers an empty xterm commit only for text confirmed by the IME and the textarea", () => {
  for (const [text, value, expected] of [
    ["끝", "맨끝", "끝\r"],
    ["", "맨끝", "\r"],
    ["끝", "맨", "\r"],
  ]) {
    const textarea = Object.assign(new EventTarget(), { value });
    let key: (event: any) => void = () => {};
    let data: (text: string) => void = () => {};
    let sent = "";
    api.attachTerminalInput(
      {
        textarea,
        onKey: (handler: typeof key) => (key = handler),
        onData: (handler: typeof data) => (data = handler),
      },
      (input: string) => (sent += input),
    );
    textarea.dispatchEvent(
      Object.assign(new Event("compositionend"), { data: text }),
    );
    data("");
    assert.equal(sent, "");
    key({ key: "\r", domEvent: { type: "keydown", key: "Enter" } });
    data("\r");
    assert.equal(sent, expected);
  }
});
test("a mouse report whose position is not a number never reaches the CLI, and ordinary mouse reports still do", () => {
  let onData: (data: string) => void = () => {};
  const sent: string[] = [];
  api.attachTerminalInput(
    {
      textarea: new EventTarget(),
      onKey: () => {},
      onData: (handler: typeof onData) => {
        onData = handler;
      },
    },
    (data: string) => sent.push(data),
  );
  onData("\x1b[<32;NaN;NaNM");
  onData("\x1b[<0;NaN;NaNm");
  onData("\x1b[<0;12;5M");
  onData("\x1b[<0;12;5m");
  assert.deepEqual(sent, ["\x1b[<0;12;5M", "\x1b[<0;12;5m"]);
});
function line(text: string, dimFrom: number, greyFrom = Infinity) {
  return {
    length: text.length,
    translateToString: (_trim?: boolean, start = 0) => text.slice(start),
    getCell: (x: number) => ({
      getChars: () => text[x] ?? "",
      isDim: () => x >= dimFrom,
      isFgDefault: () => x < greyFrom,
    }),
  };
}
test("Korean preedit hides a dim or grey CLI placeholder or suggestion, never ordinary text or mid-line edits", () => {
  assert.equal(
    api.isTerminalPlaceholder(
      line("› Ask Codex to do anything", 2),
      2,
      "codex",
    ),
    true,
  );
  assert.equal(
    api.isTerminalPlaceholder(line("❯ Try a question", 2), 2, "claude"),
    true,
  );
  assert.equal(
    api.isTerminalPlaceholder(line("› 기존 입력", 99), 2, "codex"),
    false,
  );
  assert.equal(
    api.isTerminalPlaceholder(line("› 기존 입력", 2), 5, "codex"),
    false,
  );
  assert.equal(
    api.isTerminalPlaceholder(line("output: dim text", 0), 0, "codex"),
    false,
  );
  assert.equal(api.isTerminalPlaceholder(line("› ", 2), 2, "codex"), false);
  assert.equal(
    api.isTerminalPlaceholder(
      line("❯ 오늘 내 캘린더 일정 알려줘", 99, 2),
      2,
      "claude",
    ),
    true,
  );
});
test("Korean preedit in the middle of a line shows the text right of the cursor after it, never a placeholder", () => {
  assert.equal(
    api.compositionRest(line("❯ flow chart", 99), 7, "claude"),
    "chart",
  );
  assert.equal(
    api.compositionRest(line("❯ Try a question", 2), 2, "claude"),
    "",
  );
  assert.equal(api.compositionRest(undefined, 2, "claude"), "");
});
test("preedit presentation ends on composition commit and blur without writing terminal data", () => {
  const classes = new Set(),
    handlers: any = {},
    composition = {
      dataset: {} as Record<string, string>,
      style: { setProperty: () => {} },
      classList: {
        toggle: (name: string, on: boolean) =>
          on ? classes.add(name) : classes.delete(name),
        remove: (name: string) => classes.delete(name),
      },
    };
  const screen = {
      prepend: () => {},
      clientWidth: 640,
      clientHeight: 320,
      style: { setProperty: () => {} },
    },
    band = { setAttribute: () => {}, style: {}, hidden: true };
  const term = {
    cols: 80,
    rows: 16,
    element: {
      querySelector: (selector: string) =>
        selector === ".xterm-screen" ? screen : composition,
      addEventListener: () => {},
    },
    buffer: {
      active: {
        baseY: 0,
        viewportY: 0,
        cursorY: 0,
        cursorX: 2,
        getLine: () => line("› Ask Codex", 2),
      },
    },
    textarea: {
      addEventListener: (event: string, cb: Function) => (handlers[event] = cb),
    },
    onRender: () => {},
    onScroll: () => {},
    onResize: () => {},
  };
  (globalThis as any).document = { createElement: () => band };
  api.attachInputPresentation(term, "codex");
  handlers.compositionstart({ data: "ㄱ" });
  assert.equal(classes.has("ime-placeholder"), true);
  handlers.compositionend({ data: "가" });
  assert.equal(classes.has("ime-placeholder"), false);
  handlers.compositionstart();
  handlers.blur();
  assert.equal(classes.has("ime-placeholder"), false);
});
