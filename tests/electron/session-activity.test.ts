import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SqliteRepository } from "../../packages/persistence";
import { Workspace } from "../../packages/application";
import { launchArguments } from "../../packages/agents";
import { claudeRecordedEvents } from "../../packages/agents/claude";
import { codexNotices } from "../../packages/agents/codex";
import { claudeHookEvents } from "../../packages/activity/claude";
import { codexNoticeMethods } from "../../packages/activity/codex";

test("the session list reads transcript activity only for running sessions", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-activity-"));
  const repo = new SqliteRepository(join(dir, "db"));
  try {
    let running = "";
    const read: string[] = [];
    const summary = { state: "waiting" as const, step: null, since: 10 };
    const app = new Workspace(
      repo,
      {
        launch: async () => {},
        input: () => {},
        resize: () => {},
        stop: async () => {},
        status: (id) => (id === running ? "running" : "not_running"),
      },
      {
        boards: () => [],
        detail: () => null,
        find: () => ({ hits: [], next: null }),
        agent: () => null,
        effort: () => null,
        turns: () => [],
        unstarted: () => null,
        moved: () => {},
        forget: () => {},
        continued: () => null,
        summary: (session) => {
          read.push(session.id);
          return summary;
        },
      },
    );
    running = (await app.dispatch("session", { agent: "claude", cwd: dir }))
      .session.id;
    const stopped = (
      await app.dispatch("session", { agent: "codex", cwd: dir })
    ).session.id;
    const sessions = (await app.dispatch("list", {})).sessions;
    const activity = (id: string) =>
      sessions.find((s: { id: string }) => s.id === id).activity;
    assert.deepEqual(activity(running), summary);
    assert.equal(activity(stopped), null);
    assert.deepEqual(read, [running]);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the step board gets the turn state the activity package decides from when the running conversation started, and none for a stopped one", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-activity-"));
  const repo = new SqliteRepository(join(dir, "db"));
  try {
    let running = "";
    const asked: (number | null | undefined)[] = [];
    const app = new Workspace(
      repo,
      {
        launch: async () => {},
        input: () => {},
        resize: () => {},
        stop: async () => {},
        status: (id) => (id === running ? "running" : "not_running"),
        startedAt: () => 50,
      },
      {
        boards: () => [
          { asked: 10, answered: null, question: "q", answer: null, steps: [] },
        ],
        detail: () => null,
        find: () => ({ hits: [], next: null }),
        agent: () => null,
        effort: () => null,
        turns: () => [],
        unstarted: () => null,
        moved: () => {},
        forget: () => {},
        continued: () => null,
        summary: (_, alive) => {
          asked.push(alive);
          return { state: "waiting", step: null, since: 10 };
        },
      },
    );
    const { session } = await app.dispatch("session", {
      agent: "claude",
      cwd: dir,
    });
    running = session.id;
    assert.equal(
      (await app.dispatch("activity_boards", { session: session.id })).state,
      "waiting",
    );
    assert.deepEqual(asked, [50]);
    running = "";
    assert.equal(
      (await app.dispatch("activity_boards", { session: session.id })).state,
      null,
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a conversation whose Claude transcript continued under a new id is resumed and listed under that id, and its step records move with it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-activity-"));
  const repo = new SqliteRepository(join(dir, "db"));
  try {
    const old = "6f1c2a9e-0d4b-4c41-9a51-3f5a7d2b8c10",
      next = "eb9d5654-0ba1-44e3-a40d-c1cd60286ff7";
    let running = "";
    const launched: Record<string, any>[] = [],
      read: string[] = [],
      moves: string[][] = [];
    const app = new Workspace(
      repo,
      {
        launch: async (session) => {
          launched.push(session);
        },
        input: () => {},
        resize: () => {},
        stop: async () => {},
        status: (id) => (id === running ? "running" : "not_running"),
      },
      {
        boards: () => [],
        detail: () => null,
        find: () => ({ hits: [], next: null }),
        agent: () => null,
        effort: () => null,
        turns: () => [],
        unstarted: () => null,
        moved: (from, to) => void moves.push([from, to]),
        forget: () => {},
        continued: (session) =>
          session.provider_session_id === old ? next : null,
        summary: (session) => {
          read.push(session.provider_session_id);
          return null;
        },
      },
    );
    const { session } = await app.dispatch("session", {
      agent: "claude",
      cwd: dir,
    });
    repo.update("sessions", { id: session.id }, { provider_session_id: old });
    await app.dispatch("resume", { session: session.id });
    assert.equal(launched[0].provider_session_id, next);
    assert.equal(app.session(session.id).provider_session_id, next);
    repo.update("sessions", { id: session.id }, { provider_session_id: old });
    running = session.id;
    const [listed] = (await app.dispatch("list", {})).sessions;
    assert.equal(listed.provider_session_id, next);
    assert.deepEqual(read, [next]);
    assert.equal(app.session(session.id).provider_session_id, next);
    assert.deepEqual(
      moves,
      [
        [old, next],
        [old, next],
      ],
      "each time the ID changes, the step records are moved to the new ID",
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("resuming reapplies the conversation's last effort instead of the start setting", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-activity-"));
  const repo = new SqliteRepository(join(dir, "db"));
  try {
    const launched: Record<string, any>[] = [];
    const app = new Workspace(
      repo,
      {
        launch: async (session) => {
          launched.push(session);
        },
        input: () => {},
        resize: () => {},
        stop: async () => {},
        status: () => "not_running",
      },
      {
        boards: () => [],
        detail: () => null,
        find: () => ({ hits: [], next: null }),
        agent: () => null,
        summary: () => null,
        effort: () => "max",
        turns: () => [],
        unstarted: () => null,
        moved: () => {},
        forget: () => {},
        continued: () => null,
      },
    );
    const { session } = await app.dispatch("session", {
      agent: "claude",
      cwd: dir,
      model: "opus",
      effort: "medium",
      turns: () => [],
    });
    await app.dispatch("launch", { session: session.id });
    await app.dispatch("resume", { session: session.id });
    assert.equal(launched[0].resume_effort, undefined);
    assert.equal(launched[1].resume_effort, "max");
    const id = "6f1c2a9e-0d4b-4c41-9a51-3f5a7d2b8c10";
    assert.deepEqual(
      launchArguments({ ...launched[1], provider_session_id: id }, true),
      ["--resume", id, "--effort", "max"],
    );
    assert.deepEqual(
      launchArguments(
        {
          agent: "codex",
          provider_session_id: id,
          effort: "low",
          turns: () => [],
          unstarted: () => null,
          resume_effort: "high",
        },
        true,
      ),
      ["resume", id, "--no-alt-screen", "-c", 'model_reasoning_effort="high"'],
    );
    assert.deepEqual(
      launchArguments(
        {
          agent: "claude",
          provider_session_id: id,
          effort: "medium",
          turns: () => [],
          unstarted: () => null,
          resume_effort: null,
        },
        true,
      ),
      ["--resume", id],
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the hook events and notices a conversation subscribes to are exactly the ones the step parsers handle", () => {
  assert.deepEqual(
    [...claudeRecordedEvents].sort(),
    [...claudeHookEvents].sort(),
  );
  assert.deepEqual([...codexNotices].sort(), [...codexNoticeMethods].sort());
});
