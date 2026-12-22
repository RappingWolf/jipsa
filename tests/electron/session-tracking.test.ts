import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { WebSocket } from "ws";
import { SqliteRepository, schemaVersion } from "../../packages/persistence";
import {
  Workspace,
  changeConversationId,
  workContext,
  workGuide,
} from "../../packages/application";
import { AgentRuntime } from "../../apps/desktop/main/runtime";
import {
  codexBridge,
  claudeBridge,
  ProviderIdentity,
} from "../../packages/agents";
import {
  claudeIdle,
  claudeRecordedEvents,
  hookBodyLimit,
} from "../../packages/agents/claude";
import { downgradeSql } from "./database";
import { fakeCli } from "./fake-cli";
import { removeTemp } from "./temp";
import { within } from "./deadline";

const first = "11111111-1111-4111-8111-111111111111",
  second = "22222222-2222-4222-8222-222222222222",
  third = "33333333-3333-4333-8333-333333333333";

const opened = (socket: WebSocket) =>
  within(
    new Promise<void>((resolve, reject) => {
      socket.once("open", resolve);
      socket.once("error", reject);
    }),
    10000,
    "the Codex bridge socket to open",
  );

let call = 0;
const answer = (socket: WebSocket, method: string, params: object) =>
  within(
    new Promise<any>((resolve) => {
      const id = ++call;
      const listener = (bytes: Buffer) => {
        const reply = JSON.parse(bytes.toString());
        if (!reply.method && reply.id === id) {
          socket.off("message", listener);
          resolve(reply);
        }
      };
      socket.on("message", listener);
      socket.send(JSON.stringify({ id, method, params }));
    }),
    30000,
    "the Codex reply to " + method,
  );

