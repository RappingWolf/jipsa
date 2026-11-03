import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { findCommand } from "../../packages/platform";
import { TerminalSession } from "../../packages/terminal";
const node =
  process.platform === "win32"
    ? (findCommand("node") ?? "node")
    : join(process.cwd(), "node_modules/node/bin/node");
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    (e): e is [string, string] => e[1] !== undefined,
  ),
);
async function collect(t: TerminalSession, pattern: RegExp, cursor = 0) {
  let text = "";
  while (!pattern.test(text)) {
    const r = await t.output(cursor);
    cursor = r.cursor;
    text += Buffer.from(r.data, "base64").toString();
    if (r.exited) break;
  }
  return { text, cursor };
}
test(
  "real PTY preserves Korean output, input, resize and same PID across output readers",
  { timeout: 10000 },
  async () => {
    const t = new TerminalSession(
      node,
      [
        "-e",
        "console.log('준비');let sized=false;process.stdout.on('resize',()=>sized=true);require('node:readline').createInterface({input:process.stdin}).once('line',value=>{console.log('받음:'+value);const show=()=>console.log(process.stdout.rows+' '+process.stdout.columns);sized?show():process.stdout.once('resize',show);setTimeout(()=>{},30000)})",
      ],
      process.cwd(),
      env,
      110,
      32,
    );
    try {
      const pid = t.process.pid;
      const first = await collect(t, /준비/);
      t.resize(90, 28);
      t.input("한글 입력\r");
      const next = await collect(t, /28 90/, first.cursor);
      assert.match(next.text, /받음:한글 입력/);
      assert.ok(t.written >= next.cursor && next.cursor > first.cursor);
      assert.equal(t.process.pid, pid);
      const replay = await t.output(0);
      assert.match(Buffer.from(replay.data, "base64").toString(), /준비/);
      assert.throws(() => t.resize(0, 2));
    } finally {
      await t.stop();
    }
    assert.equal(t.exited, true);
  },
);
test(
  "a CLI that asks for the terminal's text and background colours gets the theme's colours at once, and the question does not reach the screen",
  { timeout: 10000 },
  async () => {
    const t = new TerminalSession(
      node,
      [
        "-e",
        "process.stdin.setRawMode(true);let got='';process.stdin.on('data',d=>{got+=d;if(got.split('rgb:').length===3){process.stdout.write('답:'+JSON.stringify(got)+'끝');}});process.stdout.write('앞\\x1b]10;?\\x1b\\\\\\x1b]11;?\\x07뒤');setTimeout(()=>{},30000)",
      ],
      process.cwd(),
      env,
      110,
      32,
      { foreground: "#23262b", background: "#ffffff" },
    );
    try {
      const { text } = await collect(t, /끝/);
      assert.match(
        text,
        /답:"\\u001b\]10;rgb:2323\/2626\/2b2b\\u001b\\\\\\u001b\]11;rgb:ffff\/ffff\/ffff\\u001b\\\\"끝/,
      );
      assert.ok(
        text.includes("앞뒤") && !/\x1b\]1[01];\?/.test(text),
        JSON.stringify(text),
      );
    } finally {
      await t.stop();
    }
    const plain = new TerminalSession(
      node,
      [
        "-e",
        "process.stdout.write('\\x1b]11;?\\x07끝');setTimeout(()=>{},30000)",
      ],
      process.cwd(),
      env,
    );
    try {
      assert.match(
        (await collect(plain, /끝/)).text,
        /\x1b\]11;\?\x07끝/,
        "without colours the question is left for the screen to answer",
      );
    } finally {
      await plain.stop();
    }
  },
);
test(
  "a colour question split across two outputs still gets the theme's colour, and the text before it is not held back",
  { timeout: 10000 },
  async () => {
    const t = new TerminalSession(
      node,
      [
        "-e",
        "process.stdin.setRawMode(true);process.stdin.on('data',d=>process.stdout.write('답:'+JSON.stringify(String(d))+'끝'));process.stdout.write('앞\\x1b]1');setTimeout(()=>process.stdout.write('1;?\\x1b\\\\뒤'),300);setTimeout(()=>process.exit(),3000)",
      ],
      process.cwd(),
      env,
      110,
      32,
      { foreground: "#23262b", background: "#ffffff" },
    );
    try {
      const first = await collect(t, /앞/);
      const { text } = await collect(t, /끝/, first.cursor);
      assert.match(
        text,
        /뒤답:"\\u001b\]11;rgb:ffff\/ffff\/ffff\\u001b\\\\"끝/,
      );
      assert.ok(!/\x1b\]1/.test(first.text + text), JSON.stringify(text));
    } finally {
      await t.stop();
    }
  },
);
test(
  "replay stops where the terminal was resized and reports the size each part was drawn at",
  { timeout: 10000 },
  async () => {
    const t = new TerminalSession(
      node,
      [
        "-e",
        "process.stdout.write('넓게');process.stdin.once('data',()=>process.stdout.write('좁게'));setTimeout(()=>{},30000)",
      ],
      process.cwd(),
      env,
      110,
      32,
    );
    try {
      const first = await collect(t, /넓게/);
      t.resize(110, 32);
      assert.equal(
        (await t.output(0)).cursor,
        first.cursor,
        "a resize to the size it already has cut the replay",
      );
      t.resize(90, 28);
      t.input("\r");
      await collect(t, /좁게/, first.cursor);
      const wide = await t.output(0);
      assert.deepEqual(
        [wide.cols, wide.rows, wide.cursor],
        [110, 32, first.cursor],
      );
      const narrow = await t.output(wide.cursor);
      assert.deepEqual([narrow.cols, narrow.rows], [90, 28]);
      assert.match(Buffer.from(narrow.data, "base64").toString(), /좁게/);
    } finally {
      await t.stop();
    }
  },
);
test(
  "stop kills a resistant child in the owned PTY process group, on macOS only because Windows has no process groups or SIGTERM",
  { timeout: 10000, skip: process.platform === "win32" },
  async () => {
    const t = new TerminalSession(
      node,
      [
        "-e",
        "process.on('SIGTERM',()=>{});require('node:child_process').spawn(process.execPath,['-e',\"process.on('SIGTERM',()=>{});console.log('CHILD:'+process.pid);setTimeout(()=>{},30000)\"],{stdio:'inherit'});setTimeout(()=>{},30000)",
      ],
      process.cwd(),
      env,
    );
    try {
      const { text } = await collect(t, /CHILD:\d+/);
      const pid = Number(text.match(/CHILD:(\d+)/)![1]);
      await t.stop();
      assert.equal(t.exited, true);
      assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
    } finally {
      await t.stop();
    }
  },
);
test(
  "bounded replay marks old cursors truncated and chunks at 128 KiB",
  { timeout: 15000 },
  async () => {
    const t = new TerminalSession(
      node,
      [
        "-e",
        "process.stdout.write(('x'.repeat(99)+'\\n').repeat(100000));process.stdout.write('END')",
      ],
      process.cwd(),
      env,
    );
    try {
      let cursor = 0;
      while (!t.exited) {
        const r = await t.output(cursor);
        cursor = r.cursor;
      }
      const replay = await t.output(0);
      assert.equal(replay.truncated, true);
      assert.equal(Buffer.from(replay.data, "base64").length, 131072);
      assert.ok(replay.end - replay.cursor < 8 * 1024 * 1024);
    } finally {
      await t.stop();
    }
  },
);
