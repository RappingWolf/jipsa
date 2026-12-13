import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync, spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { SqliteRepository, schemaVersion } from "../../packages/persistence";
import {
  Workspace,
  WorkDocuments,
  DocumentStatus,
} from "../../packages/application";
import { documentStates, documentStateRules } from "../../packages/documents";
import { english } from "../../packages/contracts";
import { downgradeSql } from "./database";
import { removeTemp } from "./temp";

test("document status CLI preserves explicit version, history, ownership and optimistic concurrency", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-status-")),
    db = join(dir, "work.db");
  const repo = new SqliteRepository(db),
    ws = new Workspace(repo),
    docs = new WorkDocuments(repo),
    state = new DocumentStatus(repo);
  try {
    const { work } = await ws.dispatch("create_work", {
      title: "업무",
      brief: "상태",
      references: [],
    });
    const { work: other } = await ws.dispatch("create_work", {
      title: "다른 업무",
      brief: "격리",
      references: [],
    });
    const file = join(dir, "plan.md");
    writeFileSync(file, "# 기획\n원문");
    const plan = docs.register(work.id, "plan", file),
      spec = docs.register(work.id, "spec", file);
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) =>
      JSON.parse(
        execFileSync(process.execPath, [cli, db, work.id, ...args], {
          encoding: "utf8",
        }),
      );
    const reasons = (
      Object.keys(documentStates) as (keyof typeof documentStates)[]
    )
      .filter((key) => documentStateRules[key].needsReason)
      .map((key) => documentStates[key]);
    for (const [key, rule] of Object.entries(documentStateRules)) {
      if (!rule.needsReason) continue;
      assert.throws(
        () => state.record(work.id, plan.document_id, 1, key, "", 0, "cli"),
        (e: Error) => {
          assert.equal(
            e.message,
            reasons.join("·") + " 상태의 근거를 적으세요",
          );
          const message = english(e.message);
          for (const name of reasons)
            assert.ok(message.includes(english(name)), message);
          assert.doesNotMatch(message, /[가-힣]/);
          return true;
        },
      );
    }
    assert.equal(run("status", plan.document_id).state.revision, 0);
    const first = run(
      "status",
      plan.document_id,
      "1",
      "review",
      "--reason",
      "범위 판단 필요",
      "--revision",
      "0",
    );
    assert.equal(first.actor, "cli");
    assert.equal(first.revision, 1);
    const second = state.record(
      work.id,
      plan.document_id,
      1,
      "ready",
      "요청·제외 범위 확인",
      1,
      "user",
    );
    assert.equal(second.revision, 2);
    const stale = spawnSync(
      process.execPath,
      [
        cli,
        db,
        work.id,
        "status",
        plan.document_id,
        "1",
        "draft",
        "--reason",
        "늦은 AI 응답",
        "--revision",
        "1",
      ],
      { encoding: "utf8" },
    );
    assert.equal(stale.status, 2);
    assert.equal(JSON.parse(stale.stdout).error.code, "CONFLICT");
    const saved = run("status", plan.document_id, "1");
    assert.equal(saved.state.status, "ready");
    assert.equal(saved.history.length, 2);
    assert.equal(saved.history[1].evidence, "범위 판단 필요");
    assert.equal(
      run("list").find((d: any) => d.document_id === plan.document_id)
        .progress[0].revision,
      2,
    );
    state.record(
      work.id,
      spec.document_id,
      1,
      "ready",
      "Spec 작성 확인",
      0,
      "cli",
    );
    assert.equal(run("status", spec.document_id).state.status, "ready");
    for (const invalid of [
      () =>
        state.record(other.id, plan.document_id, 1, "ready", "wrong", 0, "cli"),
      () =>
        state.record(work.id, plan.document_id, 1, "done", "wrong", 0, "cli"),
      () =>
        state.record(work.id, plan.document_id, 99, "draft", "wrong", 0, "cli"),
      () =>
        state.record(work.id, plan.document_id, 1, "done", "wrong", 2, "cli"),
      () => state.record(work.id, plan.document_id, 1, "ready", " ", 2, "cli"),
      () =>
        state.record(
          work.id,
          plan.document_id,
          1,
          "ready",
          "bad\x1b",
          2,
          "cli",
        ),
      () =>
        state.record(
          work.id,
          plan.document_id,
          1,
          "ready",
          "x".repeat(4001),
          2,
          "cli",
        ),
      () =>
        state.record(
          work.id,
          plan.document_id,
          1,
          "ready",
          "reason",
          undefined,
          "cli",
        ),
    ])
      assert.throws(invalid);
    assert.equal(state.list(work.id, plan.document_id).length, 2);
    assert.equal(docs.read(work.id, plan.document_id, 1).sha256, plan.sha256);
    writeFileSync(file, "# 기획\n새 요구");
    docs.register(work.id, "plan", file, [], plan.document_id);
    assert.equal(run("status", plan.document_id).version, 2);
    assert.equal(run("status", plan.document_id).state.revision, 0);
    assert.equal(run("status", plan.document_id, "1").state.status, "ready");
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("DB14 status evidence migrates losslessly once, old implementation records stay stored but hidden, and history survives reopening", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-status-migrate-")),
    file = join(dir, "work.db");
  let repo = new SqliteRepository(file);
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "업무",
      brief: "근거 보존",
      references: [],
    });
    const src = join(dir, "spec.md");
    writeFileSync(src, "# Spec");
    const doc = new WorkDocuments(repo).register(work.id, "spec", src);
    repo.close();
    const db = new DatabaseSync(file);
    db.exec(
      downgradeSql(
        14,
        `DROP TABLE document_progress; CREATE TABLE document_progress(work_id TEXT,document_id TEXT,version INTEGER,status TEXT,evidence TEXT,updated REAL,PRIMARY KEY(work_id,document_id,version)); ALTER TABLE works DROP COLUMN status; ALTER TABLE works DROP COLUMN version; ALTER TABLE improvements DROP COLUMN status; ALTER TABLE improvements DROP COLUMN archived;`,
      ),
    );
    db.prepare("INSERT INTO document_progress VALUES(?,?,?,?,?,?)").run(
      work.id,
      doc.document_id,
      1,
      "done",
      "기존 구현 근거\n검사 통과",
      1234,
    );
    const before = db.prepare("SELECT * FROM document_progress").get();
    db.close();
    repo = new SqliteRepository(file);
    const migrated = new DatabaseSync(file, { readOnly: true });
    const { aspect, actor, revision, ...preserved } = {
      ...migrated.prepare("SELECT * FROM document_progress").get(),
    };
    migrated.close();
    assert.deepEqual(preserved, { ...before });
    assert.equal(aspect, "implementation");
    assert.equal(actor, "unknown");
    assert.equal(revision, 1);
    const state = new DocumentStatus(repo);
    assert.deepEqual(state.list(work.id, doc.document_id), []);
    state.record(
      work.id,
      doc.document_id,
      1,
      "draft",
      "다시 작성 중",
      0,
      "cli",
    );
    repo.close();
    repo = new SqliteRepository(file, false);
    assert.equal(
      new DocumentStatus(repo).list(work.id, doc.document_id).length,
      1,
    );
    repo.close();
    repo = new SqliteRepository(file);
    assert.equal(
      readdirSync(dir).filter((n) => n.includes(`before-v${schemaVersion}`))
        .length,
      1,
    );
    const check = new DatabaseSync(file, { readOnly: true });
    try {
      assert.deepEqual(check.prepare("PRAGMA foreign_key_check").all(), []);
      assert.equal(
        check.prepare("PRAGMA user_version").get()?.user_version,
        schemaVersion,
      );
    } finally {
      check.close();
    }
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("obsolete marks a document no longer needed: it needs a reason and the v19 migration keeps old states", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-obsolete-")),
    file = join(dir, "work.db");
  let repo = new SqliteRepository(file);
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "업무",
      brief: "겹치는 문서 정리",
      references: [],
    });
    const src = join(dir, "work-plan.md");
    writeFileSync(src, "# 작업 계획");
    const doc = new WorkDocuments(repo).register(work.id, "plan", src);
    new DocumentStatus(repo).record(
      work.id,
      doc.document_id,
      1,
      "ready",
      "검토 끝",
      0,
      "cli",
    );
    repo.close();
    const db = new DatabaseSync(file);
    db.exec(
      downgradeSql(
        18,
        `ALTER TABLE document_progress RENAME TO progress_v18;
      CREATE TABLE document_progress (
        work_id TEXT NOT NULL, document_id TEXT NOT NULL, version INTEGER NOT NULL,
        aspect TEXT NOT NULL CHECK(aspect IN ('document','implementation')),
        status TEXT NOT NULL, evidence TEXT NOT NULL, updated REAL NOT NULL,
        actor TEXT NOT NULL CHECK(actor IN ('user','cli','unknown')),
        revision INTEGER NOT NULL CHECK(revision > 0),
        CHECK((aspect='document' AND status IN ('draft','review','ready','superseded')) OR
              (aspect='implementation' AND status IN ('todo','doing','done'))),
        PRIMARY KEY(work_id,document_id,version,aspect,revision),
        FOREIGN KEY(work_id,document_id,version) REFERENCES work_documents(work_id,document_id,version)
      );
      INSERT INTO document_progress SELECT * FROM progress_v18;
      DROP TABLE progress_v18;`,
      ),
    );
    db.close();
    repo = new SqliteRepository(file);
    const state = new DocumentStatus(repo);
    assert.equal(state.list(work.id, doc.document_id)[0].status, "ready");
    assert.throws(
      () =>
        state.record(work.id, doc.document_id, 1, "obsolete", " ", 1, "cli"),
      /근거/,
    );
    state.record(
      work.id,
      doc.document_id,
      1,
      "obsolete",
      "명세서가 같은 내용을 다루고 작업 계획은 결정 전 내용이라 낡음",
      1,
      "cli",
    );
    assert.deepEqual(
      state
        .list(work.id, doc.document_id)
        .map((p) => p.status)
        .sort(),
      ["obsolete", "ready"],
    );
    assert.equal(
      readdirSync(dir).filter((n) => n.includes(`before-v${schemaVersion}`))
        .length,
      1,
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a person adopts a document version directly, and the AI adopts one or changes an adopted one only with the person's answer", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-adopt-")),
    repo = new SqliteRepository(join(dir, "work.db")),
    ws = new Workspace(repo),
    docs = new WorkDocuments(repo),
    state = new DocumentStatus(repo);
  try {
    const { work } = await ws.dispatch("create_work", {
      title: "업무",
      brief: "채택",
      references: [],
    });
    const file = join(dir, "plan.md");
    writeFileSync(file, "# 기획\n1판");
    const plan = docs.register(work.id, "plan", file);
    const record = (
      version: number,
      status: string,
      revision: number,
      actor: "user" | "cli",
      confirmed?: string,
    ) =>
      state.record(
        work.id,
        plan.document_id,
        version,
        status,
        status === "ready" ? "1판 확인" : "",
        revision,
        actor,
        confirmed,
      );
    assert.throws(
      () => record(1, "adopted", 0, "cli"),
      /받은 답을 넣어 다시 기록하세요/,
    );
    assert.equal(record(1, "adopted", 0, "user").actor, "user");
    assert.throws(
      () => record(1, "review", 1, "cli"),
      /받은 답을 넣어 다시 기록하세요/,
    );
    writeFileSync(file, "# 기획\n2판");
    docs.register(work.id, "plan", file, [], plan.document_id);
    assert.equal(record(2, "ready", 0, "cli").status, "ready");
    assert.deepEqual(
      state.list(work.id, plan.document_id).map((p) => [p.version, p.status]),
      [
        [2, "ready"],
        [1, "adopted"],
      ],
    );
    assert.equal(record(1, "review", 1, "user").status, "review");
    assert.equal(
      record(1, "adopted", 2, "cli", "사용자 10-30 대화: 1판으로 간다")
        .evidence,
      "사람 확인: 사용자 10-30 대화: 1판으로 간다",
    );
    assert.throws(
      () => record(1, "review", 3, "cli"),
      /받은 답을 넣어 다시 기록하세요/,
    );
    assert.equal(
      record(1, "review", 3, "cli", "사용자 10-30 대화: 다시 보자").status,
      "review",
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