test("provider changes preserve each conversation, work, hiding, and exact resume ID across reopen", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-identity-test-")),
    path = join(dir, "work.db");
  let repo = new SqliteRepository(path);
  try {
    const service = new Workspace(repo);
    const { work } = await service.dispatch("create_work", {
      title: "Work",
      brief: "Brief",
      references: [],
    });
    for (const agent of ["codex", "claude"]) {
      const { session } = await service.dispatch("session", {
        agent,
        cwd: dir,
        work_id: work.id,
      });
      const original = service.connectSession(session.id, {
        id: first,
        foreground: true,
      });
      const cleared = service.connectSession(session.id, {
        id: second,
        source: "clear",
        foreground: true,
      });
      assert.notEqual(original.id, cleared.id);
      assert.equal(cleared.work_id, work.id);
      assert.equal(cleared.initial_prompt, null);
      assert.equal(service.session(original.id).provider_session_id, first);
      assert.equal(
        service.connectSession(cleared.id, {
          id: second,
          source: "compact",
          foreground: true,
        }).id,
        cleared.id,
      );
      await service.dispatch("hide_session", {
        session: original.id,
        hidden: true,
      });
      assert.equal(service.session(original.id).hidden, 1);
      assert.equal(
        service.connectSession(cleared.id, {
          id: first,
          source: "resume",
          foreground: true,
        }).id,
        original.id,
      );
      assert.equal(service.session(original.id).hidden, 0);
      assert.equal(repo.rows("sessions", { agent }).length, 2);
    }
    const moved = "33333333-3333-4333-8333-333333333333",
      copied = "44444444-4444-4444-8444-444444444444",
      following = new Workspace(repo),
      tab = repo.rows("sessions", { agent: "claude" })[0],
      count = repo.rows("sessions").length,
      steps: string[][] = [];
    changeConversationId(
      repo,
      { moved: (from, to) => void steps.push([from, to]) },
      tab,
      moved,
    );
    assert.deepEqual(
      [
        following.connectSession(tab.id, {
          id: moved,
          source: "fork",
          foreground: false,
        }).id,
        repo.rows("sessions", { id: tab.id })[0].provider_session_id,
        repo.rows("sessions").length,
        steps,
      ],
      [tab.id, moved, count, [[tab.provider_session_id, moved]]],
      "a conversation Claude moved to the background stays the same conversation under its new ID, and its step records move with it",
    );
    assert.notEqual(
      following.connectSession(tab.id, {
        id: copied,
        source: "fork",
        foreground: false,
      }).id,
      tab.id,
      "a /fork copy, which the old transcript does not point at, is still a conversation of its own",
    );
    const before = repo.rows("sessions");
    repo.close();
    repo = new SqliteRepository(path);
    assert.deepEqual(repo.rows("sessions"), before);
    const calls: string[] = [];
    const running = new Workspace(repo, {
      launch: async (s) => {
        calls.push(s.provider_session_id);
      },
      status: () => "running",
      input: () => {},
      resize: () => {},
      stop: async () => {},
    });
    await assert.rejects(
      running.dispatch("hide_session", { session: before[0].id, hidden: true }),
      /종료/,
    );
    for (const s of before) await running.dispatch("resume", { session: s.id });
    assert.deepEqual(
      calls,
      before.map((s) => s.provider_session_id),
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Codex observes only successful TUI start/resume/fork replies, never previews or background notifications", async (context) => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-codex-wire-")),
    binary = fakeCli(
      dir,
      `const rl=require('node:readline').createInterface({input:process.stdin});rl.on('line',line=>{const x=JSON.parse(line);process.stdout.write(JSON.stringify({id:x.id,method:'thread/started',params:{thread:{id:'${third}'}}})+'\\n');process.stdout.write(JSON.stringify(x.params.fail?{id:x.id,error:{code:-1,message:'failed'}}:{id:x.id,result:{thread:{id:x.params.id,ephemeral:x.params.responseEphemeral,cwd:${JSON.stringify(dir)}}}})+'\\n')});`,
      "codex",
    );
  const identities: ProviderIdentity[] = [],
    failures: Error[] = [];
  const bridge = await codexBridge(
    binary,
    dir,
    { ...process.env } as Record<string, string>,
    (i) => identities.push(i),
    (e) => failures.push(e),
  );
  context.after(async () => {
    await bridge.close();
    removeTemp(dir);
  });
  assert.match(bridge.args[1], /^ws:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(bridge.args[3], "JIPSA_CODEX_TOKEN");
  const stranger = new WebSocket(bridge.args[1]);
  await within(
    new Promise<void>((resolve) => stranger.once("error", () => resolve())),
    10000,
    "the bridge to refuse a socket without its token",
  );
  const socket = new WebSocket(bridge.args[1], {
    headers: { authorization: "Bearer " + bridge.env!.JIPSA_CODEX_TOKEN },
  });
  try {
    await opened(socket);
    const request = (
      method: string,
      identity: string,
      fail = false,
      options: { ephemeral?: boolean; responseEphemeral?: boolean } = {},
    ) => answer(socket, method, { id: identity, fail, ...options });
    await request("thread/start", first);
    await request("thread/start", third, false, { ephemeral: true });
    await request("thread/start", third, false, { responseEphemeral: true });
    await request("thread/fork", third, false, { ephemeral: true });
    await request("thread/resume", third, false, { responseEphemeral: true });
    await request("thread/read", third);
    await request("thread/fork", second, true);
    await request("thread/fork", second);
    await request("thread/resume", first);
    assert.deepEqual(
      identities.map((i) => [i.id, i.source]),
      [
        [first, "start"],
        [second, "fork"],
        [first, "resume"],
      ],
    );
    assert.deepEqual(failures, []);
  } finally {
    socket.terminate();
  }
});

test("Codex gets the Work text as developer instructions on new threads only, after its own", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-codex-instructions-")),
    binary = fakeCli(
      dir,
      `const rl=require('node:readline').createInterface({input:process.stdin});rl.on('line',line=>{const x=JSON.parse(line);process.stdout.write(JSON.stringify({id:x.id,result:{thread:{id:x.params.id,cwd:${JSON.stringify(dir)}},seen:x.params.developerInstructions??null}})+'\\n')});`,
      "codex",
    );
  const bridge = await codexBridge(
    binary,
    dir,
    { ...process.env } as Record<string, string>,
    () => {},
    (e) => {
      throw e;
    },
    undefined,
    () => "WORK",
  );
  const socket = new WebSocket(bridge.args[1], {
    headers: { authorization: "Bearer " + bridge.env!.JIPSA_CODEX_TOKEN },
  });
  try {
    await opened(socket);
    const request = async (method: string, params: object) =>
      (await answer(socket, method, params)).result.seen;
    assert.equal(
      await request("thread/start", {
        id: first,
        developerInstructions: "TUI",
      }),
      "TUI\n\nWORK",
    );
    assert.equal(await request("thread/start", { id: second }), "WORK");
    assert.equal(
      await request("thread/start", { id: third, ephemeral: true }),
      null,
    );
    assert.equal(await request("thread/resume", { id: first }), null);
  } finally {
    socket.terminate();
    await bridge.close();
    removeTemp(dir);
  }
});

