import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { SqliteRepository, schemaVersion } from "../../packages/persistence";
import { WorkDocuments, Workspace } from "../../packages/application";
import { downgradeSql } from "./database";
import { removeTemp } from "./temp";

async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-notes-")),
    path = join(dir, "work.db");
  const repo = new SqliteRepository(path),
    app = new Workspace(repo),
    docs = new WorkDocuments(repo);
  const { work } = await app.dispatch("create_work", {
    title: "기획 검토",
    brief: "메모",
    references: [],
  });
  const { work: other } = await app.dispatch("create_work", {
    title: "다른 업무",
    brief: "격리",
    references: [],
  });
  const file = join(dir, "plan.md");
  writeFileSync(file, "# 기획\n기존 **약속**을 유지합니다.");
  const first = docs.register(work.id, "plan", file),
    second = docs.register(work.id, "spec", file);
  return { dir, path, repo, docs, work, other, file, first, second };
}
test("document notes preserve version and quote, survive reopening and never change source", async () => {
  const f = await fixture();
  let repo = f.repo;
  try {
    const n = f.docs.saveNote(
      f.work.id,
      f.first.document_id,
      1,
      "어떤 약속인지 설명해주세요.",
      "기존 약속을 유지합니다.",
    );
    writeFileSync(f.file, "# 변경된 기획\n다음 버전");
    const latest = f.docs.register(f.work.id, "plan", f.file);
    assert.equal(latest.version, 2);
    const edited = f.docs.saveNote(
      f.work.id,
      f.first.document_id,
      1,
      "기획·Spec에 동일한 기준을 써주세요.\n질문도 있습니다.",
      n.quote,
      n.id,
    );
    assert.equal(edited.created, n.created);
    assert.equal(edited.version, 1);
    assert.equal(edited.quote, n.quote);
    assert.equal(
      f.docs.read(f.work.id, f.first.document_id, 1).sha256,
      f.first.sha256,
    );
    assert.throws(
      () =>
        f.docs.saveNote(f.work.id, f.first.document_id, 2, "x", n.quote, n.id),
      /기준/,
    );
    assert.throws(
      () =>
        f.docs.saveNote(
          f.work.id,
          f.first.document_id,
          1,
          "x",
          "새 인용",
          n.id,
        ),
      /기준/,
    );
    repo.close();
    repo = new SqliteRepository(f.path, false);
    const docs = new WorkDocuments(repo);
    assert.deepEqual(
      docs.notes(f.work.id, f.first.document_id).map((n) => ({ ...n })),
      [edited],
    );
    assert.deepEqual(docs.notes(f.work.id, f.second.document_id), []);
    docs.deleteNote(f.work.id, f.first.document_id, n.id);
    assert.deepEqual(docs.notes(f.work.id, f.first.document_id), []);
    assert.equal(
      docs.read(f.work.id, f.first.document_id).sha256,
      latest.sha256,
    );
  } finally {
    repo.close();
    rmSync(f.dir, { recursive: true, force: true });
  }
});
test("notes and handoff enforce Work/document scope and input limits with exact selected notes only", async () => {
  const f = await fixture();
  try {
    const id = f.first.document_id,
      work = f.work.id;
    const note = f.docs.saveNote(work, id, 1, "질문 A\n질문 B", "기존 약속");
    const excluded = f.docs.saveNote(work, id, 1, "NOT SELECTED");
    assert.throws(() => f.docs.notes(f.other.id, id));
    assert.throws(() => f.docs.saveNote(f.other.id, id, 1, "x"));
    assert.throws(() =>
      f.docs.saveNote(work, f.second.document_id, 1, "x", "", note.id),
    );
    assert.throws(() => f.docs.deleteNote(work, f.second.document_id, note.id));
    for (const text of ["", " ", "\x1b[200~", "line\rnext", "a".repeat(4001)])
      assert.throws(() => f.docs.saveNote(work, id, 1, text));
    assert.throws(() => f.docs.saveNote(work, id, 1, "x", "a".repeat(2001)));
    assert.throws(() => f.docs.saveNote(work, id, 99, "x"));
    const command = "'/tmp/work cli'";
    const make = (ids: string[]) => f.docs.notesPrompt(work, id, ids, command);
    for (const ids of [[], ["missing"], [note.id, note.id]])
      assert.throws(() => make(ids));
    assert.throws(() =>
      f.docs.notesPrompt(work, f.second.document_id, [note.id], command),
    );
    writeFileSync(f.file, "latest");
    f.docs.register(work, "plan", f.file);
    const prompt = make([note.id]).prompt;
    assert.ok(prompt.includes(command + " read " + id + " 1"));
    assert.ok(prompt.includes("과거 버전 기준"));
    assert.ok(prompt.includes(note.text));
    assert.ok(prompt.includes(note.quote));
    assert.ok(!prompt.includes(excluded.text));
    assert.ok(prompt.includes("--document " + id));
    assert.ok(
      f.docs
        .notesPrompt(work, id, [note.id], command, "en")
        .prompt.includes("older version"),
    );
    const large = Array.from(
      { length: 4 },
      () => f.docs.saveNote(work, id, 2, "가".repeat(4000)).id,
    );
    assert.throws(() => make(large), /16,000/);
    assert.equal(f.docs.notes(work, id).length, 6);
  } finally {
    f.repo.close();
    rmSync(f.dir, { recursive: true, force: true });
  }
});
test("v10 migration backs up and preserves every prior row with version-linked notes and idempotent reopen", async () => {
  const f = await fixture();
  f.repo.close();
  try {
    const old = new DatabaseSync(f.path);
    old.exec(
      downgradeSql(
        10,
        "DROP TABLE document_progress; DROP TABLE user_macros; DROP TABLE document_notes; ALTER TABLE works DROP COLUMN status; ALTER TABLE works DROP COLUMN version; ALTER TABLE improvements DROP COLUMN status; ALTER TABLE improvements DROP COLUMN archived;",
      ),
    );
    const tables = ["works", "sessions", "improvements", "work_documents"];
    const snapshot = tables.map((table) =>
      old
        .prepare(`SELECT * FROM ${table}`)
        .all()
        .map((r) => ({ ...r })),
    );
    old.close();
    assert.throws(() => new SqliteRepository(f.path, false), /버전/);
    for (let i = 0; i < 2; i++) {
      const repo = new SqliteRepository(f.path);
      repo.close();
      const current = new DatabaseSync(f.path);
      try {
        assert.equal(
          current.prepare("PRAGMA user_version").get()?.user_version,
          schemaVersion,
        );
        tables.forEach((table, i) =>
          assert.deepEqual(
            current
              .prepare(
                `SELECT * FROM ${table === "improvements" ? "memos" : table}`,
              )
              .all()
              .map((r) => ({ ...r })),
            snapshot[i].map((row) =>
              table === "works"
                ? {
                    ...row,
                    status: "active",
                    version: 1,
                    kind: "dev",
                    show_deploy_tag: 1,
                  }
                : table === "improvements"
                  ? { ...row, status: "open", archived: 0 }
                  : row,
            ),
          ),
        );
        current.exec("PRAGMA foreign_keys=ON");
        assert.throws(
          () =>
            current
              .prepare(
                "INSERT INTO document_notes (id,work_id,document_id,version,quote,text,created,updated) VALUES('bad',?,?,99,'','x',1,1)",
              )
              .run(f.work.id, f.first.document_id),
          /FOREIGN KEY/,
        );
        assert.deepEqual(current.prepare("PRAGMA foreign_key_check").all(), []);
      } finally {
        current.close();
      }
    }
    const backups = readdirSync(f.dir).filter((n) =>
      n.includes(`before-v${schemaVersion}`),
    );
    assert.equal(backups.length, 1);
    const backup = new DatabaseSync(join(f.dir, backups[0]), {
      readOnly: true,
    });
    try {
      assert.equal(
        backup.prepare("PRAGMA user_version").get()?.user_version,
        10,
      );
      tables.forEach((table, i) =>
        assert.deepEqual(
          backup
            .prepare(`SELECT * FROM ${table}`)
            .all()
            .map((r) => ({ ...r })),
          snapshot[i],
        ),
      );
    } finally {
      backup.close();
    }
  } finally {
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test("line anchors preserve exact location in repeated text and reject invalid or changed ranges", async () => {
  const f = await fixture();
  try {
    writeFileSync(f.file, "같은 문장\n다른 문장\n같은 문장");
    const d = f.docs.register(f.work.id, "plan", f.file);
    const note = f.docs.saveNote(
      f.work.id,
      d.document_id,
      d.version,
      "두 번째 같은 문장에 메모",
      "같은 문장",
      "",
      { start: 3, end: 3 },
    );
    assert.equal(note.line_start, 3);
    assert.equal(note.line_end, 3);
    for (const anchor of [
      { start: 0, end: 1 },
      { start: 3, end: 2 },
      { start: 1, end: 4 },
      { start: 1.5, end: 2 },
    ])
      assert.throws(
        () =>
          f.docs.saveNote(
            f.work.id,
            d.document_id,
            d.version,
            "x",
            "",
            "",
            anchor,
          ),
        /줄 범위/,
      );
    assert.throws(
      () =>
        f.docs.saveNote(
          f.work.id,
          d.document_id,
          d.version,
          "x",
          note.quote,
          note.id,
          { start: 1, end: 1 },
        ),
      /기준/,
    );
    assert.ok(
      f.docs
        .notesPrompt(f.work.id, d.document_id, [note.id], "jipsa")
        .prompt.includes("L3"),
    );
    const changed = f.docs.saveNote(
      f.work.id,
      d.document_id,
      d.version,
      "수정",
      note.quote,
      note.id,
      { start: 3, end: 3 },
    );
    assert.equal(changed.line_start, 3);
  } finally {
    f.repo.close();
    rmSync(f.dir, { recursive: true, force: true });
  }
});
test("v11 notes migrate with unknown positions, retaining every note without guessing a new anchor", async () => {
  const f = await fixture();
  const note = f.docs.saveNote(
    f.work.id,
    f.first.document_id,
    1,
    "기존 메모",
    "기존 약속",
  );
  f.repo.close();
  try {
    const old = new DatabaseSync(f.path);
    old.exec(
      downgradeSql(
        11,
        "DROP TABLE document_progress; DROP TABLE user_macros; ALTER TABLE document_notes DROP COLUMN line_end; ALTER TABLE document_notes DROP COLUMN line_start; ALTER TABLE works DROP COLUMN status; ALTER TABLE works DROP COLUMN version; ALTER TABLE improvements DROP COLUMN status; ALTER TABLE improvements DROP COLUMN archived;",
      ),
    );
    old.close();
    for (let i = 0; i < 2; i++) {
      const repo = new SqliteRepository(f.path),
        docs = new WorkDocuments(repo);
      try {
        assert.deepEqual(
          docs.notes(f.work.id, f.first.document_id).map((n) => ({ ...n })),
          [note],
        );
      } finally {
        repo.close();
      }
    }
    assert.equal(
      readdirSync(f.dir).filter((n) => n.includes(`before-v${schemaVersion}`))
        .length,
      1,
    );
  } finally {
    rmSync(f.dir, { recursive: true, force: true });
  }
});
test("notes put into a conversation are marked sent until edited, and older notes start unsent after a backup", async () => {
  const f = await fixture();
  let repo = f.repo;
  try {
    const a = f.docs.saveNote(
        f.work.id,
        f.first.document_id,
        1,
        "범위를 줄여 주세요.",
      ),
      b = f.docs.saveNote(
        f.work.id,
        f.first.document_id,
        1,
        "용어를 맞춰 주세요.",
      );
    assert.equal(a.sent, null);
    f.docs.markNotesSent(f.work.id, f.first.document_id, [a.id]);
    const note = (id: string) =>
      f.docs.notes(f.work.id, f.first.document_id).find((n) => n.id === id)!;
    assert.ok(note(a.id).sent! >= a.updated);
    assert.equal(note(b.id).sent, null);
    for (const [document, ids] of [
      [f.first.document_id, ["missing"]],
      [f.first.document_id, []],
      [f.second.document_id, [b.id]],
    ] as const)
      assert.throws(
        () => f.docs.markNotesSent(f.work.id, document, [...ids]),
        (e: any) => e.code === "NOTE_NOT_FOUND",
      );
    f.docs.saveNote(
      f.work.id,
      f.first.document_id,
      1,
      "범위를 더 줄여 주세요.",
      "",
      a.id,
    );
    assert.equal(note(a.id).sent, null);
    f.docs.resolveNotes(f.work.id, f.first.document_id, [a.id], true);
    assert.ok(note(a.id).resolved! >= a.updated);
    assert.equal(note(b.id).resolved, null);
    f.docs.saveNote(
      f.work.id,
      f.first.document_id,
      1,
      "범위를 더 줄여 주세요.",
      "",
      a.id,
    );
    assert.ok(
      note(a.id).resolved,
      "editing a resolved request keeps it resolved",
    );
    f.docs.resolveNotes(f.work.id, f.first.document_id, [a.id], false);
    assert.equal(note(a.id).resolved, null);
    assert.throws(
      () => f.docs.resolveNotes(f.work.id, f.second.document_id, [b.id], true),
      (e: any) => e.code === "NOTE_NOT_FOUND",
    );
    f.docs.markNotesSent(f.work.id, f.first.document_id, [b.id]);
    repo.close();
    const old = new DatabaseSync(f.path);
    old.exec(downgradeSql(21));
    old.close();
    repo = new SqliteRepository(f.path);
    assert.deepEqual(
      new WorkDocuments(repo)
        .notes(f.work.id, f.first.document_id)
        .map((n) => [n.text, n.sent])
        .sort(),
      [
        ["범위를 더 줄여 주세요.", null],
        ["용어를 맞춰 주세요.", null],
      ],
    );
    assert.ok(
      readdirSync(f.dir).some((n) => n.includes(`before-v${schemaVersion}`)),
    );
  } finally {
    repo.close();
    rmSync(f.dir, { recursive: true, force: true });
  }
});

test("the AI reads the notes on a document, adds one to a source line or the whole document, writes how it handled a note without closing it, and sees which notes the person resolved, through the Work CLI", async () => {
  const f = await fixture();
  try {
    f.docs.saveNote(
      f.work.id,
      f.first.document_id,
      1,
      "사람이 단 메모",
      "기존 약속",
    );
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) =>
      JSON.parse(
        spawnSync(process.execPath, [cli, f.path, f.work.id, ...args], {
          encoding: "utf8",
        }).stdout,
      );
    const line = run(
      "note",
      "add",
      f.first.document_id,
      "이 줄을 고쳐 주세요",
      "--line",
      "2",
    );
    assert.deepEqual(
      [line.version, line.line_start, line.quote, line.text],
      [1, 2, "기존 **약속**을 유지합니다.", "이 줄을 고쳐 주세요"],
    );
    const whole = run("note", "add", f.first.document_id, "전체 의견");
    assert.deepEqual([whole.line_start, whole.quote], [null, ""]);
    assert.deepEqual(
      run("notes", f.first.document_id).map(
        (note: { text: string }) => note.text,
      ),
      ["사람이 단 메모", "이 줄을 고쳐 주세요", "전체 의견"],
    );
    assert.equal(run("notes", f.first.document_id, "1").length, 3);
    assert.ok(
      run("note", "add", f.first.document_id, "x", "--line", "9").error,
    );
    const [asked] = f.docs.notes(f.work.id, f.first.document_id);
    assert.deepEqual([asked.reply, asked.replied], [null, null]);
    assert.match(
      f.docs.notesPrompt(f.work.id, f.first.document_id, [asked.id], "jipsa")
        .prompt,
      new RegExp(`메모ID ${asked.id}[\\s\\S]*jipsa note reply 메모ID`),
    );
    const replied = run("note", "reply", asked.id, "약속 문장을 고쳤습니다");
    assert.deepEqual(
      [replied.note, replied.reply, typeof replied.replied],
      [asked.id, "약속 문장을 고쳤습니다", "number"],
    );
    assert.deepEqual(
      run("notes", f.first.document_id).map(
        (note: { reply: string | null }) => note.reply,
      ),
      ["약속 문장을 고쳤습니다", null, null],
    );
    assert.equal(
      f.docs.notes(f.work.id, f.first.document_id)[0].resolved,
      null,
    );
    assert.equal(
      run("note", "reply", "없는-메모", "x").error.code,
      "NOTE_NOT_FOUND",
    );
    assert.ok(run("note", "reply", asked.id, " ").error);
    f.docs.resolveNotes(f.work.id, f.first.document_id, [asked.id], true);
    const listed = run("notes", f.first.document_id);
    assert.equal(typeof listed[0].resolved, "number");
    assert.deepEqual(
      listed.map((note: { resolved: number | null }) => note.resolved === null),
      [false, true, true],
    );
  } finally {
    f.repo.close();
    removeTemp(f.dir);
  }
});
