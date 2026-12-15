import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Workspace } from "../../packages/application";
import { ActivityRecords, TranscriptActivity } from "../../packages/activity";
import { SqliteRepository } from "../../packages/persistence";
import { AgentRuntime, backgroundTimes } from "../../apps/desktop/main/runtime";
import { claudeScreenBounces } from "../../packages/agents/claude-screen";
import { fakeCli } from "./fake-cli";
import { removeTemp } from "./temp";

const first = "aaaaaaaa-1111-4111-8111-111111111111",
  moved = "bbbbbbb0" + first.slice(8),
  left = "\x1b[D";
const claude = (dir: string) => `
const fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const dir = ${JSON.stringify(dir)}, projects = path.join(dir, "projects", dir.replace(/[^a-zA-Z0-9]/g, "-"));
const args = process.argv.slice(2);
const log = (name, line) => fs.appendFileSync(path.join(dir, name), line + "\\n");
const held = (job) => path.join(dir, "held-" + job);
if (args[0] === "stop") {
  log("stops", args[1]);
  fs.rmSync(held(args[1]), { force: true });
  process.exit(0);
}
const id = args[args.indexOf("--resume") + 1];
if (fs.existsSync(held(id.slice(0, 8)))) {
  console.log("That session is running in the background (" + id.slice(0, 8) + "). Run \`claude attach " + id.slice(0, 8) + "\` to open it, or \`claude stop " + id.slice(0, 8) + "\` first to resume it here.");
  process.exit(1);
}
const file = (session) => path.join(projects, session + ".jsonl");
if (!fs.existsSync(file(id))) {
  console.log("No conversation found with session ID: " + id);
  process.exit(1);
}
log("opened", id);
const start = JSON.parse(args[args.indexOf("--settings") + 1]).hooks.SessionStart[0].hooks[0];
const hook = (event) => new Promise((done) => {
  const child = start.args
    ? spawn(start.command, start.args, { stdio: ["pipe", "ignore", "ignore"] })
    : spawn("/bin/sh", ["-c", start.command], { stdio: ["pipe", "ignore", "ignore"] });
  child.stdin.end(JSON.stringify(event));
  child.on("exit", done);
});
const title = (text) => process.stdout.write("\\x1b]0;" + text + "\\x07");
const list = () => { mode = "list"; title("2 awaiting input · claude agents"); };
const turn = (session) => fs.appendFileSync(file(session),
  JSON.stringify({ type: "user", timestamp: new Date().toISOString(), sessionId: session, message: { content: "질문" } }) + "\\n" +
  JSON.stringify({ type: "assistant", timestamp: new Date().toISOString(), sessionId: session, message: { content: [{ type: "text", text: "답" }], stop_reason: "end_turn" } }) + "\\n");
let mode = "chat", current = id, background = false, typed = "", moves = 0;
const move = async (copy) => {
  const to = (copy ? "ccccccc" : "bbbbbbb") + moves++ + current.slice(8);
  if (!copy) fs.appendFileSync(file(current), JSON.stringify({ type: "continued-in", timestamp: new Date().toISOString(), sessionId: current, continuedInSessionId: to }) + "\\n");
  fs.writeFileSync(held(to.slice(0, 8)), "");
  await hook({ hook_event_name: "SessionStart", session_id: to, source: "fork" });
  if (!copy) { current = to; background = true; }
};
process.stdin.setRawMode(true);
process.stdin.resume();
process.on("SIGTERM", () => process.exit(0));
hook({ hook_event_name: "SessionStart", session_id: id, source: "resume" }).then(() => { title("✳ refund-api"); log("ready", id); });
let queue = Promise.resolve();
process.stdin.on("data", (data) => {
  const text = data.toString();
  for (const key of text.match(/\\x1b\\[[\\d;]*[A-Za-z~]|[\\s\\S]/gu))
    queue = queue.then(() => press(key));
});
const press = async (key) => {
  log("keys", mode + " " + JSON.stringify(key));
  if (mode === "list") {
    if (key === "\\x1b[B") return void (mode = "picked");
    if (key === "\\r") { mode = "chat"; title("refund-api"); }
    return;
  }
  if (mode === "picked") {
    if (key === "\\r") { mode = "other"; title("✳ billing-review"); }
    return;
  }
  if (key === "\\x1b[D" && !typed) {
    if (!background) await move(false);
    return list();
  }
  if (key === "\\x03" || key === "\\x1a") return background ? list() : process.exit(0);
  if (key !== "\\r") return void (typed += key);
  const line = typed;
  typed = "";
  if (line === "/bg") { await move(false); process.exit(0); }
  if (line === "/fork") await move(true);
  if (line === "/say") turn(current);
  if (line === "/exit") background ? list() : process.exit(0);
};
`;

