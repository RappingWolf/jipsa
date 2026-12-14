import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Workspace } from "../../packages/application";
import { SqliteRepository, schemaVersion } from "../../packages/persistence";
import { downgradeSql } from "./database";

test("Work completion and memo archive are independent, reversible and reject stale edits", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-state-")),
    path = join(dir, "work.db");
  let repo = new SqliteRepository(path);
  try {
    let app = new Workspace(repo);
    const { work } = await app.dispatch("create_work", {
      title: "업무",
      brief: "보존",
      references: [],
    });
    const { session } = await app.dispatch("session", {
      agent: "claude",
      cwd: dir,
      work_id: work.id,
    });
    const { note } = await app.dispatch("memo_save", {
      content: "수정할 내용",
    });
    assert.equal(note.status, "open");
    assert.equal(note.archived, 0);
    const done = (
      await app.dispatch("memo_state", {
        id: note.id,
        version: 1,
        status: "done",
      })
    ).note;
    assert.equal(done.status, "done");
    assert.equal(done.archived, 0);
    const archived = (
      await app.dispatch("memo_state", {
        id: note.id,
        version: 2,
        archived: true,
      })
    ).note;
    assert.equal(archived.status, "done");
    assert.equal(archived.archived, 1);
    await assert.rejects(
      app.dispatch("memo_save", {
        id: note.id,
        version: 2,
        content: "stale",
      }),
      { code: "CONFLICT" },
    );
    await assert.rejects(
      app.dispatch("memo_state", {
        id: note.id,
        version: 2,
        status: "open",
      }),
      { code: "CONFLICT" },
    );
    for (const patch of [{}, { status: "approved" }, { archived: "false" }])
      await assert.rejects(
        app.dispatch("memo_state", {
          id: note.id,
          version: 3,
          ...patch,
        }),
        { code: "INVALID_INPUT" },
      );
    let current = work;
    for (const status of ["paused", "done", "active"])
      current = (
        await app.dispatch("work_status", {
          work_id: work.id,
          version: current.version,
          status,
        })
      ).work;
    await assert.rejects(
      app.dispatch("work_status", {
        work_id: work.id,
        version: 1,
        status: "done",
      }),
      { code: "CONFLICT" },
    );
    await assert.rejects(
      app.dispatch("work_status", {
        work_id: work.id,
        version: current.version,
        status: "ready",
      }),
      { code: "INVALID_INPUT" },
    );
    assert.deepEqual(app.session(session.id), session);
    assert.equal(current.brief, work.brief);
    repo.close();
    repo = new SqliteRepository(path);
    app = new Workspace(repo);
    assert.equal(app.work(work.id).status, "active");
    assert.deepEqual((await app.dispatch("memo_list", {})).notes, [archived]);
    let restored = (
      await app.dispatch("memo_state", {
        id: note.id,
        version: 3,
        archived: false,
      })
    ).note;
    assert.equal(restored.status, "done");
    restored = (
      await app.dispatch("memo_state", {
        id: note.id,
        version: 4,
        status: "open",
      })
    ).note;
    assert.equal(restored.content, note.content);
    assert.equal(restored.archived, 0);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a renamed Work keeps its new name after reopening and refuses a stale version or a blank or long name", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-work-rename-")),
    path = join(dir, "work.db");
  let repo = new SqliteRepository(path);
  try {
    const app = new Workspace(repo);
    const { work } = await app.dispatch("create_work", {
      title: "옛 이름",
      brief: "보존",
      references: [],
    });
    const { work: renamed } = await app.dispatch("rename_work", {
      work_id: work.id,
      version: work.version,
      title: "  새 이름  ",
    });
    assert.equal(renamed.title, "새 이름");
    for (const [version, title, code] of [
      [work.version, "다른 이름", "CONFLICT"],
      [renamed.version, " ", "INVALID_INPUT"],
      [renamed.version, "가".repeat(121), "INVALID_INPUT"],
    ])
      await assert.rejects(
        app.dispatch("rename_work", { work_id: work.id, version, title }),
        { code },
      );
    repo.close();
    repo = new SqliteRepository(path);
    const reopened = new Workspace(repo).work(work.id);
    assert.equal(reopened.title, "새 이름");
    assert.equal(reopened.brief, "보존");
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("DB15 migration preserves every old field, backs up once and reopens with independent defaults", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-state-migration-")),
    path = join(dir, "work.db");
  try {
    const seed = new SqliteRepository(path),
      app = new Workspace(seed);
    await app.dispatch("create_work", {
      title: "과거 업무",
      brief: "배경",
      references: [],
    });
    await app.dispatch("memo_save", { content: "기존 메모" });
    seed.close();
    const old = new DatabaseSync(path);
    old.exec(
      downgradeSql(
        15,
        "ALTER TABLE works DROP COLUMN status; ALTER TABLE works DROP COLUMN version; ALTER TABLE improvements DROP COLUMN status; ALTER TABLE improvements DROP COLUMN archived;",
      ),
    );
    const before = Object.fromEntries(
      ["works", "improvements"].map((table) => [
        table,
        old
          .prepare(`SELECT * FROM ${table}`)
          .all()
          .map((row) => ({ ...row })),
      ]),
    );
    old.close();
    for (let n = 0; n < 2; n++) {
      const repo = new SqliteRepository(path);
      try {
        assert.deepEqual(
          repo.rows("works"),
          before.works.map((row) => ({
            ...row,
            status: "active",
            version: 1,
            show_deploy_tag: 1,
          })),
        );
        assert.deepEqual(
          repo.rows("memos"),
          before.improvements.map((row) => ({
            ...row,
            status: "open",
            archived: 0,
            name: "",
            color: "yellow",
            work_id: null,
            task: null,
            width: null,
            height: null,
            rotation: 0,
            position: null,
            author: "user",
            card_x: null,
            card_y: null,
            session_id: null,
            opacity: null,
            remind_on: null,
            board: null,
            step: null,
            place: null,
            list_json: null,
          })),
        );
      } finally {
        repo.close();
      }
    }
    const backups = readdirSync(dir).filter((file) =>
      file.includes(`before-v${schemaVersion}`),
    );
    assert.equal(backups.length, 1);
    const backup = new DatabaseSync(join(dir, backups[0]), { readOnly: true });
    try {
      for (const table of ["works", "improvements"])
        assert.deepEqual(
          backup
            .prepare(`SELECT * FROM ${table}`)
            .all()
            .map((row) => ({ ...row })),
          before[table],
        );
    } finally {
      backup.close();
    }
    const check = new DatabaseSync(path, { readOnly: true });
    try {
      assert.equal(
        check.prepare("PRAGMA integrity_check").get()?.integrity_check,
        "ok",
      );
      assert.deepEqual(check.prepare("PRAGMA foreign_key_check").all(), []);
    } finally {
      check.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
