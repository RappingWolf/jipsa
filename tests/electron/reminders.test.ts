import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Workspace, WorkTasks } from "../../packages/application";
import { SqliteRepository } from "../../packages/persistence";
import { removeTemp } from "./temp";

const at = (day: number, hour: number) => new Date(2026, 11, day, hour);
const seconds = (date: Date) => date.getTime() / 1000;
async function fixture(run: (at: Data) => Promise<void> | void) {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-reminders-")),
    repo = new SqliteRepository(join(dir, "db"));
  try {
    const space = new Workspace(repo),
      memo = async (remind_on: string, written = at(1, 12)) => {
        const { note } = await space.dispatch("memo_save", {
          content: "차 점검\n둘째 줄",
          remind_on,
        });
        repo.update("memos", { id: note.id }, { updated_at: seconds(written) });
        return "memo:" + note.id;
      },
      check = (now: Date, before = 1) =>
        space
          .reminderCheck({ before }, now)
          .notices.map((n) => [n.target, n.text]);
    await run({ repo, space, memo, check });
  } finally {
    repo.close();
    removeTemp(dir);
  }
}
type Data = Record<string, any>;

test("a reminder comes once at nine the day before and once at nine on the day", () =>
  fixture(async ({ memo, check }) => {
    const target = await memo("2026-12-24");
    assert.deepEqual(check(at(23, 8)), []);
    assert.deepEqual(check(at(23, 9)), [[target, "D-1 · 차 점검"]]);
    assert.deepEqual(check(at(23, 15)), []);
    assert.deepEqual(check(at(24, 8)), []);
    assert.deepEqual(check(at(24, 9)), [[target, "D-Day · 차 점검"]]);
    assert.deepEqual(check(at(25, 9)), []);
  }));

test("one item's own choice wins over the default, and off silences it", () =>
  fixture(async ({ memo, check, space }) => {
    const early = await memo("2026-12-24"),
      quiet = await memo("2026-12-24");
    space.reminderSet({ target: early, before: 3 });
    space.reminderSet({ target: quiet, before: -1 });
    for (const target of [early, quiet])
      space.repo.update("reminders", { target }, { changed: 0 });
    assert.deepEqual(check(at(21, 9)), [[early, "D-3 · 차 점검"]]);
    assert.deepEqual(check(at(24, 9)), [[early, "D-Day · 차 점검"]]);
  }));

test("what was missed while Jipsa was closed comes at the next start, up to a week late", () =>
  fixture(async ({ memo, check }) => {
    const late = await memo("2026-12-20");
    await memo("2026-12-10");
    assert.deepEqual(check(at(22, 10)), [[late, "D+2 · 차 점검"]]);
    assert.deepEqual(check(at(22, 11)), []);
  }));

test("a date set after its notice time does not notify at once, and a moved date notifies again", () =>
  fixture(async ({ memo, check, repo }) => {
    const target = await memo("2026-12-24", at(23, 10));
    assert.deepEqual(check(at(23, 11)), []);
    assert.equal(check(at(24, 9)).length, 1);
    repo.update(
      "memos",
      { id: target.slice(5) },
      { remind_on: "2026-12-30", updated_at: seconds(at(24, 12)) },
    );
    assert.deepEqual(check(at(29, 9)), [[target, "D-1 · 차 점검"]]);
  }));

test("a card's due date notifies until the card is closed", () =>
  fixture(async ({ check, repo, space }) => {
    const { work } = await space.dispatch("create_work", {
        title: "결제",
        brief: "b",
        references: [],
      }),
      card = new WorkTasks(repo).add(work.id, {
        title: "환불 고치기",
        due: "2026-12-24",
      } as never),
      target = `task:${work.id}:${card.number}`;
    repo.update("work_tasks", { work_id: work.id }, { updated: 0 });
    assert.deepEqual(check(at(23, 9)), [
      [target, `D-1 · #${card.number} 환불 고치기`],
    ]);
    repo.update("work_tasks", { work_id: work.id }, { status: "done" });
    assert.deepEqual(check(at(24, 9)), []);
  }));
