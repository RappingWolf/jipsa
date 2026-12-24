import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Workspace, WorkTasks } from "../../packages/application";
import { ActivityRecords, TranscriptActivity } from "../../packages/activity";
import { SqliteRepository } from "../../packages/persistence";

const named = (db: DatabaseSync) =>
  (
    db
      .prepare(
        "SELECT m.name AS tbl, c.name AS col FROM sqlite_master m JOIN pragma_table_info(m.name) c WHERE m.type = 'table'",
      )
      .all() as { tbl: string; col: string }[]
  ).filter(({ col }) => /work_id$|session/.test(col));
import { MergedDeploys } from "./merged-pr";

test("every column that names a Work or a conversation is one that deleting forgets", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-removal-"));
  try {
    new SqliteRepository(join(dir, "work.db")).close();
    const db = new DatabaseSync(join(dir, "work.db"), { readOnly: true });
    try {
      assert.deepEqual([...new Set(named(db).map(({ col }) => col))].sort(), [
        "from_work_id",
        "other_work_id",
        "provider_session_id",
        "session",
        "session_id",
        "to_work_id",
        "work_id",
      ]);
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("deleting a conversation or a Work is refused while it runs, shows what goes with it first, removes every row and file of it and leaves the other Work whole", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-removal-")),
    repo = new SqliteRepository(join(dir, "work.db")),
    running = new Set<string>(),
    app = new Workspace(
      repo,
      {
        status: (id: string) => (running.has(id) ? "running" : "stopped"),
      } as never,
      new TranscriptActivity(
        { claude: join(dir, "claude"), codex: join(dir, "codex") },
        new ActivityRecords(
          join(dir, "activity"),
          join(dir, "activity-settings.json"),
        ),
      ),
    ),
    tasks = new WorkTasks(repo);
  try {
    const make = async (title: string) =>
        (
          await app.dispatch("create_work", {
            title,
            brief: "b",
            references: [],
          })
        ).work.id,
      open = async (work_id?: string) =>
        (await app.dispatch("session", { agent: "claude", cwd: dir, work_id }))
          .session.id,
      gone = await make("지울 업무"),
      kept = await make("남을 업무"),
      first = await open(gone),
      second = await open(gone),
      other = await open(kept),
      alone = await open();
    const card = tasks.add(gone, { title: "카드", criteria: "c" }).number,
      there = tasks.add(kept, { title: "남는 카드", criteria: "c" }).number;
    tasks.link(kept, there, gone, card);
    const deploys = new MergedDeploys(repo);
    deploys.add(gone, card, {
      name: "배포",
      services: [{ service: "api", merge_commit: "a1b2c3d" }],
      why: "먼저",
    });
    deploys.add(kept, there, {
      name: "배포",
      services: [{ service: "web", merge_commit: "a1b2c3d" }],
    });
    deploys.markServices(deploys.named("배포"), ["api"], "deployed");
    tasks.note(gone, card, {
      images: [
        { file: "11111111-1111-4111-8111-111111111111.png", title: "화면" },
      ],
    });
    app.saveMemo({ content: "업무 메모", work_id: gone }, "user");
    app.saveMemo({ content: "대화 메모", session_id: first }, "user");
    app.saveMemo({ content: "혼자 대화 메모", session_id: alone }, "user");
    app.saveMemo({ content: "남는 메모", work_id: kept }, "user");
    const doc = repo.saveDocument({
      document_id: "",
      work_id: gone,
      kind: "report",
      name: "a.md",
      content: "x",
      sha256: "0".repeat(64),
      bases: [],
      created: 1,
      path: null,
    });
    repo.saveDocumentStatus(
      {
        work_id: gone,
        document_id: doc.document_id,
        version: doc.version,
        status: "review",
        evidence: "e",
        actor: "cli",
        revision: 1,
        updated: 1,
      },
      0,
    );
    repo.saveDocumentNote({
      id: "note",
      work_id: gone,
      document_id: doc.document_id,
      version: doc.version,
      quote: "x",
      line_start: null,
      line_end: null,
      text: "t",
      created: 1,
      updated: 1,
      sent: null,
      resolved: null,
      reply: null,
      replied: null,
    });
    for (const id of [first, other, alone]) app.notify(id, "끝");
    repo.update("sessions", { id: first }, { provider_session_id: "p-first" });
    repo.update("sessions", { id: other }, { provider_session_id: "p-other" });
    const files = {
      gone: [
        join(dir, "work", gone, "doc", "a.md"),
        join(dir, "attachments", first, "a.png"),
        join(dir, "activity", "p-first.json"),
        join(dir, "activity", "p-first%2Fagent.steps.jsonl"),
        join(dir, "task-images", "11111111-1111-4111-8111-111111111111.png"),
      ],
      kept: [
        join(dir, "work", kept, "doc", "a.md"),
        join(dir, "attachments", other, "a.png"),
        join(dir, "activity", "p-other.json"),
      ],
      alone: [join(dir, "attachments", alone, "a.png")],
    };
    for (const file of Object.values(files).flat()) {
      mkdirSync(join(file, ".."), { recursive: true });
      writeFileSync(file, "x");
    }
    const remove = (sure?: boolean) => app.deleteWork(gone, sure, dir, repo);

    running.add(alone);
    assert.throws(() => app.deleteSession(alone, dir), /종료한 뒤/);
    running.clear();
    assert.deepEqual(app.deleteSession(alone, dir), {
      id: alone,
      deleted: true,
    });
    assert.ok(!existsSync(files.alone[0]));
    assert.deepEqual(
      [
        repo.rows("sessions", { id: alone }).length,
        repo.rows("memos", { session_id: alone }).length,
        repo.rows("notices", { session_id: alone }).length,
        repo.rows("notices").length,
      ],
      [0, 0, 0, 2],
    );

    assert.deepEqual(remove().counts, {
      sessions: 2,
      tasks: 1,
      documents: 1,
      memos: 2,
    });
    assert.equal(repo.rows("works").length, 2, "asking deletes nothing");
    running.add(second);
    assert.throws(() => remove(true), /모두 종료한 뒤/);
    assert.equal(repo.rows("work_tasks", { work_id: gone }).length, 1);
    running.clear();
    assert.equal(remove(true).deleted, true);
    for (const file of files.gone) assert.ok(!existsSync(file), file);
    for (const file of files.kept) assert.ok(existsSync(file), file);
    assert.deepEqual(repo.rows("deploy_services"), []);
    assert.equal(
      deploys.add(kept, tasks.add(kept, { title: "새 카드" }).number, {
        name: "배포",
        services: [{ service: "api", merge_commit: "b2c3d4e" }],
      }).state,
      "pending",
      "a deploy shared with the deleted Work keeps none of its service states",
    );
    const db = new DatabaseSync(join(dir, "work.db"), { readOnly: true });
    try {
      for (const { tbl, col } of named(db))
        for (const id of [gone, first, second, alone, "p-first"])
          assert.equal(
            db
              .prepare(`SELECT COUNT(*) AS n FROM ${tbl} WHERE ${col}=?`)
              .get(id)!.n,
            0,
            `${tbl}.${col} still names it`,
          );
      assert.deepEqual(
        [
          "works",
          "sessions",
          "work_tasks",
          "memos",
          "notices",
          "task_links",
        ].map(
          (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n,
        ),
        [1, 1, 2, 1, 1, 0],
      );
    } finally {
      db.close();
    }
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
