import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { SqliteRepository } from "../../packages/persistence";
import {
  Workspace,
  WorkDocuments,
  WorkTasks,
} from "../../packages/application";

test("tags on cards and documents are trimmed, unique and capped, shown on the board and the document list, go along with a sent card, and are changed by jipsa tag add and remove", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-tags-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const app = new Workspace(repo);
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work.id;
    const work = await create("여기"),
      there = await create("저기");
    const tasks = new WorkTasks(repo),
      docs = new WorkDocuments(repo);
    const story = tasks.add(work, {
      title: "스토리",
      criteria: "c",
      kind: "story",
    }).number;
    const card = tasks.add(work, { title: "일", criteria: "c", story }).number;
    const file = join(dir, "plan.md");
    writeFileSync(file, "# v1");
    const plan = docs.register(work, "plan", file).document_id;

    assert.deepEqual(tasks.tag(work, card, " #배포 ", true), ["배포"]);
    assert.deepEqual(tasks.tag(work, card, "배포", true), ["배포"]);
    tasks.edit(work, card, tasks.read(work, card).version, {
      tags: ["배포", "QA", "QA"],
    });
    assert.deepEqual(tasks.read(work, card).record.tags, ["배포", "QA"]);
    for (const bad of ["", "#", "x".repeat(31), "a\nb", 3])
      assert.throws(() => tasks.tag(work, card, bad, true));
    assert.throws(() =>
      tasks.edit(work, card, tasks.read(work, card).version, {
        tags: Array.from({ length: 13 }, (_, i) => "t" + i),
      }),
    );
    tasks.tag(work, story, "스토리 태그", true);
    const board = tasks.board(work);
    assert.deepEqual(board.stories[0].tags, ["스토리 태그"]);
    assert.deepEqual(board.tasks[0].tags, ["배포", "QA"]);
    assert.deepEqual(tasks.tag(work, card, "QA", false), ["배포"]);

    assert.deepEqual(docs.tag(work, plan, "기획", true), {
      document_id: plan,
      tags: ["기획"],
    });
    writeFileSync(file, "# v2");
    docs.register(work, "plan", file);
    assert.deepEqual(
      docs.list(work).map((d) => d.tags),
      [["기획"], ["기획"]],
    );
    assert.throws(
      () => docs.tag(work, "missing", "기획", true),
      (e: any) => e.code === "DOCUMENT_NOT_FOUND",
    );

    tasks.send(work, card, "저기");
    assert.deepEqual(
      tasks.list(there).find((t) => t.title === "일")?.record.tags,
      ["배포"],
    );

    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) =>
      JSON.parse(
        execFileSync(process.execPath, [cli, db, work, ...args], {
          encoding: "utf8",
        }),
      );
    assert.deepEqual(run("tag", "add", String(story), "CLI"), {
      number: story,
      tags: ["스토리 태그", "CLI"],
    });
    assert.deepEqual(run("tag", "remove", plan, "기획").tags, []);
    assert.ok(run("list").every((d: any) => !("tags" in d)));
    assert.match(
      execFileSync(process.execPath, [cli, db, work, "tag", "add", "--help"], {
        encoding: "utf8",
      }),
      /tag add N\|DOCUMENT_ID NAME/,
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