test("Claude hooks track clear/branch/resume while preserving foreground ownership for background forks, and print what the app hands back after /clear", async () => {
  const identities: ProviderIdentity[] = [];
  const bridge = await claudeBridge(
    first,
    (i) => {
      identities.push(i);
      if (i.source === "clear") return "GUIDE";
    },
    (e) => {
      throw e;
    },
  );
  const config = JSON.parse(bridge.args[1]);
  assert.equal(config.tui, undefined);
  const { type, command, args } = config.hooks.SessionStart[0].hooks[0];
  assert.equal(type, "command");
  const hook = (event: string, id: string, source?: string) =>
    within(
      new Promise<string>((resolve, reject) => {
        const child = spawn(
          args ? command : "/bin/sh",
          args ?? ["-c", command],
          {
            env: process.env,
            stdio: ["pipe", "pipe", "pipe"],
          },
        );
        let printed = "";
        child.stdout.on("data", (text) => (printed += text));
        child.stdin.end(
          JSON.stringify({ hook_event_name: event, session_id: id, source }),
        );
        child.on("close", (code) =>
          code === 0 ? resolve(printed) : reject(Error("hook failed")),
        );
        child.on("error", reject);
      }),
      30000,
      "the " + event + " hook",
    );
  try {
    assert.equal(await hook("SessionStart", first, "startup"), "");
    await hook("SessionEnd", first);
    assert.equal(await hook("SessionStart", second, "clear"), "GUIDE");
    await hook("SessionStart", third, "fork");
    await hook("SessionEnd", second);
    await hook("SessionStart", third, "fork");
    await hook("SessionStart", first, "resume");
    assert.deepEqual(
      identities.map((i) => [i.id, i.foreground]),
      [
        [first, true],
        [second, true],
        [third, false],
        [third, true],
        [first, true],
      ],
    );
  } finally {
    await bridge.close();
  }
});

test("after /clear or compaction, or on an empty first start, a Claude conversation in a Work is told its Work and gets the jipsa guide back, within Claude's 10,000-character hook limit", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-clear-guide-")),
    repo = new SqliteRepository(join(dir, "db"));
  const agents = require("../../packages/agents"),
    claude = require("../../packages/agents/claude");
  const originals = [agents.executable, claude.claudeBridge];
  const binary = fakeCli(dir, "process.stdin.resume();");
  agents.executable = () => binary;
  const changes: ((identity: ProviderIdentity) => string | undefined)[] = [];
  claude.claudeBridge = async (
    _id: string,
    changed: (identity: ProviderIdentity) => string | undefined,
  ) => {
    changes.push(changed);
    return { args: [], close: async () => {} };
  };
  const runtime = new AgentRuntime(repo),
    service = new Workspace(repo, runtime);
  try {
    const { work } = await service.dispatch("create_work", {
      title: "W",
      brief: "B",
      references: [],
    });
    for (const work_id of [work.id, null]) {
      const { session } = await service.dispatch("session", {
        agent: "claude",
        cwd: dir,
        work_id,
        first_message: "",
      });
      await service.dispatch("launch", { session: session.id });
    }
    const started = (index: number, source: string) =>
      changes[index]({ id: randomUUID(), cwd: dir, source, foreground: true });
    const context = workContext("W");
    assert.ok(context.startsWith('This conversation belongs to the Work "W".'));
    assert.ok(context.endsWith(workGuide()));
    assert.equal(started(0, "clear"), context);
    assert.equal(started(0, "compact"), context);
    assert.equal(started(1, "clear"), undefined);
    assert.equal(started(0, "resume"), undefined);
    assert.equal(started(0, "startup"), context);
    assert.ok(context.length <= 10000);
  } finally {
    await runtime.shutdown();
    repo.close();
    [agents.executable, claude.claudeBridge] = originals;
    removeTemp(dir);
  }
});