async function until(done: () => unknown, what: string) {
  for (let i = 0; i < 1200; i++) {
    if (await done()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail("timed out: " + what);
}

async function place() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "jipsa-background-"))),
    repo = new SqliteRepository(join(dir, "db")),
    records = new ActivityRecords(
      join(dir, "activity"),
      join(dir, "activity-settings.json"),
    ),
    activity = new TranscriptActivity(
      { claude: join(dir, "projects"), codex: join(dir, "none") },
      records,
    ),
    asked: string[] = [],
    answer = { end: true },
    runtime = new AgentRuntime(
      repo,
      undefined,
      undefined,
      {
        claude: (event) => records.claude(event),
        idle: (session) => records.idle(session),
        codex: (message) => records.codex(message),
        capture: () => true,
        continued: (session) => activity.continued(session),
        unstarted: (session) => activity.unstarted(session),
        moved: (from, to) => records.move(from, to),
      },
      undefined,
      undefined,
      async (session) => {
        asked.push(session.id);
        return answer.end;
      },
    ),
    service = new Workspace(repo, runtime, activity),
    agents = require("../../packages/agents"),
    original = agents.executable,
    lines = (name: string) =>
      existsSync(join(dir, name))
        ? readFileSync(join(dir, name), "utf8").split("\n").slice(0, -1)
        : [],
    checks = [...backgroundTimes.checks],
    notice = backgroundTimes.notice;
  const folder = join(dir, "projects", dir.replace(/[^a-zA-Z0-9]/g, "-"));
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, first + ".jsonl"),
    JSON.stringify({
      type: "user",
      timestamp: new Date().toISOString(),
      sessionId: first,
      message: { content: "처음 질문" },
    }) + "\n",
  );
  agents.executable = () => fakeCli(dir, claude(dir));
  backgroundTimes.checks = [100, 100, 100];
  backgroundTimes.notice = 200;
  const { work } = await service.dispatch("create_work", {
      title: "결제 개편",
      brief: "b",
      references: [],
    }),
    { session } = await service.dispatch("attach_session", {
      agent: "claude",
      cwd: dir,
      work_id: work.id,
      provider_session_id: first,
    }),
    row = () => repo.rows("sessions", { id: session.id })[0],
    open = async (id: string) => {
      const count = lines("ready").length;
      await service.dispatch("resume", { session: session.id });
      await until(
        () => lines("ready").length > count,
        "the conversation opens",
      );
      assert.equal(lines("opened").at(-1), id);
    },
    type = (...keys: string[]) => {
      for (const key of keys) runtime.input(session.id, key);
    },
    notices = () => repo.rows("notices").map((n) => [n.source, n.text]),
    screen = async () =>
      Buffer.from(
        (await runtime.output(session.id, 0)).data,
        "base64",
      ).toString(),
    returns = async () =>
      (await screen()).split(/\x1b\][02];refund-api/).length - 1;
  return {
    dir,
    repo,
    runtime,
    records,
    session,
    row,
    open,
    type,
    lines,
    notices,
    screen,
    returns,
    asked,
    answer,
    close: async () => {
      await runtime.shutdown().catch(() => {});
      agents.executable = original;
      backgroundTimes.checks = checks;
      backgroundTimes.notice = notice;
      repo.close();
      removeTemp(dir);
    },
  };
}

test("← on an empty prompt keeps the conversation one conversation under its new ID, returns from the agent list at once, and ending it ends the background session too", async () => {
  const at = await place();
  try {
    await at.open(first);
    at.records.claude({
      session_id: first,
      hook_event_name: "UserPromptSubmit",
      prompt: "넘어가기 전 질문",
    });
    at.type(left, "\x1b[B", "\r");
    await until(
      () => at.lines("keys").includes('list "\\r"'),
      "Enter reaches the list",
    );
    assert.deepEqual(
      at.lines("keys"),
      ['chat "\\u001b[D"', 'list "\\r"'],
      "the keys pressed after ← never reached the list",
    );
    assert.equal(at.row().provider_session_id, moved);
    assert.equal(at.repo.rows("sessions").length, 1);
    assert.equal(
      at.records.get(moved)?.log.boards[0].question,
      "넘어가기 전 질문",
      "the step boards moved with it",
    );
    await until(() => at.notices().length, "the notice");
    assert.deepEqual(at.notices(), [
      [
        "jipsa",
        "Claude가 이 대화를 백그라운드 세션으로 옮겼습니다. 그대로 쓰면 되고, 대화를 끝내면 같이 끝납니다.",
      ],
    ]);
    await until(
      async () => (await at.returns()) >= 1,
      "the chat is back on screen",
    );
    at.type("a");
    await until(
      () => at.lines("keys").at(-1) === 'chat "a"',
      "typing works again in the chat",
    );
    await at.runtime.stop(at.session.id);
    assert.deepEqual(at.lines("stops"), [moved.slice(0, 8)]);
    await at.open(first);
    assert.equal(
      at.row().provider_session_id,
      first,
      "a background conversation that never took a turn reopens under the ID it came from",
    );
    assert.equal(
      at.records.get(first)?.log.boards[0].question,
      "넘어가기 전 질문",
      "the step boards came back with it",
    );
    assert.equal(at.repo.rows("sessions").length, 1);
  } finally {
    await at.close();
  }
});

