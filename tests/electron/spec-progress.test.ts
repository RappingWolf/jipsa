import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SqliteRepository, schemaVersion } from "../../packages/persistence";
import {
  Workspace,
  WorkDocuments,
  DocumentList,
  DocumentStatus,
} from "../../packages/application";
import { downgradeSql } from "./database";

test("a Spec keeps only its document status, hides old implementation records and survives the v14 migration", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-progress-"));
  const path = join(dir, "work.db");
  let repo = new SqliteRepository(path);
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "Spec 상태",
      brief: "완료 근거",
      references: [],
    });
    const file = join(dir, "spec.md");
    writeFileSync(file, "# Spec\n요구 A");
    const spec = new WorkDocuments(repo).register(work.id, "spec", file);
    const status = new DocumentStatus(repo);
    assert.throws(
      () =>
        status.record(work.id, spec.document_id, 1, "done", "구현함", 0, "cli"),
      /^Error: 문서 상태: draft, review, ready, adopted, superseded, obsolete$/,
    );
    const ready = status.record(
      work.id,
      spec.document_id,
      1,
      "ready",
      "검토함",
      0,
      "cli",
    );
    const old = new DatabaseSync(path);
    old
      .prepare(
        "INSERT INTO document_progress VALUES (?,?,?,'implementation','done','이전 구현 기록',1,'user',1)",
      )
      .run(work.id, spec.document_id, 1);
    old.close();
    assert.deepEqual(status.list(work.id, spec.document_id), [ready]);
    assert.deepEqual(
      new DocumentList(repo).forWork(work.id).documents[0].progress,
      [ready],
    );
    repo.close();
    const before = new DatabaseSync(path);
    before.exec(
      downgradeSql(
        13,
        "DROP TABLE document_progress; ALTER TABLE works DROP COLUMN status; ALTER TABLE works DROP COLUMN version; ALTER TABLE improvements DROP COLUMN status; ALTER TABLE improvements DROP COLUMN archived;",
      ),
    );
    const rows = before.prepare("SELECT * FROM work_documents").all();
    before.close();
    repo = new SqliteRepository(path);
    assert.deepEqual(
      new DocumentStatus(repo).list(work.id, spec.document_id),
      [],
    );
    const after = new DatabaseSync(path);
    try {
      assert.deepEqual(
        after.prepare("SELECT * FROM work_documents").all(),
        rows,
      );
      assert.equal(
        after.prepare("PRAGMA user_version").get()?.user_version,
        schemaVersion,
      );
      assert.deepEqual(after.prepare("PRAGMA foreign_key_check").all(), []);
    } finally {
      after.close();
    }
    assert.ok(
      readdirSync(dir).some((n) => n.includes(`before-v${schemaVersion}`)),
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
