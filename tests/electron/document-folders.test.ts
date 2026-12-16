import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { SqliteRepository, schemaVersion } from "../../packages/persistence";
import {
  Workspace,
  WorkDocuments,
  sendDocument,
} from "../../packages/application";
import { downgradeSql } from "./database";
import { removeTemp } from "./temp";

test("document folders are kept per document across versions, validated, and moved by the Work CLI", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-folders-"));
  const db = join(dir, "work.db");
  let repo = new SqliteRepository(db);
  try {
    const app = new Workspace(repo);
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work;
    const work = await create("Work"),
      other = await create("Other");
    const docs = new WorkDocuments(repo);
    const file = join(dir, "plan.md");
    writeFileSync(file, "# v1");
    const plan = docs.register(work.id, "plan", file);
    const spec = docs.register(work.id, "spec", join(dir, "plan.md"));
    const foreign = docs.register(other.id, "plan", file);
    const folderOf = (id: string) =>
      docs
        .list(work.id)
        .filter((d) => d.document_id === id)
        .map((d) => d.folder ?? null);

    assert.deepEqual(docs.moveToFolder(work.id, plan.document_id, " 기획 "), {
      document_id: plan.document_id,
      folder: "기획",
    });
    writeFileSync(file, "# v2");
    assert.equal(docs.register(work.id, "plan", file).version, 2);
    assert.deepEqual(folderOf(plan.document_id), ["기획", "기획"]);
    assert.deepEqual(folderOf(spec.document_id), [null]);

    for (const [id, folder] of [
      ["plan", "기획"],
      [foreign.document_id, "기획"],
      ["missing", "기획"],
      [plan.document_id, "a\nb"],
      [plan.document_id, "x".repeat(41)],
      [plan.document_id, 3],
    ] as const)
      assert.throws(() => docs.moveToFolder(work.id, id, folder));
    assert.deepEqual(folderOf(plan.document_id), ["기획", "기획"]);

    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) =>
      JSON.parse(
        execFileSync(process.execPath, [cli, db, work.id, ...args], {
          encoding: "utf8",
        }),
      );
    assert.deepEqual(run("folder", spec.document_id, "Spec"), {
      document_id: spec.document_id,
      folder: "Spec",
    });
    assert.equal(run("folder", plan.document_id, "").folder, null);
    assert.deepEqual(run("favorite", spec.document_id, "on"), {
      document_id: spec.document_id,
      favorite: true,
    });
    assert.ok(
      docs
        .list(work.id)
        .some((d) => d.document_id === spec.document_id && d.favorite),
    );
    run("favorite", spec.document_id, "off");
    assert.ok(
      !docs
        .list(work.id)
        .some((d) => d.document_id === spec.document_id && d.favorite),
    );
    assert.throws(() => run("favorite", spec.document_id, "yes"));
    const listed = run("list");
    assert.deepEqual(
      [
        ...new Set(listed.map((d: any) => d.document_id + ":" + d.folder)),
      ].sort(),
      [plan.document_id + ":null", spec.document_id + ":Spec"].sort(),
    );
    const report = join(dir, "report.md");
    writeFileSync(report, "v1");
    const save = (path: string, folder: string) =>
      run("save", "report", path, "--purpose", "결과", "--folder", folder);
    assert.throws(() => save(report, "x".repeat(41)));
    assert.equal(run("list").length, listed.length);
    const saved = save(report, "결과");
    writeFileSync(saved.working_copy, "v2");
    assert.throws(() => save(saved.working_copy, "x".repeat(41)));
    assert.equal(run("list").length, listed.length + 1);
    assert.equal(save(saved.working_copy, "결과").version, 2);
    repo.close();

    const old = new DatabaseSync(db);
    old.exec(downgradeSql(16, "DROP TABLE document_folders;"));
    old.close();
    repo = new SqliteRepository(db);
    assert.equal(new WorkDocuments(repo).list(work.id).length, 5);
    assert.ok(
      readdirSync(dir).some((name) =>
        name.startsWith(`work.db.before-v${schemaVersion}-`),
      ),
    );
    const check = new DatabaseSync(db, { readOnly: true });
    try {
      assert.equal(
        check.prepare("PRAGMA user_version").get()?.user_version,
        schemaVersion,
      );
    } finally {
      check.close();
    }
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("a favourite document stays a favourite across versions and moves, and is cleared by unstarring it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-favorites-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const app = new Workspace(repo);
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work;
    const work = await create("Work"),
      other = await create("Other");
    const docs = new WorkDocuments(repo);
    const file = join(dir, "plan.md");
    writeFileSync(file, "# v1");
    const plan = docs.register(work.id, "plan", file).document_id;
    const starred = (w: string) =>
      docs
        .list(w)
        .filter((d) => d.favorite)
        .map((d) => [d.document_id, d.version]);
    assert.deepEqual(docs.favorite(work.id, plan, true), {
      document_id: plan,
      favorite: true,
    });
    writeFileSync(file, "# v2");
    docs.register(work.id, "plan", file);
    assert.deepEqual(starred(work.id), [
      [plan, 2],
      [plan, 1],
    ]);
    assert.throws(
      () => docs.favorite(other.id, plan, true),
      /등록된 문서가 없습니다/,
    );
    docs.favorite(work.id, plan, false);
    assert.deepEqual(starred(work.id), []);
    docs.favorite(work.id, plan, true);
    sendDocument(repo, work.id, plan, other.id, "move");
    assert.deepEqual(starred(other.id), [
      [plan, 2],
      [plan, 1],
    ]);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