test("with idle compaction turned off in Jipsa, Claude is launched with idleCompaction false, and otherwise keeps its own setting", async () => {
  const fail = (e: Error) => {
    throw e;
  };
  const on = await claudeBridge(first, () => undefined, fail);
  try {
    const off = await claudeBridge(
      first,
      () => undefined,
      fail,
      undefined,
      false,
    );
    try {
      assert.equal(JSON.parse(on.args[1]).idleCompaction, undefined);
      assert.equal(JSON.parse(off.args[1]).idleCompaction, false);
    } finally {
      await off.close();
    }
  } finally {
    await on.close();
  }
  const dir = mkdtempSync(join(tmpdir(), "jipsa-idle-compaction-")),
    repo = new SqliteRepository(join(dir, "db"));
  const agents = require("../../packages/agents"),
    claude = require("../../packages/agents/claude");
  const originals = [agents.executable, claude.claudeBridge];
  const binary = fakeCli(dir, "process.stdin.resume();");
  agents.executable = () => binary;
  const passed: unknown[] = [];
  claude.claudeBridge = async (...args: unknown[]) => {
    passed.push(args[4]);
    return { args: [], close: async () => {} };
  };
  let idle = true;
  const runtime = new AgentRuntime(
      repo,
      undefined,
      undefined,
      undefined,
      () => idle,
    ),
    service = new Workspace(repo, runtime);
  try {
    for (const value of [true, false]) {
      idle = value;
      const { session } = await service.dispatch("session", {
        agent: "claude",
        cwd: dir,
        work_id: null,
      });
      await service.dispatch("launch", { session: session.id });
    }
    assert.deepEqual(passed, [true, false]);
  } finally {
    await runtime.shutdown();
    repo.close();
    [agents.executable, claude.claudeBridge] = originals;
    removeTemp(dir);
  }
});

