import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { Workspace } from "../../packages/application";
import { SqliteRepository } from "../../packages/persistence";
import { AgentRuntime } from "../../apps/desktop/main/runtime";
import { workCommandDirectory } from "../../apps/desktop/main/work-command";
import { launchArguments } from "../../packages/agents";
import { fakeCli, shell } from "./fake-cli";
import { removeTemp } from "./temp";

const provider = "abcdefab-1234-4567-890a-abcdefabcdef";
test("linking a known provider ID preserves identity, never starts or invents a first message, and survives reopen", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-attach-")),
    path = join(dir, "db");
  let repo = new SqliteRepository(path);
  try {
    const service = new Workspace(repo);
    const { work } = await service.dispatch("create_work", {
      title: "Work",
      brief: "Brief",
      references: [],
    });
    for (const agent of ["claude", "codex"]) {
      const input = {
        agent,
        cwd: dir,
        work_id: work.id,
        provider_session_id: provider.toUpperCase(),
        first_message: "MUST NOT SEND",
      };
      const { session } = await service.dispatch("attach_session", input);
      assert.equal(session.provider_session_id, provider);
      assert.equal(session.cwd, realpathSync(dir));
      assert.equal(session.initial_prompt, null);
      assert.equal(session.launched_at, null);
      assert.equal(session.last_used_at, null);
      assert.equal(
        (await service.dispatch("attach_session", input)).session.id,
        session.id,
      );
      await service.dispatch("hide_session", {
        session: session.id,
        hidden: true,
      });
      assert.equal(
        (await service.dispatch("attach_session", input)).session.hidden,
        0,
      );
      assert.deepEqual(
        launchArguments(session, true),
        agent === "claude"
          ? ["--resume", provider]
          : ["resume", provider, "--no-alt-screen"],
      );
    }
    assert.equal(repo.rows("sessions").length, 2);
    const saved = repo.rows("sessions");
    repo.close();
    repo = new SqliteRepository(path);
    assert.deepEqual(repo.rows("sessions"), saved);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("moving an existing conversation requires current version and previous Work, rejects running, and preserves its settings", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-attach-move-")),
    repo = new SqliteRepository(join(dir, "db"));
  try {
    const service = new Workspace(repo);
    const { work: a } = await service.dispatch("create_work", {
      title: "A",
      brief: "A",
      references: [],
    });
    const { work: b } = await service.dispatch("create_work", {
      title: "B",
      brief: "B",
      references: [],
    });
    const { session } = await service.dispatch("session", {
      agent: "codex",
      cwd: dir,
      work_id: a.id,
      model: "model",
    });
    repo.update(
      "sessions",
      { id: session.id },
      { provider_session_id: provider, title: "Keep", mark: "reference" },
    );
    const original = service.session(session.id);
    const input = {
      agent: "codex",
      cwd: "/missing-unused",
      work_id: b.id,
      provider_session_id: provider,
    };
    await assert.rejects(service.dispatch("attach_session", input), {
      code: "CONFLICT",
    });
    await assert.rejects(
      service.dispatch("attach_session", {
        ...input,
        session_version: 1,
        previous_work_id: null,
      }),
      { code: "CONFLICT" },
    );
    const running = new Workspace(repo, { status: () => "running" } as any);
    await assert.rejects(
      running.dispatch("attach_session", {
        ...input,
        session_version: 1,
        previous_work_id: a.id,
      }),
      /실행 중/,
    );
    assert.deepEqual(service.session(session.id), original);
    const { session: moved } = await service.dispatch("attach_session", {
      ...input,
      session_version: 1,
      previous_work_id: a.id,
    });
    assert.equal(moved.work_id, b.id);
    assert.equal(moved.version, 2);
    for (const key of [
      "cwd",
      "model",
      "initial_prompt",
      "title",
      "mark",
      "provider_session_id",
      "created",
      "launched_at",
    ])
      assert.equal(moved[key], original[key]);
    await assert.rejects(
      service.dispatch("attach_session", {
        ...input,
        work_id: a.id,
        session_version: 1,
        previous_work_id: b.id,
      }),
      { code: "CONFLICT" },
    );
    assert.equal(repo.rows("sessions").length, 1);
    assert.deepEqual(
      service.movesFrom(a.id).map((move) => [move.conversation, move.to]),
      [["Keep", "B"]],
      "the Work it left keeps a record",
    );
    repo.update("works", { id: a.id }, { status: "done" });
    for (const provider_session_id of [
      provider,
      provider.replace(/^./, (c) => (c === "0" ? "1" : "0")),
    ])
      await assert.rejects(
        service.dispatch("attach_session", {
          ...input,
          cwd: dir,
          work_id: a.id,
          provider_session_id,
          ...(provider_session_id === provider
            ? { session_version: 2, previous_work_id: b.id }
            : {}),
        }),
        { code: "WORK_DONE" },
      );
    assert.equal(repo.rows("sessions").length, 1);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("invalid import input never creates a conversation", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-attach-invalid-")),
    repo = new SqliteRepository(join(dir, "db"));
  try {
    const service = new Workspace(repo);
    const { work } = await service.dispatch("create_work", {
      title: "W",
      brief: "B",
      references: [],
    });
    const input = {
      agent: "claude",
      cwd: dir,
      work_id: work.id,
      provider_session_id: provider,
    };
    for (const patch of [
      { agent: "other" },
      { work_id: "missing" },
      { work_id: null },
      { cwd: "/missing-directory" },
      { provider_session_id: "--resume" },
      { provider_session_id: provider + "\ncommand" },
    ])
      await assert.rejects(
        service.dispatch("attach_session", { ...input, ...patch }),
      );
    assert.equal(repo.rows("sessions").length, 0);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("imported sessions use resume in a real PTY; starting prevents Work movement and first-message injection", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-attach-runtime-")),
    repo = new SqliteRepository(join(dir, "db"));
  const agents = require("../../packages/agents"),
    codex = require("../../packages/agents/codex"),
    claude = require("../../packages/agents/claude");
  const originals = [agents.executable, codex.codexBridge, claude.claudeBridge];
  const binary = fakeCli(
    dir,
    'require("node:fs").writeFileSync(' +
      JSON.stringify(join(dir, "args")) +
      ', process.argv.slice(2).join("\\n") + "\\n");process.stdin.resume();',
  );
  agents.executable = () => binary;
  const dataDirectory = join(dir, "custom data");
  const runtime = new AgentRuntime(
      repo,
      undefined,
      undefined,
      undefined,
      undefined,
      dataDirectory,
    ),
    service = new Workspace(repo, runtime);
  try {
    const { work } = await service.dispatch("create_work", {
      title: "W",
      brief: "MUST NOT SEND",
      references: [],
    });
    const { work: other } = await service.dispatch("create_work", {
      title: "Other",
      brief: "B",
      references: [],
    });
    for (const agent of ["claude", "codex"]) {
      let release!: () => void;
      codex.codexBridge = claude.claudeBridge = async (...args: unknown[]) => {
        if (agent === "codex") assert.equal(args[7], dataDirectory);
        await new Promise<void>((r) => {
          release = r;
        });
        return { args: [], close: async () => {} };
      };
      const { session } = await service.dispatch("attach_session", {
        agent,
        cwd: dir,
        work_id: work.id,
        provider_session_id: provider,
      });
      await assert.rejects(
        service.dispatch("launch", { session: session.id }),
        /재개/,
      );
      const launch = service.dispatch("resume", { session: session.id });
      assert.equal(runtime.status(session.id), "running");
      assert.deepEqual(runtime.runningSessions(), [session.id]);
      await assert.rejects(
        service.dispatch("attach_session", {
          agent,
          cwd: dir,
          work_id: other.id,
          provider_session_id: provider,
          session_version: 1,
          previous_work_id: work.id,
        }),
        /실행 중/,
      );
      release();
      await launch;
      assert.equal(
        service.session(session.id).last_used_at,
        null,
        "a conversation nobody has typed in has no last use",
      );
      const { sessions } = await service.dispatch("list", {});
      assert.equal(
        sessions[0].id,
        session.id,
        "one just linked and reopened is listed first",
      );
      let args = "";
      for (let i = 0; i < 1500; i++) {
        try {
          args = readFileSync(join(dir, "args"), "utf8");
          if (
            args.includes(agent === "claude" ? "--resume" : "--no-alt-screen")
          )
            break;
        } catch {}
        await new Promise((r) => setTimeout(r, 20));
      }
      assert.deepEqual(args.trim().split("\n"), launchArguments(session, true));
      assert.deepEqual(runtime.runningSessions(), [session.id]);
      await runtime.stop(session.id);
      assert.deepEqual(runtime.runningSessions(), []);
    }
  } finally {
    await runtime.shutdown();
    repo.close();
    [agents.executable, codex.codexBridge, claude.claudeBridge] = originals;
    removeTemp(dir);
  }
});

test("a running conversation without a Work joins one at once: its jipsa command switches to that Work, and a second Work is refused", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-link-work-")),
    repo = new SqliteRepository(join(dir, "db"));
  const agents = require("../../packages/agents"),
    codex = require("../../packages/agents/codex");
  const originals = [agents.executable, codex.codexBridge];
  const binary = fakeCli(dir, "process.stdin.resume();");
  agents.executable = () => binary;
  codex.codexBridge = async () => ({
    args: [],
    close: async () => {},
  });
  const commands: [string | null, boolean][] = [];
  const runtime = new AgentRuntime(
      repo,
      () => {},
      (_terminal, work, changed) => {
        commands.push([work, changed]);
        return dir;
      },
    ),
    service = new Workspace(repo, runtime);
  try {
    const { work } = await service.dispatch("create_work", {
      title: "W",
      brief: "B",
      references: [],
    });
    const { work: other } = await service.dispatch("create_work", {
      title: "O",
      brief: "B",
      references: [],
    });
    const { session } = await service.dispatch("session", {
      agent: "codex",
      cwd: dir,
    });
    await service.dispatch("launch", { session: session.id });
    assert.equal(runtime.status(session.id), "running");
    assert.deepEqual(commands, [[null, false]]);
    await assert.rejects(
      service.dispatch("link_session_work", {
        session: session.id,
        session_version: 0,
        work_id: work.id,
      }),
      { code: "CONFLICT" },
    );
    const { session: linked } = await service.dispatch("link_session_work", {
      session: session.id,
      session_version: service.session(session.id).version,
      work_id: work.id,
    });
    assert.equal(linked.work_id, work.id);
    assert.deepEqual(commands.at(-1), [work.id, false]);
    await assert.rejects(
      service.dispatch("link_session_work", {
        session: session.id,
        session_version: linked.version,
        work_id: other.id,
      }),
      /이미 업무에 연결된 대화/,
    );
    await runtime.stop(session.id);
  } finally {
    await runtime.shutdown();
    repo.close();
    [agents.executable, codex.codexBridge] = originals;
    removeTemp(dir);
  }
});

test("a running conversation moves to another Work or out of its Work at once: its next jipsa command follows it and the old Work keeps a record", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-move-work-")),
    database = join(dir, "db"),
    repo = new SqliteRepository(database);
  const agents = require("../../packages/agents"),
    codex = require("../../packages/agents/codex");
  const originals = [agents.executable, codex.codexBridge];
  const binary = fakeCli(dir, "process.stdin.resume();");
  agents.executable = () => binary;
  let identity = (_value: object) => {};
  codex.codexBridge = async (
    _binary: string,
    _cwd: string,
    _env: object,
    changed: typeof identity,
  ) => {
    identity = changed;
    return { args: [], close: async () => {} };
  };
  const commands: [string | null, boolean][] = [];
  const runtime = new AgentRuntime(
      repo,
      () => {},
      (_terminal, work, changed) => {
        commands.push([work, changed]);
        return dir;
      },
    ),
    service = new Workspace(repo, runtime);
  try {
    const { work } = await service.dispatch("create_work", {
      title: "W",
      brief: "B",
      references: [],
    });
    const { work: other } = await service.dispatch("create_work", {
      title: "O",
      brief: "B",
      references: [],
    });
    const { session } = await service.dispatch("session", {
      agent: "codex",
      cwd: dir,
      work_id: work.id,
      title: "T",
    });
    await service.dispatch("launch", { session: session.id });
    identity({ id: "provider-1", foreground: true });
    await assert.rejects(
      service.dispatch("move_session_work", {
        session: session.id,
        session_version: 0,
        work_id: other.id,
      }),
      { code: "CONFLICT" },
    );
    const { session: moved } = await service.dispatch("move_session_work", {
      session: session.id,
      session_version: service.session(session.id).version,
      work_id: other.id,
    });
    assert.equal(moved.work_id, other.id);
    assert.deepEqual(commands.at(-1), [other.id, false]);
    const cli = resolve("dist/apps/cli/index.js"),
      launched = workCommandDirectory(
        "launched",
        work.id,
        database,
        cli,
        process.execPath,
        false,
        session.id,
      ),
      old = workCommandDirectory(
        "old",
        work.id,
        database,
        cli,
        process.execPath,
      ),
      jipsa = (path: string, command: string) =>
        spawnSync(shell, ["-c", "jipsa " + command], {
          encoding: "utf8",
          timeout: 30000,
          env: { ...process.env, PATH: path + delimiter + process.env.PATH },
        });
    assert.equal(JSON.parse(jipsa(launched, "work").stdout).title, "O");
    assert.deepEqual(JSON.parse(jipsa(old, "work").stdout).moved, [
      {
        conversation: "T",
        to: "O",
        moved_at: repo.rows("session_moves")[0].moved_at,
      },
    ]);
    const left = JSON.parse(jipsa(launched, "conversation leave").stdout);
    assert.equal(left.work, null);
    assert.equal(service.session(session.id).work_id, null);
    const board = jipsa(launched, "board");
    assert.equal(board.status, 2);
    assert.match(board.stdout, /has no Work/);
    await service.dispatch("list", {});
    assert.deepEqual(commands.at(-1), [null, false]);
    const back = JSON.parse(jipsa(launched, 'conversation move "W"').stdout);
    assert.equal(back.work, "W");
    assert.match(back.next, /jipsa guide, jipsa work and jipsa board/);
    assert.equal(jipsa(launched, "board").status, 0);
    identity({ id: "provider-2", foreground: true });
    const switched = repo.rows("sessions", {
      provider_session_id: "provider-2",
    })[0];
    assert.notEqual(switched.id, session.id);
    assert.deepEqual(runtime.runningSessions(), [switched.id]);
    assert.deepEqual(commands.at(-1), [work.id, false]);
    const { moves } = await service.dispatch("list", {});
    assert.deepEqual(
      moves.map((m: { from_work_id: string; to_work_id: string | null }) => [
        m.from_work_id,
        m.to_work_id,
      ]),
      [
        [work.id, other.id],
        [other.id, null],
      ],
    );
    assert.equal(jipsa(launched, "conversation leave").status, 0);
    assert.equal(jipsa(launched, "conversation leave").status, 2);
  } finally {
    await runtime.shutdown();
    repo.close();
    [agents.executable, codex.codexBridge] = originals;
    removeTemp(dir);
  }
});

test("the permission chosen when a conversation is opened becomes the CLI's own options, in its own words, and none follows the CLI's settings", () => {
  const claude = { agent: "claude", provider_session_id: "c" },
    codex = { agent: "codex", provider_session_id: "x" };
  for (const mode of ["manual", "auto", "bypassPermissions"])
    assert.deepEqual(launchArguments({ ...claude, permission: mode }, true), [
      "--resume",
      "c",
      "--permission-mode",
      mode,
    ]);
  for (const permission of [
    "on-request · workspace-write",
    "never · danger-full-access",
  ])
    assert.deepEqual(launchArguments({ ...codex, permission }, true), [
      "resume",
      "x",
      "--no-alt-screen",
    ]);
  for (const permission of [null, undefined, "", "auto", "anything"])
    assert.deepEqual(launchArguments({ ...codex, permission }, true), [
      "resume",
      "x",
      "--no-alt-screen",
    ]);
  assert.deepEqual(
    launchArguments({ ...claude, permission: "never · workspace-write" }, true),
    ["--resume", "c"],
  );
});
