import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  mkdtempSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  SqliteRepository,
  schemaVersion,
  staleBackups,
} from "../../packages/persistence";
import { Workspace } from "../../packages/application";
import { launchArguments } from "../../packages/agents";
import { sessionMarks } from "../../packages/conversations/shared";
import { removeTemp } from "./temp";

test("legacy migration preserves conversation identity and makes a restorable backup before removing work data", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-migrate-"));
  const path = join(dir, "work.db");
  try {
    const old = new DatabaseSync(path);
    old.exec(`PRAGMA foreign_keys=ON;
      CREATE TABLE works(id TEXT PRIMARY KEY, data TEXT);
      INSERT INTO works VALUES ('w','old agreement');
      CREATE TABLE sessions(id TEXT PRIMARY KEY, version INTEGER, agent TEXT, cwd TEXT,
        work_id TEXT REFERENCES works(id), task_id TEXT, created REAL, updated_at REAL,
        title TEXT, provider_session_id TEXT, launched_at REAL, last_context_at REAL);
      INSERT INTO sessions VALUES ('s',8,'codex','/tmp','w','t',1,2,'기존 대화','provider-id',1,3);
      CREATE TABLE session_links(session_id TEXT REFERENCES sessions(id), work_id TEXT REFERENCES works(id));
      INSERT INTO session_links VALUES ('s','w');
      CREATE TABLE handoffs(session_id TEXT REFERENCES sessions(id), work_id TEXT REFERENCES works(id));
    `);
    old.close();
    let repo = new SqliteRepository(path);
    const expected = [
      {
        id: "s",
        version: 8,
        agent: "codex",
        cwd: "/tmp",
        created: 1,
        updated_at: 2,
        title: "기존 대화",
        provider_session_id: "provider-id",
        launched_at: 1,
        work_id: null,
        initial_prompt: null,
        model: null,
        effort: null,
        hidden: 0,
        mark: "normal",
        last_used_at: null,
      },
    ];
    assert.deepEqual(repo.rows("sessions"), expected);
    repo.close();
    repo = new SqliteRepository(path);
    assert.deepEqual(repo.rows("sessions"), expected);
    repo.close();
    const current = new DatabaseSync(path);
    assert.deepEqual(
      current
        .prepare("SELECT name FROM sqlite_master WHERE type='table'")
        .all()
        .map((r) => r.name),
      [
        "sessions",
        "works",
        "memos",
        "work_documents",
        "document_notes",
        "user_macros",
        "document_folders",
        "document_purposes",
        "work_tasks",
        "document_paths",
        "document_reads",
        "session_guides",
        "document_progress",
        "deploys",
        "deploy_items",
        "session_moves",
        "document_tags",
        "document_transfers",
        "session_agents",
        "document_favorites",
        "task_links",
        "deploy_orders",
        "document_drawings",
        "deploy_services",
        "document_refs",
        "notices",
        "daily_reports",
        "daily_notes",
        "reminders",
        "work_sections",
      ],
    );
    assert.equal(
      current.prepare("PRAGMA integrity_check").get()!.integrity_check,
      "ok",
    );
    assert.equal(current.prepare("PRAGMA foreign_key_check").all().length, 0);
    current.close();
    const backups = readdirSync(dir).filter((name) => name.endsWith(".bak"));
    assert.equal(
      backups.filter((name) => name.includes(`before-v${schemaVersion}`))
        .length,
      1,
    );
    const saved = new DatabaseSync(
      join(
        dir,
        backups.find((name) => name.includes(`before-v${schemaVersion}`))!,
      ),
      { readOnly: true },
    );
    assert.equal(
      saved.prepare("SELECT work_id FROM sessions").get()!.work_id,
      "w",
    );
    assert.equal(
      saved.prepare("SELECT data FROM works").get()!.data,
      "old agreement",
    );
    saved.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("new sessions are independent and retired commands are rejected before mutation", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-session-"));
  const repo = new SqliteRepository(join(dir, "db"));
  try {
    const calls: unknown[] = [];
    const app = new Workspace(repo, {
      launch: async (session, resume) => {
        calls.push([session.provider_session_id, resume]);
      },
      input: () => {},
      resize: () => {},
      stop: async () => {},
      status: () => "not_running",
    });
    const s = (
      await app.dispatch("session", { agent: "claude", cwd: dir, work: "old" })
    ).session;
    assert.equal(s.work_id, null);
    repo.update(
      "sessions",
      { id: s.id },
      { provider_session_id: "exact-provider-id" },
    );
    await app.dispatch("resume", { session: s.id });
    assert.deepEqual(calls, [["exact-provider-id", true]]);
    const before = repo.rows("sessions");
    for (const action of [
      "context",
      "inspect",
      "bind",
      "create",
      "handoff",
      "fork_session",
      "propose",
      "apply",
      "reject",
      "confirm",
      "authorize",
      "status",
      "evidence",
      "remind",
    ])
      await assert.rejects(app.dispatch(action, { session: s.id }), {
        code: "UNKNOWN_COMMAND",
      });
    assert.deepEqual(repo.rows("sessions"), before);
    assert.deepEqual(Object.keys(await app.dispatch("list", {})), [
      "works",
      "sessions",
      "moves",
    ]);
    await assert.rejects(app.dispatch("session", { agent: "other", cwd: dir }));
    await assert.rejects(
      app.dispatch("session", { agent: "claude", cwd: join(dir, "없는 폴더") }),
      { code: "INVALID_INPUT", message: "작업 폴더가 아닙니다" },
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("provider launch and resume never inject work instructions or connection credentials", () => {
  const s = {
    id: "jipsa-id",
    provider_session_id: "provider-id",
    agent: "codex",
  };
  assert.deepEqual(launchArguments(s, true), [
    "resume",
    "provider-id",
    "--no-alt-screen",
  ]);
  assert.deepEqual(launchArguments({ ...s, agent: "claude" }, true), [
    "--resume",
    "provider-id",
  ]);
  assert.deepEqual(launchArguments({ ...s, agent: "claude" }, false), [
    "--session-id",
    "provider-id",
  ]);
  assert.doesNotMatch(
    launchArguments(s, false).join(" "),
    /context|connection|guides|업무|workflow/i,
  );
  assert.throws(
    () => launchArguments({ ...s, provider_session_id: null }, true),
    /이어갈 대화가 없습니다/,
  );
});

test("a conversation resumed after moving to another Work is flagged once so it re-reads the guide", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-moved-"));
  const repo = new SqliteRepository(join(dir, "db"));
  try {
    const app = new Workspace(repo, {
      launch: async () => {},
      input() {},
      resize() {},
      stop: async () => {},
      status: () => "not_running",
    });
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work;
    const first = await create("처음 업무"),
      second = await create("옮긴 업무");
    const { session } = await app.dispatch("session", {
      agent: "codex",
      cwd: dir,
      work_id: first.id,
    });
    const run = async (action: string) =>
      (await app.dispatch(action, { session: session.id })).moved;
    assert.equal(await run("launch"), false);
    assert.equal(await run("resume"), false);
    repo.update("sessions", { id: session.id }, { work_id: second.id });
    assert.equal(await run("resume"), true);
    assert.equal(await run("resume"), false);
    repo.update("sessions", { id: session.id }, { work_id: null });
    assert.equal(await run("resume"), false);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an older app opening newer data names the backup taken before that upgrade, and only the latest backup stays", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-backups-"));
  const path = join(dir, "work.db");
  try {
    new SqliteRepository(path).close();
    const db = new DatabaseSync(path);
    db.exec(`PRAGMA user_version=${schemaVersion + 1}`);
    db.close();
    const before = join(dir, `work.db.before-v${schemaVersion + 1}-5.bak`);
    writeFileSync(before, "");
    assert.throws(
      () => new SqliteRepository(path),
      (e: any) => e.code === "VERSION_NEWER" && e.message.includes(before),
    );
    assert.throws(
      () => new SqliteRepository(path, false),
      (e: any) => e.code === "VERSION_MISMATCH",
    );
    for (let i = 0; i < 7; i++) {
      const name = join(dir, "work.db.before-v" + i + "-" + i + ".bak");
      writeFileSync(name, "");
      utimesSync(name, 1000 + i, 1000 + i);
    }
    writeFileSync(join(dir, "work.db.before-v0-0.bak-wal"), "");
    utimesSync(before, 1, 1);
    assert.deepEqual(
      staleBackups(path)
        .map((file) => file.slice(dir.length + 1))
        .sort(),
      [
        "work.db.before-v0-0.bak",
        "work.db.before-v0-0.bak-wal",
        "work.db.before-v1-1.bak",
        "work.db.before-v2-2.bak",
        "work.db.before-v3-3.bak",
        "work.db.before-v4-4.bak",
        "work.db.before-v5-5.bak",
        `work.db.before-v${schemaVersion + 1}-5.bak`,
      ],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the AI renames and marks its own conversation through the Work CLI", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-conversation-cli-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const app = new Workspace(repo);
    const { work } = await app.dispatch("create_work", {
      title: "Work",
      brief: "b",
      references: [],
    });
    const { session } = await app.dispatch("session", {
      agent: "claude",
      cwd: dir,
      work_id: work.id,
    });
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (conversation: string, ...args: string[]) =>
      JSON.parse(
        spawnSync(
          process.execPath,
          [cli, db, work.id, "conversation", ...args],
          {
            encoding: "utf8",
            timeout: 30000,
            env: { ...process.env, JIPSA_SESSION: conversation },
          },
        ).stdout,
      );
    assert.deepEqual(run(session.id, "rename", "배포 확인"), {
      title: "배포 확인",
      mark: "normal",
    });
    assert.deepEqual(run(session.id, "mark", "reference"), {
      title: "배포 확인",
      mark: "reference",
    });
    assert.equal(app.session(session.id).mark, "reference");
    assert.equal(
      run(session.id, "mark", "secret").error.message,
      "Conversation flag: " + sessionMarks.join(", "),
    );
    assert.match(run("", "rename", "x").error.message, /this conversation/);
    const { session: loose } = await app.dispatch("session", {
      agent: "claude",
      cwd: dir,
    });
    assert.deepEqual(
      run(loose.id, "rename", "업무 없는 대화"),
      { title: "업무 없는 대화", mark: "normal" },
      "a conversation without a Work renames itself",
    );
    assert.equal(run(loose.id, "mark", "unneeded").mark, "unneeded");
    assert.equal(
      run(session.id, "rename", "   ").error.message,
      "Session name: a non-empty string is required",
    );
  } finally {
    repo.close();
    removeTemp(dir);
  }
});