test("session marks survive hiding and reopening, sort unneeded last, and neither they nor reopening the conversation change last use", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-session-marks-")),
    file = join(dir, "work.db");
  let repo = new SqliteRepository(file);
  try {
    let service = new Workspace(repo);
    const { session: a } = await service.dispatch("session", {
      agent: "codex",
      cwd: dir,
    });
    const { session: b } = await service.dispatch("session", {
      agent: "claude",
      cwd: dir,
    });
    repo.update(
      "sessions",
      { id: a.id },
      { last_used_at: 200, updated_at: 200 },
    );
    repo.update(
      "sessions",
      { id: b.id },
      { last_used_at: 100, updated_at: 100 },
    );
    await service.dispatch("mark_session", {
      session: a.id,
      mark: "reference",
    });
    await service.dispatch("hide_session", { session: a.id, hidden: true });
    await service.dispatch("rename_session", {
      session: a.id,
      session_version: 1,
      title: "Reference",
    });
    assert.equal(service.session(a.id).last_used_at, 200);
    assert.equal(service.session(a.id).mark, "reference");
    repo.update("sessions", { id: a.id }, { provider_session_id: "aaaa" });
    service.connectSession(a.id, {
      id: "aaaa",
      source: "resume",
      foreground: true,
    });
    assert.equal(
      service.session(a.id).last_used_at,
      200,
      "reopening a conversation is not working in it",
    );
    await service.dispatch("hide_session", { session: a.id, hidden: true });
    await service.dispatch("mark_session", { session: a.id, mark: "unneeded" });
    assert.equal((await service.dispatch("list", {})).sessions.at(-1).id, a.id);
    repo.close();
    repo = new SqliteRepository(file);
    service = new Workspace(repo);
    assert.equal(service.session(a.id).hidden, 1);
    assert.equal(service.session(a.id).mark, "unneeded");
    assert.equal(service.session(a.id).last_used_at, 200);
    await service.dispatch("mark_session", { session: a.id, mark: "normal" });
    assert.equal((await service.dispatch("list", {})).sessions[0].id, a.id);
    await assert.rejects(
      service.dispatch("mark_session", { session: a.id, mark: "delete" }),
    );
    assert.equal(repo.rows("sessions").length, 2);
    await service.dispatch("mark_session", {
      session: a.id,
      mark: "reference",
    });
    service.connectSession(a.id, { id: first, foreground: true });
    assert.equal(service.session(a.id).mark, "reference");
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a conversation ID written in other letter case belongs to the conversation that already has it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-id-case-")),
    repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const service = new Workspace(repo),
      open = async () =>
        (await service.dispatch("session", { agent: "claude", cwd: dir }))
          .session,
      a = await open(),
      b = await open(),
      id = "abcdef12-3456-4789-8abc-def123456789";
    service.connectSession(a.id, { id, foreground: true });
    assert.equal(
      service.connectSession(b.id, {
        id: id.toUpperCase(),
        foreground: true,
      }).id,
      a.id,
    );
    assert.equal(service.session(b.id).provider_session_id ?? null, null);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("version 9 migration preserves all old fields and never invents last-use timestamps", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-v10-")),
    file = join(dir, "work.db");
  try {
    let repo = new SqliteRepository(file);
    const { session } = await new Workspace(repo).dispatch("session", {
      agent: "codex",
      cwd: dir,
    });
    repo.update(
      "sessions",
      { id: session.id },
      { hidden: 1, launched_at: 100, updated_at: 300 },
    );
    repo.close();
    const old = new DatabaseSync(file);
    old.exec(
      downgradeSql(
        9,
        "DROP TABLE document_progress; DROP TABLE user_macros; DROP TABLE document_notes; ALTER TABLE sessions DROP COLUMN mark; ALTER TABLE sessions DROP COLUMN last_used_at; ALTER TABLE works DROP COLUMN status; ALTER TABLE works DROP COLUMN version; ALTER TABLE improvements DROP COLUMN status; ALTER TABLE improvements DROP COLUMN archived;",
      ),
    );
    const before = old
      .prepare("SELECT * FROM sessions")
      .all()
      .map((row) => ({ ...row }));
    old.close();
    repo = new SqliteRepository(file);
    const migrated = repo.rows("sessions");
    assert.deepEqual(
      migrated.map(({ mark, last_used_at, ...rest }) => rest),
      before,
    );
    assert.equal(migrated[0].last_used_at, null);
    assert.equal(migrated[0].mark, "normal");
    repo.close();
    repo = new SqliteRepository(file);
    assert.deepEqual(repo.rows("sessions"), migrated);
    repo.close();
    const saved = readdirSync(dir).find((name) =>
      name.includes(`before-v${schemaVersion}`),
    );
    assert.ok(saved);
    const backup = new DatabaseSync(join(dir, saved), { readOnly: true });
    assert.equal(backup.prepare("PRAGMA user_version").get()?.user_version, 9);
    assert.deepEqual(
      backup
        .prepare("SELECT * FROM sessions")
        .all()
        .map((row) => ({ ...row })),
      before,
    );
    backup.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a launched Claude sends its steps to Jipsa through a secret address on this Mac only", async () => {
  const events: unknown[] = [];
  const fail = (e: Error) => {
    throw e;
  };
  const bridge = await claudeBridge(
    first,
    () => undefined,
    fail,
    (event) => events.push(event),
  );
  try {
    const hooks = JSON.parse(bridge.args[1]).hooks;
    const [hook] = hooks.PreToolUse[0].hooks;
    assert.equal(hook.type, "http");
    assert.match(hook.url, /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}$/);
    for (const name of claudeRecordedEvents)
      assert.equal(hooks[name][0].hooks[0].url, hook.url);
    assert.equal(hooks.SessionStart[0].hooks[0].type, "command");
    const post = (url: string, body: unknown) =>
      fetch(url, {
        method: "POST",
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000),
      });
    assert.equal(
      (await post(hook.url, { hook_event_name: "Stop" })).status,
      200,
    );
    await post(hook.url.replace(/[0-9a-f]{32}$/, "0".repeat(32)), {
      hook_event_name: "PreToolUse",
    });
    assert.deepEqual(events, [{ hook_event_name: "Stop" }]);
    await within(
      assert.rejects(
        fetch(hook.url, {
          method: "POST",
          body: JSON.stringify({
            hook_event_name: "Stop",
            last_assistant_message: "가".repeat(hookBodyLimit),
          }),
        }),
      ),
      10000,
      "the oversized hook post to be cut off",
    );
    assert.deepEqual(events, [{ hook_event_name: "Stop" }]);
  } finally {
    await bridge.close();
  }
  const plain = await claudeBridge(first, () => undefined, fail);
  try {
    assert.deepEqual(Object.keys(JSON.parse(plain.args[1]).hooks).sort(), [
      "SessionEnd",
      "SessionStart",
    ]);
  } finally {
    await plain.close();
  }
});

