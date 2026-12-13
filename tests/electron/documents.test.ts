import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
  readdirSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { SqliteRepository, schemaVersion } from "../../packages/persistence";
import {
  WorkDocuments,
  WorkingCopies,
  Workspace,
  workGuide,
} from "../../packages/application";
import { workCommandDirectory } from "../../apps/desktop/main/work-command";
import { downgradeSql } from "./database";

test("documents need no Request: latest-only reads, immutable history, optional bases, retries, Work isolation", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-documents-"));
  let repo = new SqliteRepository(join(dir, "db"));
  try {
    const app = new Workspace(repo);
    const { work } = await app.dispatch("create_work", {
      title: "문서",
      brief: "논의",
      references: [],
    });
    const { work: other } = await app.dispatch("create_work", {
      title: "다른 업무",
      brief: "별개",
      references: [],
    });
    const docs = new WorkDocuments(repo),
      file = join(dir, "spec.md");
    writeFileSync(file, "SPEC ONLY\n한글");
    const v1 = docs.register(work.id, "spec", file);
    assert.equal(v1.version, 1);
    assert.equal(docs.register(work.id, "spec", file).version, 1);
    writeFileSync(file, "SPEC SECOND");
    assert.equal(docs.register(work.id, "spec", file).version, 2);
    writeFileSync(file, "PLAN SECRET");
    docs.register(work.id, "plan", file);
    assert.equal(docs.read(work.id, "spec").content, "SPEC SECOND");
    assert.equal(docs.read(work.id, "spec", 1).content, "SPEC ONLY\n한글");
    assert.throws(
      () => docs.read(work.id, "spec", 9),
      /^Error: spec 문서에 v9 판이 없습니다\. 최신 판은 v2입니다$/,
    );
    assert.ok(
      !JSON.stringify(docs.read(work.id, "spec")).includes("PLAN SECRET"),
    );
    assert.ok(!JSON.stringify(docs.list(work.id)).includes("SPEC SECOND"));
    assert.throws(() => docs.read(other.id, "spec"));
    assert.throws(() => docs.register("missing", "spec", file));
    assert.throws(() => docs.register(work.id, "unknown", file));
    assert.throws(() =>
      docs.register(work.id, "report", file, [{ kind: "spec", version: 88 }]),
    );
    assert.equal(docs.list(work.id).length, 3);
    const report = docs.register(work.id, "report", file, [
      { kind: "spec", version: 1 },
    ]);
    assert.deepEqual(report.bases, [
      { kind: "spec", version: 1, document_id: v1.document_id },
    ]);
    rmSync(file);
    repo.close();
    repo = new SqliteRepository(join(dir, "db"), false);
    assert.equal(
      new WorkDocuments(repo).read(work.id, "spec", 1).sha256,
      v1.sha256,
    );
    assert.ok(!workGuide().includes("SPEC ONLY"));
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test(
  "actual Work launcher can save/read without a Request, needs a purpose for new documents, returns only selected kind and survives working copy deletion",
  { skip: process.platform === "win32" },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "jipsa cli ' space-")),
      database = join(dir, "db");
    const repo = new SqliteRepository(database);
    try {
      const { work } = await new Workspace(repo).dispatch("create_work", {
        title: "CLI",
        brief: "test",
        references: [],
      });
      const launcher = join(
        workCommandDirectory(
          "test",
          work.id,
          database,
          resolve("dist/apps/cli/index.js"),
          process.execPath,
        ),
        "jipsa",
      );
      const cli = (...args: string[]) =>
        spawnSync(launcher, args, { encoding: "utf8" });
      const file = join(dir, "spec file.md");
      writeFileSync(file, "# Spec\n실제 본문");
      const unnamed = cli("save", "spec", file);
      assert.equal(unnamed.status, 2);
      assert.match(unnamed.stdout, /--purpose/);
      assert.ok(existsSync(file));
      const saved = JSON.parse(
        cli("save", "spec", file, "--purpose", "무엇을 만들지").stdout,
      );
      assert.equal(
        JSON.parse(cli("save", "spec", saved.working_copy).stdout).version,
        1,
      );
      writeFileSync(file, "OTHER CONTENT");
      assert.equal(
        cli("save", "plan", file, "--purpose", "왜 하는지").status,
        0,
      );
      rmSync(join(dir, "work"), { recursive: true });
      const read = cli("read", "spec");
      assert.equal(read.status, 0, read.stdout + read.stderr);
      assert.equal(JSON.parse(read.stdout).content, "# Spec\n실제 본문");
      assert.ok(!read.stdout.includes("OTHER CONTENT"));
      assert.ok(!cli("list").stdout.includes("실제 본문"));
      const spec = JSON.parse(cli("list").stdout).find(
        (d: { kind: string }) => d.kind === "spec",
      );
      assert.equal(spec.purpose, "무엇을 만들지");
      assert.equal(
        JSON.parse(cli("purpose", spec.document_id, "바뀐 목적").stdout)
          .purpose,
        "바뀐 목적",
      );
      assert.equal(cli("purpose", spec.document_id, "두\n줄").status, 2);
      const { work: other } = await new Workspace(repo).dispatch(
        "create_work",
        {
          title: "Other",
          brief: "test",
          references: [],
        },
      );
      const borrowed = JSON.parse(
        spawnSync(
          join(
            workCommandDirectory(
              "other",
              other.id,
              database,
              resolve("dist/apps/cli/index.js"),
              process.execPath,
            ),
            "jipsa",
          ),
          ["read", spec.document_id],
          { encoding: "utf8" },
        ).stdout,
      );
      assert.deepEqual(
        [borrowed.content, borrowed.work, "working_copy" in borrowed],
        ["# Spec\n실제 본문", "CLI", false],
      );
      assert.match(borrowed.read_only, /Only read it/);
      const workless = JSON.parse(
        spawnSync(
          process.execPath,
          [
            resolve("dist/apps/cli/index.js"),
            database,
            "",
            "read",
            spec.document_id,
          ],
          { encoding: "utf8", env: { ...process.env, JIPSA_SESSION: "" } },
        ).stdout,
      );
      assert.equal(
        workless.content,
        borrowed.content,
        "a conversation without a Work reads another Work's document too",
      );
      const plan = JSON.parse(cli("list").stdout).find(
        (d: { kind: string }) => d.kind === "plan",
      ).document_id;
      const related = JSON.parse(
        cli(
          "related",
          spec.document_id,
          "--doc",
          plan,
          "--link",
          "https://example.test/x",
          "결정 회의",
        ).stdout,
      );
      assert.deepEqual(related.refs, [
        { kind: "doc", value: plan, title: "" },
        { kind: "link", value: "https://example.test/x", title: "결정 회의" },
      ]);
      assert.equal(
        JSON.parse(cli("read", spec.document_id).stdout).refs.length,
        2,
      );
      assert.equal(
        JSON.parse(
          cli(
            "related",
            spec.document_id,
            "--doc",
            plan,
            "--link",
            "https://example.test/x",
            "같은 링크",
          ).stdout,
        ).refs.length,
        2,
      );
      for (const url of [
        "https://?",
        "http://example.test:99999",
        "file:///tmp/x",
      ]) {
        assert.equal(
          cli("related", spec.document_id, "--link", url, "열 수 없는 링크")
            .status,
          2,
          url,
        );
      }
      assert.equal(cli("related", spec.document_id, "--doc", "nope").status, 2);
      for (const gone of ["3", "첫째"])
        assert.match(
          JSON.parse(cli("related", spec.document_id, "--remove", gone).stdout)
            .error.message,
          new RegExp(`^Related item ${gone} does not exist`),
        );
      assert.equal(
        JSON.parse(cli("read", spec.document_id).stdout).refs.length,
        2,
      );
      assert.deepEqual(
        JSON.parse(
          cli("related", spec.document_id, "--remove", "1").stdout,
        ).refs.map((r: { kind: string }) => r.kind),
        ["link"],
      );
      const goal = join(dir, "goal.md");
      writeFileSync(goal, "# 목표");
      assert.equal(cli("save", "goal", goal).status, 0);
      assert.equal(cli("read", "report").status, 2);
      assert.equal(cli("read", "spec", "NaN").status, 2);
      assert.equal(cli("save", "spec", "missing").status, 2);
      assert.equal(cli("guide").status, 0);
    } finally {
      repo.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test(
  "working copies live in one Jipsa place: save moves every saved file there, read refreshes only clean copies and files inside a repository are refused; an edit written while a read checks the copy is kept, and a save or read that cannot write the copy changes nothing and says why",
  { skip: process.platform === "win32" },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "jipsa copies ' space-")),
      database = join(dir, "db");
    const repo = new SqliteRepository(database);
    try {
      const { work } = await new Workspace(repo).dispatch("create_work", {
        title: "작업본",
        brief: "test",
        references: [],
      });
      const launcher = join(
        workCommandDirectory(
          "test",
          work.id,
          database,
          resolve("dist/apps/cli/index.js"),
          process.execPath,
        ),
        "jipsa",
      );
      const reports = join(dir, "reports");
      const cli = (...args: string[]) =>
        JSON.parse(
          spawnSync(launcher, args, {
            encoding: "utf8",
            env: process.env,
          }).stdout,
        );
      const stray = join(dir, "spec.md");
      writeFileSync(stray, "v1");
      const first = cli("save", "spec", stray, "--purpose", "작업본 확인"),
        copy = join(dir, "work", work.id, first.document_id, "spec.md");
      assert.deepEqual(
        [first.working_copy, first.link],
        [copy, "jipsa://doc/" + first.document_id],
      );
      assert.ok(!existsSync(stray) && readFileSync(copy, "utf8") === "v1");
      writeFileSync(copy, "v2");
      assert.equal(cli("save", "spec", copy).working_copy, copy);
      writeFileSync(copy, "v1");
      assert.equal(cli("read", "spec").working_copy, copy);
      assert.equal(readFileSync(copy, "utf8"), "v2");
      writeFileSync(copy, "editing");
      assert.match(cli("read", "spec").note, /unsaved edits/);
      writeFileSync(stray, "v3");
      const blocked = cli("save", "spec", stray);
      assert.equal(blocked.version, 3);
      assert.match(blocked.note, /was not moved/);
      assert.ok(existsSync(stray) && readFileSync(copy, "utf8") === "editing");
      assert.equal(cli("read", "spec", "1").working_copy, undefined);
      const project = join(dir, "project"),
        tracked = join(project, "spec.md"),
        report = join(reports, "result.md");
      mkdirSync(project);
      mkdirSync(reports);
      spawnSync("git", ["init", "-q"], { cwd: project });
      writeFileSync(tracked, "repo");
      assert.equal(
        cli("save", "spec", tracked, "--purpose", "저장소 Spec").error.code,
        "REPOSITORY_FILE",
      );
      assert.equal(readFileSync(tracked, "utf8"), "repo");
      assert.equal(
        cli("save", "report", report, "--purpose", "결과").error.code,
        "FILE_NOT_FOUND",
      );
      writeFileSync(report, "report");
      const saved = cli("save", "report", report, "--purpose", "결과"),
        reportCopy = join(dir, "work", work.id, saved.document_id, "result.md");
      assert.equal(saved.working_copy, reportCopy);
      assert.match(
        cli("save", "report", reportCopy, "--document", "report").error.message,
        /exact document ID/,
      );
      assert.ok(existsSync(tracked) && !existsSync(report));
      const locked = join(dir, "locked"),
        kept = join(locked, "kept.md");
      mkdirSync(locked);
      writeFileSync(kept, "kept");
      chmodSync(locked, 0o500);
      const copied = cli("save", "report", kept, "--purpose", "못 지우는 자리");
      chmodSync(locked, 0o700);
      assert.match(copied.note, /Copied the saved file/);
      assert.deepEqual(
        [readFileSync(copied.working_copy, "utf8"), existsSync(kept)],
        ["kept", true],
      );
      const written = statSync(reportCopy).mtimeMs;
      assert.equal(cli("read", saved.document_id).working_copy, reportCopy);
      assert.equal(statSync(reportCopy).mtimeMs, written);
      writeFileSync(reportCopy, "report v2");
      cli("save", "report", reportCopy, "--document", saved.document_id);
      writeFileSync(reportCopy, "report");
      const raced = new WorkingCopies(
        {
          listDocuments: (id: string) => {
            const listed = repo.listDocuments(id);
            writeFileSync(reportCopy, "다른 대화가 고친 내용");
            return listed;
          },
        } as never,
        join(dir, "work"),
      ).checkout(repo.readDocument(work.id, saved.document_id)!);
      assert.match(raced.note!, /unsaved edits/);
      assert.equal(readFileSync(reportCopy, "utf8"), "다른 대화가 고친 내용");
      assert.deepEqual(readdirSync(join(reportCopy, "..")), ["result.md"]);
      const edited = join(dir, "edited-after-save.md");
      writeFileSync(edited, "저장 뒤에 더 고친 글");
      writeFileSync(reportCopy, "report v2");
      const notDeleted = new WorkingCopies(repo, join(dir, "work")).settle(
        repo.readDocument(work.id, saved.document_id)!,
        edited,
      );
      assert.match(notDeleted.note!, /so it was not deleted/);
      assert.deepEqual(
        [readFileSync(edited, "utf8"), readFileSync(reportCopy, "utf8")],
        ["저장 뒤에 더 고친 글", "report v2"],
      );
      const as = (...args: string[]) =>
          JSON.parse(
            spawnSync(launcher, args, {
              encoding: "utf8",
              env: { ...process.env, JIPSA_SESSION: "reader" },
            }).stdout,
          ),
        denied = join(dir, "denied.md"),
        count = repo.listDocuments(work.id).length;
      writeFileSync(denied, "denied");
      rmSync(join(reportCopy, ".."), { recursive: true });
      chmodSync(join(dir, "work", work.id), 0o500);
      const refused = [
        cli("save", "report", denied, "--purpose", "쓸 수 없는 자리"),
        as("read", saved.document_id),
      ];
      chmodSync(join(dir, "work", work.id), 0o700);
      for (const { error } of refused) {
        assert.equal(error.code, "WORKING_COPY_FAILED");
        assert.match(error.message, /nothing was changed \(EACCES\)/);
      }
      assert.ok(existsSync(denied));
      assert.equal(repo.listDocuments(work.id).length, count);
      assert.equal(cli("read", saved.document_id).content, "report v2");
      writeFileSync(reportCopy, "읽지 못한 대화의 수정");
      assert.equal(
        as("save", "report", reportCopy, "--document", saved.document_id).error
          .code,
        "CONFLICT",
      );
    } finally {
      repo.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test(
  "a conversation saves over a document only from the latest version it read or saved",
  { skip: process.platform === "win32" },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "jipsa-stale-")),
      database = join(dir, "db");
    const repo = new SqliteRepository(database);
    try {
      const { work } = await new Workspace(repo).dispatch("create_work", {
        title: "동시 저장",
        brief: "test",
        references: [],
      });
      const launcher = join(
        workCommandDirectory(
          "test",
          work.id,
          database,
          resolve("dist/apps/cli/index.js"),
          process.execPath,
        ),
        "jipsa",
      );
      const as =
        (session: string) =>
        (...args: string[]) =>
          JSON.parse(
            spawnSync(launcher, args, {
              encoding: "utf8",
              env: { ...process.env, JIPSA_SESSION: session },
            }).stdout,
          );
      const a = as("a"),
        b = as("b"),
        c = as("c"),
        nobody = as("");
      const file = join(dir, "plan.md");
      writeFileSync(file, "v1");
      const first = a("save", "plan", file, "--purpose", "계획"),
        copy = first.working_copy;
      assert.equal(b("read", first.document_id).version, 1);
      writeFileSync(copy, "a v2");
      assert.equal(a("save", "plan", copy).version, 2);
      writeFileSync(copy, "b v2");
      const stale = b("save", "plan", copy).error;
      assert.equal(stale.code, "CONFLICT");
      assert.match(
        stale.message,
        new RegExp("jipsa read " + first.document_id),
      );
      assert.equal(c("save", "plan", copy).error.code, "CONFLICT");
      writeFileSync(copy, "a v2");
      assert.equal(c("save", "plan", copy).version, 2);
      writeFileSync(copy, "b v2");
      b("read", first.document_id);
      assert.equal(b("save", "plan", copy).version, 3);
      writeFileSync(copy, "no session");
      assert.equal(nobody("save", "plan", copy).version, 4);
    } finally {
      repo.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test("v6 migration preserves existing records, backs up, and CLI does not migrate", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-document-migrate-")),
    path = join(dir, "db");
  try {
    const seed = new SqliteRepository(path);
    seed.insert("works", {
      id: "w",
      title: "keep",
      brief: "keep",
      references_json: "[]",
      created: 1,
    });
    seed.close();
    let db = new DatabaseSync(path);
    db.exec(
      downgradeSql(
        6,
        "DROP TABLE document_progress; DROP TABLE user_macros; DROP TABLE document_notes; DROP TABLE work_documents; ALTER TABLE sessions DROP COLUMN hidden; ALTER TABLE sessions DROP COLUMN mark; ALTER TABLE sessions DROP COLUMN last_used_at; ALTER TABLE works DROP COLUMN status; ALTER TABLE works DROP COLUMN version; ALTER TABLE improvements DROP COLUMN status; ALTER TABLE improvements DROP COLUMN archived;",
      ),
    );
    db.close();
    assert.throws(() => new SqliteRepository(path, false), /버전/);
    db = new DatabaseSync(path);
    try {
      assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, 6);
    } finally {
      db.close();
    }
    for (let i = 0; i < 2; i++) {
      const repo = new SqliteRepository(path);
      try {
        assert.equal(repo.rows("works")[0].title, "keep");
      } finally {
        repo.close();
      }
    }
    assert.equal(
      readdirSync(dir).filter((f) => f.includes(`before-v${schemaVersion}`))
        .length,
      1,
    );
    db = new DatabaseSync(path);
    try {
      assert.equal(
        db.prepare("PRAGMA integrity_check").get()?.integrity_check,
        "ok",
      );
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("document snapshots preserve UTF-8 BOM and CRLF, reject invalid bytes without saving", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-doc-bytes-"));
  const repo = new SqliteRepository(join(dir, "db"));
  try {
    repo.insert("works", {
      id: "w",
      title: "w",
      brief: "b",
      references_json: "[]",
      created: 1,
    });
    const docs = new WorkDocuments(repo),
      path = join(dir, "bom.md");
    writeFileSync(path, "\uFEFF# 한글\r\n");
    assert.equal(docs.register("w", "spec", path).content, "\uFEFF# 한글\r\n");
    writeFileSync(path, Buffer.from([0xff]));
    assert.throws(() => docs.register("w", "spec", path), /UTF-8/);
    assert.throws(() => docs.register("w", "spec", join(dir, "없음.md")), {
      code: "FILE_NOT_FOUND",
    });
    assert.equal(docs.list("w").length, 1);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("independent documents, explicit rename, unambiguous reads and exact basis references", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-doc-identities-"));
  const repo = new SqliteRepository(join(dir, "db"));
  try {
    repo.insert("works", {
      id: "w",
      title: "w",
      brief: "b",
      references_json: "[]",
      created: 1,
    });
    repo.insert("works", {
      id: "other",
      title: "o",
      brief: "b",
      references_json: "[]",
      created: 1,
    });
    const docs = new WorkDocuments(repo),
      a = join(dir, "login.md"),
      b = join(dir, "payment.md");
    writeFileSync(a, "LOGIN 1");
    writeFileSync(b, "PAYMENT 1");
    const one = docs.register("w", "spec", a),
      two = docs.register("w", "spec", b);
    assert.notEqual(one.document_id, two.document_id);
    assert.equal(two.version, 1);
    assert.throws(() => docs.read("w", "spec"), /여러 개/);
    writeFileSync(a, "LOGIN 2");
    const changed = docs.register("w", "spec", a);
    assert.equal(changed.document_id, one.document_id);
    assert.equal(changed.version, 2);
    assert.equal(docs.read("w", one.document_id, 1).content, "LOGIN 1");
    assert.equal(docs.read("w", two.document_id).content, "PAYMENT 1");
    const renamed = join(dir, "authentication.md");
    writeFileSync(renamed, "LOGIN 3");
    assert.equal(
      docs.register("w", "spec", renamed, [], one.document_id).version,
      3,
    );
    assert.equal(docs.register("w", "spec", renamed).version, 3);
    assert.throws(() => docs.register("other", "spec", a, [], one.document_id));
    assert.throws(
      () => docs.register("w", "report", a, [], one.document_id),
      /문서 종류를 바꿀 수 없습니다/,
    );
    const report = docs.register("w", "report", a, [
      { kind: two.document_id, version: 1 },
    ]);
    assert.equal(report.bases[0].document_id, two.document_id);
    const app = new Workspace(repo);
    await assert.rejects(
      app.dispatch("workflow_get", { work_id: "w" }),
      /알 수 없는 명령/,
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("v7 migration preserves document bytes and old references while dropping Workflow", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-v7-docs-")),
    path = join(dir, "db");
  try {
    const seed = new SqliteRepository(path);
    seed.insert("works", {
      id: "w",
      title: "w",
      brief: "b",
      references_json: "[]",
      created: 1,
    });
    seed.close();
    const db = new DatabaseSync(path);
    db.exec(
      downgradeSql(
        7,
        `DROP TABLE document_progress; DROP TABLE user_macros; DROP TABLE document_notes; DROP TABLE work_documents;
      ALTER TABLE sessions DROP COLUMN hidden;
      CREATE TABLE work_documents(work_id TEXT,kind TEXT,version INTEGER,name TEXT,content TEXT,sha256 TEXT,bases TEXT,created REAL,PRIMARY KEY(work_id,kind,version));
      CREATE TABLE workflow_runs(work_id TEXT PRIMARY KEY,state_json TEXT);
      INSERT INTO workflow_runs VALUES('w','{}');ALTER TABLE sessions DROP COLUMN mark; ALTER TABLE sessions DROP COLUMN last_used_at; ALTER TABLE works DROP COLUMN status; ALTER TABLE works DROP COLUMN version; ALTER TABLE improvements DROP COLUMN status; ALTER TABLE improvements DROP COLUMN archived;`,
      ),
    );
    const insert = db.prepare(
      "INSERT INTO work_documents VALUES(?,?,?,?,?,?,?,?)",
    );
    insert.run("w", "spec", 1, "a.md", "A1", "hash-a1", "[]", 1);
    insert.run("w", "spec", 2, "b.md", "B1", "hash-b1", "[]", 2);
    insert.run("w", "spec", 3, "a.md", "A2", "hash-a2", "[]", 3);
    insert.run(
      "w",
      "report",
      1,
      "r.md",
      "R",
      "hash-r",
      JSON.stringify([{ kind: "spec", version: 2 }]),
      4,
    );
    db.close();
    assert.throws(() => new SqliteRepository(path, false), /버전/);
    let firstIds: string[] = [];
    for (let i = 0; i < 2; i++) {
      const repo = new SqliteRepository(path),
        docs = new WorkDocuments(repo);
      try {
        const list = docs.list("w");
        assert.equal(list.length, 4);
        const b = list.find((d) => d.name === "b.md")!;
        const a = list.find((d) => d.name === "a.md")!;
        assert.equal(docs.read("w", b.document_id, 2).content, "B1");
        assert.equal(docs.read("w", a.document_id, 1).content, "A1");
        assert.equal(docs.read("w", a.document_id).content, "A2");
        assert.equal(
          docs.read("w", "report").bases[0].document_id,
          b.document_id,
        );
        const ids = list.map((d) => d.document_id);
        if (i) assert.deepEqual(ids, firstIds);
        else firstIds = ids;
      } finally {
        repo.close();
      }
    }
    const current = new DatabaseSync(path, { readOnly: true });
    try {
      assert.equal(
        current
          .prepare("SELECT name FROM sqlite_master WHERE name='workflow_runs'")
          .get(),
        undefined,
      );
      assert.equal(
        current.prepare("PRAGMA integrity_check").get()?.integrity_check,
        "ok",
      );
    } finally {
      current.close();
    }
    const backups = readdirSync(dir).filter((n) =>
      n.includes(`before-v${schemaVersion}`),
    );
    assert.equal(backups.length, 1);
    const original = new DatabaseSync(join(dir, backups.sort().at(-1)!), {
      readOnly: true,
    });
    try {
      assert.equal(
        original.prepare("PRAGMA user_version").get()?.user_version,
        7,
      );
    } finally {
      original.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
