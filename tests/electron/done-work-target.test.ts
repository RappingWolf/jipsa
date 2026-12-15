import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { SqliteRepository } from "../../packages/persistence";
import {
  Workspace,
  WorkTasks,
  continueInWork,
} from "../../packages/application";

test("a done Work is not where a conversation moves or continues or a card links, as the app does not offer it either", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-done-target-")),
    repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const space = new Workspace(repo),
      create = async (title: string) =>
        (
          await space.dispatch("create_work", {
            title,
            brief: "b",
            references: [],
          })
        ).work.id;
    const here = await create("여기"),
      done = await create("끝난 업무");
    const tasks = new WorkTasks(repo),
      mine = tasks.add(here, { title: "내 일", criteria: "c" }).number,
      theirs = tasks.add(done, { title: "그쪽 일", criteria: "c" }).number;
    tasks.move(done, theirs, "done", "확인함", "user");
    space.setWorkStatus(done, "done");
    const { session } = await space.dispatch("session", {
      agent: "claude",
      cwd: dir,
      work_id: here,
    });
    const refused = (e: any) => e.code === "WORK_DONE";
    assert.throws(
      () => space.moveSession(session.id, session.version, done),
      refused,
    );
    assert.throws(
      () => continueInWork(repo, session, "끝난 업무", "요약", [], []),
      refused,
    );
    assert.throws(() => tasks.link(here, mine, "끝난 업무", theirs), refused);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
