import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import {
  SqliteRepository,
  movedDocumentTables,
  documentProgressAspect,
  schemaVersion,
} from "../../packages/persistence";
import {
  taskActors,
  taskKinds,
  taskStatuses,
} from "../../packages/tasks/shared";
import {
  documentSendModes,
  documentStates,
  documentStatusActors,
} from "../../packages/documents/shared";
import { workStatuses } from "../../packages/works/shared";
import { memoAuthors, memoStatuses } from "../../packages/memos/shared";
import { noteColors } from "../../packages/contracts/shared";
import { sessionMarks } from "../../packages/conversations/shared";
import { deployStates } from "../../packages/deploys/shared";
import { DocumentList, Workspace } from "../../packages/application";
import { downgradeSql } from "./database";

test("a new database has exactly these tables and columns at the current version", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-shape-"));
  try {
    new SqliteRepository(join(dir, "work.db")).close();
    const db = new DatabaseSync(join(dir, "work.db"), { readOnly: true });
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
      )
      .all()
      .map(({ name }) => String(name));
    const shape = tables.map(
      (table) =>
        table +
        ": " +
        db
          .prepare(`PRAGMA table_info(${table})`)
          .all()
          .map(({ name }) => name)
          .join(" "),
    );
    const version = db.prepare("PRAGMA user_version").get()?.user_version;
    db.close();
    assert.equal(version, schemaVersion);
    assert.deepEqual(shape, [
      "daily_notes: id kind title color width body_json position side_position shown updated",
      "daily_reports: id agent written writer",
      "deploy_items: deploy_id work_id number services_json state updated note link",
      "deploy_orders: deploy_id work_id why",
      "deploy_services: deploy_id service state updated",
      "deploys: id name planned_on closed_at note",
      "document_drawings: work_id document_id version shapes_json updated",
      "document_favorites: work_id document_id",
      "document_folders: work_id document_id folder",
      "document_notes: id work_id document_id version quote text created updated line_start line_end sent resolved reply replied",
      "document_paths: work_id document_id path",
      "document_progress: work_id document_id version aspect status evidence updated actor revision",
      "document_purposes: work_id document_id purpose",
      "document_reads: work_id document_id session version",
      "document_refs: work_id document_id refs_json",
      "document_tags: work_id document_id tag",
      "document_transfers: kind from_work_id from_document_id from_version to_work_id to_document_id name sent_at",
      "memos: id content version created updated_at status archived name color work_id task width height rotation position author card_x card_y session_id opacity remind_on board step place list_json",
      "notices: id session_id work_id text took source created read target",
      "reminders: target before changed sent",
      "session_agents: session_id agents ended updated_at",
      "session_guides: session_id work_id",
      "session_moves: session_id from_work_id to_work_id moved_at continued_as",
      "sessions: id version agent cwd created updated_at title provider_session_id launched_at work_id initial_prompt model effort hidden mark last_used_at",
      "task_links: work_id number other_work_id other_number created",
      "user_macros: id title description instruction include_context created updated",
      "work_documents: document_id work_id kind version name content sha256 bases created",
      "work_sections: id work_id name about command cwd minutes approved result_json failed ran created deleted",
      "work_tasks: work_id number title criteria status important blocked evidence record_json done_by done_at version created updated kind story position parent",
      "works: id title brief references_json created status version show_deploy_tag",
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("every CHECK list in a new database allows exactly the members of the definition it mirrors", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-checks-"));
  try {
    new SqliteRepository(join(dir, "work.db")).close();
    const db = new DatabaseSync(join(dir, "work.db"), { readOnly: true });
    const checks: [string, string, readonly string[]][] = [
      ["work_tasks", "status", taskStatuses],
      ["work_tasks", "kind", taskKinds],
      ["work_tasks", "done_by", taskActors],
      ["document_transfers", "kind", Object.keys(documentSendModes)],
      [
        "document_progress",
        "aspect",
        [documentProgressAspect, "implementation"],
      ],
      [
        "document_progress",
        "aspect='implementation' AND status",
        ["todo", "doing", "done"],
      ],
      [
        "document_progress",
        `aspect='${documentProgressAspect}' AND status`,
        Object.keys(documentStates),
      ],
      ["document_progress", "actor", Object.keys(documentStatusActors)],
      ["works", "status", workStatuses],
      ["memos", "color", noteColors],
      ["memos", "status", memoStatuses],
      ["memos", "author", memoAuthors],
      ["sessions", "mark", sessionMarks],
      ["deploy_items", "state", deployStates],
    ];
    const allowed = checks.map(([table, column]) => {
      const { sql } = db
        .prepare("SELECT sql FROM sqlite_master WHERE name = ?")
        .get(table) as { sql: string };
      const list = sql.match(new RegExp(`\\b${column} IN \\(([^)]*)\\)`));
      return [...(list?.[1] ?? "").matchAll(/'([^']*)'/g)]
        .map((m) => m[1])
        .sort();
    });
    db.close();
    assert.deepEqual(
      allowed,
      checks.map(([, , members]) => [...members].sort()),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("opening a previous database lets one document refresh read the versions once without visiting their bodies", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-doc-list-"));
  const path = join(dir, "work.db");
  try {
    const initial = new SqliteRepository(path);
    const { work } = await new Workspace(initial).dispatch("create_work", {
      title: "One",
      brief: "b",
      references: [],
    });
    initial.close();
    const old = new DatabaseSync(path);
    old.exec("DROP INDEX work_document_list;");
    old
      .prepare("INSERT INTO work_documents VALUES (?,?,?,?,?,?,?,?,?)")
      .run("doc", work.id, "plan", 1, "plan.txt", "body", "hash", "[]", 1);
    old.close();
    const repo = new SqliteRepository(path);
    try {
      assert.equal(repo.backup, null);
      const calls = t.mock.method(DatabaseSync.prototype, "prepare");
      const { documents, moved } = new DocumentList(repo).forWork(work.id);
      calls.mock.restore();
      assert.deepEqual(
        documents.map((d) => d.name),
        ["plan.txt"],
      );
      assert.deepEqual(moved, []);
      assert.equal(repo.readDocument(work.id, "doc")?.content, "body");
      const queries = calls.mock.calls
        .map((c) => c.arguments[0])
        .filter((sql) => /FROM work_documents/i.test(sql));
      assert.equal(queries.length, 1);
      const db = new DatabaseSync(path, { readOnly: true });
      try {
        const plan = db
          .prepare("EXPLAIN QUERY PLAN " + queries[0])
          .all(work.id);
        assert.match(
          plan.map((row) => row.detail).join("\n"),
          /USING COVERING INDEX work_document_list/,
        );
      } finally {
        db.close();
      }
    } finally {
      repo.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a database whose Works still carry the old kind column keeps every Work after it is opened", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-work-kind-"));
  const path = join(dir, "work.db");
  try {
    const repo = new SqliteRepository(path);
    for (const title of ["One", "Two"])
      await new Workspace(repo).dispatch("create_work", {
        title,
        brief: "b",
        references: [],
      });
    const works = repo.rows("works");
    repo.close();
    const old = new DatabaseSync(path);
    old.exec(downgradeSql(50));
    old.close();
    const opened = new SqliteRepository(path);
    try {
      assert.deepEqual(opened.rows("works"), works);
    } finally {
      opened.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("moving a document to another Work carries every table that holds its rows", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-move-"));
  try {
    new SqliteRepository(join(dir, "work.db")).close();
    const db = new DatabaseSync(join(dir, "work.db"), { readOnly: true });
    const holding = (
      db
        .prepare(
          "SELECT m.name FROM sqlite_master m JOIN pragma_table_info(m.name) c WHERE m.type = 'table' AND c.name = 'document_id'",
        )
        .all() as { name: string }[]
    ).map((row) => row.name);
    db.close();
    const deleted = ["document_folders"];
    assert.deepEqual(
      holding.filter((table) => !deleted.includes(table)).sort(),
      [...movedDocumentTables].sort(),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the change mark stays put while reading and moves when the app or the jipsa command writes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-mark-"));
  try {
    const app = new SqliteRepository(join(dir, "work.db")),
      cli = new SqliteRepository(join(dir, "work.db"), false),
      work = { title: "t", brief: "b", references: [] };
    const first = app.changeMark();
    app.rows("works");
    assert.equal(app.changeMark(), first);
    await new Workspace(app).dispatch("create_work", work);
    const own = app.changeMark();
    assert.notEqual(own, first);
    await new Workspace(cli).dispatch("create_work", work);
    assert.notEqual(app.changeMark(), own);
    app.close();
    cli.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
