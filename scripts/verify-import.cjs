const { existsSync, mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir, homedir } = require("node:os");
const { join } = require("node:path");
const { DatabaseSync, backup } = require("node:sqlite");
const assert = require("node:assert/strict");
const { isDeepStrictEqual } = require("node:util");
const {
  SqliteRepository,
  schemaVersion,
} = require("../dist/packages/persistence");
const same = (table, actual, expected) => {
  if (isDeepStrictEqual(actual, expected)) return;
  const differ = [];
  for (let i = 0; i < Math.max(actual.length, expected.length); i++)
    if (!isDeepStrictEqual(actual[i], expected[i]))
      differ.push((actual[i] ?? expected[i]).id ?? i);
  throw Error(
    `${table} changed: ${expected.length} rows before, ${actual.length} after; differing rows ${differ.join(", ")}`,
  );
};
async function legacyFixture(dir) {
  const path = join(dir, "before-upgrade.db");
  const {
    Workspace,
    WorkDocuments,
    WorkTasks,
  } = require("../dist/packages/application");
  const { downgradeSql } = require("../dist/tests/electron/database");
  const repo = new SqliteRepository(path);
  try {
    const workspace = new Workspace(repo);
    const { work } = await workspace.dispatch("create_work", {
      title: "Import",
      brief: "Upgrade check",
      references: [],
    });
    await workspace.dispatch("session", {
      agent: "codex",
      cwd: dir,
      work_id: work.id,
    });
    new WorkTasks(repo).add(work.id, { title: "Keep this task" });
    const file = join(dir, "plan.txt");
    writeFileSync(file, "Keep this document");
    new WorkDocuments(repo).register(work.id, "plan", file);
  } finally {
    repo.close();
  }
  const db = new DatabaseSync(path);
  try {
    db.exec(downgradeSql(45));
  } finally {
    db.close();
  }
  return path;
}
(async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-import-check-"));
  try {
    const local = join(
      process.env.JIPSA_DATA_DIR || join(homedir(), ".jipsa"),
      "work.db",
    );
    const db =
      process.argv[2] || (existsSync(local) ? local : await legacyFixture(dir));
    const source = new DatabaseSync(db, { readOnly: true });
    try {
      await backup(source, join(dir, "snapshot.db"));
    } finally {
      source.close();
    }
    const snapshot = new DatabaseSync(join(dir, "snapshot.db"));
    const fields =
      "id,version,agent,cwd,created,COALESCE(updated_at,created) AS updated_at,title,provider_session_id,launched_at";
    const before = snapshot
      .prepare(`SELECT ${fields} FROM sessions ORDER BY id`)
      .all()
      .map((r) => ({ ...r }));
    const hasWorks = snapshot
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='works'",
      )
      .get();
    const worksBefore = hasWorks
      ? snapshot
          .prepare("SELECT * FROM works ORDER BY id")
          .all()
          .map((r) => ({ ...r }))
      : null;
    const sourceVersion = snapshot
      .prepare("PRAGMA user_version")
      .get().user_version;
    const linksBefore =
      sourceVersion >= 3
        ? snapshot
            .prepare(
              "SELECT id,work_id,initial_prompt FROM sessions ORDER BY id",
            )
            .all()
            .map((r) => ({ ...r }))
        : null;
    const preserved = {};
    for (const table of ["sessions", "memos"]) {
      if (sourceVersion >= 6)
        preserved[table] = snapshot
          .prepare(
            `SELECT * FROM ${table === "memos" && sourceVersion < 36 ? "improvements" : table} ORDER BY rowid`,
          )
          .all()
          .map((r) => ({ ...r }));
    }
    const documentsBefore =
      sourceVersion >= 7
        ? snapshot
            .prepare(
              "SELECT * FROM work_documents ORDER BY work_id,kind,version",
            )
            .all()
            .map((r) => ({ ...r }))
        : [];
    const tasksBefore =
      sourceVersion >= 18
        ? snapshot
            .prepare("SELECT * FROM work_tasks ORDER BY work_id,number")
            .all()
            .map((r) => ({
              kind: "task",
              story: null,
              position: null,
              parent: null,
              ...r,
            }))
        : [];
    const notesBefore =
      sourceVersion >= 11
        ? snapshot
            .prepare("SELECT * FROM document_notes ORDER BY id")
            .all()
            .map((r) => ({ ...r }))
        : [];
    const macrosBefore =
      sourceVersion >= 13
        ? snapshot
            .prepare("SELECT * FROM user_macros ORDER BY id")
            .all()
            .map((r) => ({ ...r }))
        : [];
    const progressBefore =
      sourceVersion >= 14
        ? snapshot
            .prepare(
              "SELECT * FROM document_progress ORDER BY work_id,document_id,version",
            )
            .all()
            .map((r) => ({ ...r }))
        : [];
    snapshot.close();
    for (let i = 0; i < 2; i++) {
      const repo = new SqliteRepository(join(dir, "snapshot.db"));
      same(
        "sessions",
        repo
          .rows("sessions")
          .map(
            ({
              work_id,
              initial_prompt,
              model,
              effort,
              hidden,
              mark,
              last_used_at,
              ...s
            }) => s,
          )
          .sort((a, b) => a.id.localeCompare(b.id)),
        before,
      );
      if (sourceVersion >= 3 && worksBefore)
        same(
          "works",
          repo
            .rows("works")
            .map((row) => {
              if (sourceVersion < 16) {
                delete row.status;
                delete row.version;
              }
              if (sourceVersion < 25) delete row.kind;
              if (sourceVersion < 26) delete row.show_deploy_tag;
              return row;
            })
            .sort((a, b) => a.id.localeCompare(b.id)),
          worksBefore,
        );
      if (linksBefore)
        same(
          "sessions work links",
          repo
            .rows("sessions")
            .map(({ id, work_id, initial_prompt }) => ({
              id,
              work_id,
              initial_prompt,
            }))
            .sort((a, b) => a.id.localeCompare(b.id)),
          linksBefore,
        );
      for (const [table, rows] of Object.entries(preserved))
        same(
          table,
          repo
            .rows(table)
            .map((row) =>
              table === "sessions"
                ? Object.fromEntries(
                    Object.entries(row).filter(
                      ([key]) =>
                        !(sourceVersion < 9 && key === "hidden") &&
                        !(
                          sourceVersion < 10 &&
                          ["mark", "last_used_at"].includes(key)
                        ),
                    ),
                  )
                : Object.fromEntries(
                    Object.entries(row).filter(
                      ([key]) =>
                        !(
                          sourceVersion < 16 &&
                          ["status", "archived"].includes(key)
                        ) &&
                        !(
                          sourceVersion < 29 &&
                          [
                            "name",
                            "color",
                            "work_id",
                            "task",
                            "width",
                            "height",
                            "rotation",
                            "position",
                          ].includes(key)
                        ) &&
                        !(
                          sourceVersion < 44 &&
                          ["session_id", "opacity"].includes(key)
                        ) &&
                        !(sourceVersion < 45 && key === "remind_on") &&
                        !(
                          sourceVersion < 46 &&
                          ["reply", "replied"].includes(key)
                        ),
                    ),
                  ),
            ),
          rows,
        );
      for (const old of documentsBefore) {
        const versions = repo.listDocuments(old.work_id);
        const entry = versions.find(
          (d) =>
            d.kind === old.kind &&
            d.name === old.name &&
            d.version === old.version,
        );
        assert.ok(entry, "missing document version");
        const actual = repo.readDocument(
          old.work_id,
          entry.document_id,
          entry.version,
        );
        for (const field of [
          "work_id",
          "kind",
          "version",
          "name",
          "content",
          "sha256",
          "created",
        ])
          assert.ok(
            actual[field] === old[field],
            `work_documents ${field} changed for ${entry.document_id} version ${entry.version}`,
          );
        const bases = JSON.parse(old.bases);
        assert.equal(actual.bases.length, bases.length);
        for (let j = 0; j < bases.length; j++) {
          const previous = bases[j],
            current = actual.bases[j];
          assert.equal(current.kind, previous.kind);
          assert.equal(current.version, previous.version);
          const reference = repo.readDocument(
            old.work_id,
            current.document_id,
            current.version,
          );
          assert.ok(reference, "lost basis reference");
          if (previous.document_id)
            assert.equal(current.document_id, previous.document_id);
        }
      }
      repo.close();
    }
    const result = new DatabaseSync(join(dir, "snapshot.db"));
    new SqliteRepository(join(dir, "fresh.db")).close();
    const fresh = new DatabaseSync(join(dir, "fresh.db"));
    const tables = (db) =>
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
        )
        .all()
        .map((r) => r.name);
    const migrated = tables(result);
    assert.deepEqual(migrated, tables(fresh));
    fresh.close();
    assert.equal(
      result.prepare("PRAGMA integrity_check").get().integrity_check,
      "ok",
    );
    assert.equal(result.prepare("PRAGMA foreign_key_check").all().length, 0);
    same(
      "document_notes",
      result
        .prepare("SELECT * FROM document_notes ORDER BY id")
        .all()
        .map((r) => {
          const row = { ...r };
          if (sourceVersion < 12) {
            delete row.line_start;
            delete row.line_end;
          }
          if (sourceVersion < 46) {
            delete row.reply;
            delete row.replied;
          }
          return row;
        }),
      notesBefore.map((r) => (sourceVersion < 22 ? { ...r, sent: null } : r)),
    );
    same(
      "user_macros",
      result
        .prepare("SELECT * FROM user_macros ORDER BY id")
        .all()
        .map((r) => ({ ...r })),
      macrosBefore,
    );
    same(
      "document_progress",
      result
        .prepare(
          "SELECT * FROM document_progress ORDER BY work_id,document_id,version",
        )
        .all()
        .map((r) => ({ ...r })),
      progressBefore.map((r) =>
        sourceVersion < 15
          ? { ...r, aspect: "implementation", actor: "unknown", revision: 1 }
          : r,
      ),
    );
    same(
      "work_tasks",
      result
        .prepare("SELECT * FROM work_tasks ORDER BY work_id,number")
        .all()
        .map((r) => ({ ...r })),
      tasksBefore,
    );
    assert.equal(
      result.prepare("PRAGMA user_version").get().user_version,
      schemaVersion,
    );
    result.close();
    console.log(
      JSON.stringify({
        sessions_preserved: before.length,
        document_versions_preserved: documentsBefore.length,
        tasks_preserved: tasksBefore.length,
        tables: migrated,
        reopen: "pass",
      }),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