test("Claude's terminal title going from working to waiting is reported once, a second later, unless it starts working again", async () => {
  let ended = 0;
  const output = claudeIdle(() => ended++),
    title = (mark: string) => output(`text\x1b]0;${mark} 대화 제목\x07more`),
    second = () => new Promise((done) => setTimeout(done, 1100));
  title("✳");
  title("◐");
  title("✳");
  title("◐");
  await second();
  assert.equal(ended, 0);
  title("✳");
  title("✳");
  await second();
  assert.equal(ended, 1);
});

test("Codex remote conversations retain configured roots and add the active Jipsa data directory on start, resume, fork and permission updates", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-codex-access-"));
  const dataDirectory = join(dir, "custom data");
  const inherited = join(dir, "existing");
  const binary = fakeCli(
    dir,
    `const rl=require('node:readline').createInterface({input:process.stdin});
rl.on('line',line=>{const x=JSON.parse(line); const result=x.method==='config/read'?{config:{sandbox_workspace_write:{writable_roots:[${JSON.stringify(inherited)}]}}}:{thread:{id:x.params.id??'${first}'},seen:x};process.stdout.write(JSON.stringify({id:x.id,result})+'\\n')});`,
    "codex",
  );
  const failures: Error[] = [];
  const bridge = await codexBridge(
    binary,
    dir,
    { ...process.env } as Record<string, string>,
    () => {},
    (e) => failures.push(e),
    undefined,
    () => "WORK",
    dataDirectory,
  );
  assert.equal(bridge.args.includes("--add-dir"), false);
  const socket = new WebSocket(bridge.args[1], {
    headers: { authorization: "Bearer " + bridge.env!.JIPSA_CODEX_TOKEN },
  });
  try {
    await opened(socket);
    const request = async (method: string, params: object) =>
      (await answer(socket, method, params)).result.seen.params;
    for (const method of ["thread/start", "thread/resume", "thread/fork"]) {
      const seen = await request(method, {
        id: first,
        approvalPolicy: "never",
        sandbox: "workspace-write",
        config: { model: "custom" },
      });
      assert.deepEqual(seen.config["sandbox_workspace_write.writable_roots"], [
        inherited,
        dataDirectory,
      ]);
      assert.equal(seen.config.model, "custom");
      assert.equal(seen.approvalPolicy, "never");
      assert.equal(seen.sandbox, "workspace-write");
      assert.equal(
        seen.developerInstructions,
        method === "thread/start" ? "WORK" : undefined,
      );
    }
    const override = await request("thread/start", {
      id: second,
      config: {
        "sandbox_workspace_write.writable_roots": [dataDirectory, "/another"],
      },
    });
    assert.deepEqual(
      override.config["sandbox_workspace_write.writable_roots"],
      [dataDirectory, "/another"],
    );
    const nested = await request("thread/start", {
      id: third,
      config: {
        sandbox_workspace_write: {
          writable_roots: ["/nested"],
          network_access: false,
        },
      },
    });
    assert.deepEqual(nested.config["sandbox_workspace_write.writable_roots"], [
      "/nested",
      dataDirectory,
    ]);
    assert.equal(nested.config.sandbox_workspace_write.network_access, false);
    const ephemeral = { id: first, ephemeral: true, sandbox: "read-only" };
    assert.deepEqual(await request("thread/start", ephemeral), ephemeral);
    for (const type of ["readOnly", "dangerFullAccess", "externalSandbox"]) {
      const params = { threadId: first, sandboxPolicy: { type }, input: [] };
      assert.deepEqual(await request("turn/start", params), params);
    }
    const policy = {
      type: "workspaceWrite",
      writableRoots: ["/existing"],
      networkAccess: false,
      excludeSlashTmp: true,
      excludeTmpdirEnvVar: true,
    };
    const turn = await request("turn/start", {
      threadId: first,
      sandboxPolicy: policy,
      input: [],
      approvalPolicy: "on-request",
    });
    assert.deepEqual(turn.sandboxPolicy, {
      ...policy,
      writableRoots: ["/existing", dataDirectory],
    });
    assert.equal(turn.approvalPolicy, "on-request");
    const noOverride = { threadId: first, input: [] };
    assert.deepEqual(await request("turn/start", noOverride), noOverride);
    assert.deepEqual(failures, []);
  } finally {
    socket.terminate();
    await bridge.close();
    removeTemp(dir);
  }
});