test("leaving a background conversation with /exit, Ctrl+C or Ctrl+Z ends it and its background session, and it reopens under the new ID once it has taken a turn", async () => {
  for (const keys of [["/", "e", "x", "i", "t", "\r"], ["\x03"], ["\x1a"]]) {
    const at = await place();
    try {
      await at.open(first);
      at.type(left);
      await until(async () => (await at.returns()) >= 1, "back from the list");
      at.type("/", "s", "a", "y", "\r");
      await until(
        () => at.lines("keys").at(-1) === 'chat "\\r"',
        "the background conversation takes a turn",
      );
      at.type(...keys);
      await until(
        () => at.runtime.status(at.session.id) !== "running",
        "the conversation ends: " + JSON.stringify(keys),
      );
      await until(
        () => at.lines("stops").length,
        "the background session ends",
      );
      assert.deepEqual(at.lines("stops"), [moved.slice(0, 8)]);
      await at.open(moved);
      assert.equal(at.row().provider_session_id, moved);
    } finally {
      await at.close();
    }
  }
});

test("/bg closes the conversation in Jipsa: its background session is ended, a notice says so, and it reopens where it was", async () => {
  const at = await place();
  try {
    await at.open(first);
    at.type("/", "b", "g", "\r");
    await until(() => at.lines("stops").length, "the background session ends");
    assert.deepEqual(at.lines("stops"), [moved.slice(0, 8)]);
    await until(() => at.notices().length, "the notice");
    assert.deepEqual(at.notices(), [
      [
        "jipsa",
        "Jipsa에서는 대화를 백그라운드로 보낼 수 없어 닫았습니다. 다시 열면 이어집니다.",
      ],
    ]);
    assert.equal(at.repo.rows("sessions").length, 1);
    await at.open(first);
    assert.equal(at.row().provider_session_id, first);
  } finally {
    await at.close();
  }
});

test("another conversation opened from a list that Jipsa stopped leaving closes the screen: the background session is ended and a notice says so", async () => {
  const at = await place();
  try {
    await at.open(first);
    for (let i = 1; i <= claudeScreenBounces; i++) {
      at.type(left);
      await until(async () => (await at.returns()) >= i, "back from list " + i);
    }
    await until(() => at.notices().length, "the moved notice");
    at.type(left);
    await until(
      () => at.lines("keys").at(-1) === 'chat "\\u001b[D"',
      "the list that stays",
    );
    await until(
      async () =>
        (await at.screen()).split("claude agents").length >
        claudeScreenBounces + 1,
      "the list that stays is on screen",
    );
    at.type("\x1b[B", "\r");
    await until(
      () => at.runtime.status(at.session.id) !== "running",
      "the screen closes",
    );
    await until(() => at.lines("stops").length, "the background session ends");
    assert.deepEqual(at.lines("stops"), [moved.slice(0, 8)]);
    await until(() => at.notices().length > 1, "the notice");
    assert.deepEqual(at.notices().at(-1), [
      "jipsa",
      "다른 Claude 대화가 열려서 화면을 닫았습니다. 대화를 다시 열어 주세요.",
    ]);
  } finally {
    await at.close();
  }
});

test("a /fork copy, which the old conversation does not continue in, stays a conversation of its own", async () => {
  const at = await place();
  try {
    await at.open(first);
    at.type("/", "f", "o", "r", "k", "\r");
    await until(
      () => at.repo.rows("sessions").length === 2,
      "the copy is listed",
    );
    assert.equal(at.row().provider_session_id, first);
    assert.deepEqual(at.notices(), []);
    await at.runtime.stop(at.session.id);
    assert.deepEqual(at.lines("stops"), [], "the copy is not ended");
  } finally {
    await at.close();
  }
});

test("a conversation still held by a background session is not opened; the person is asked, and only a yes ends that session", async () => {
  const at = await place();
  try {
    writeFileSync(join(at.dir, "held-" + first.slice(0, 8)), "");
    at.answer.end = false;
    await at.repo.rows("sessions").length;
    const refused = async () => {
      const asked = at.asked.length;
      await new Workspace(at.repo, at.runtime).dispatch("resume", {
        session: at.session.id,
      });
      await until(() => at.asked.length > asked, "the person is asked");
    };
    await refused();
    assert.deepEqual(at.lines("stops"), []);
    at.answer.end = true;
    await refused();
    await until(() => at.lines("stops").length, "the background session ends");
    assert.deepEqual(at.lines("stops"), [first.slice(0, 8)]);
    await at.open(first);
  } finally {
    await at.close();
  }
});
