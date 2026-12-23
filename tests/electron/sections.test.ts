import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { Workspace, WorkSections } from "../../packages/application";
import { runCommand, windows } from "../../packages/platform";
import { sectionResult } from "../../packages/contracts";
import { SqliteRepository } from "../../packages/persistence";
import { removeTemp } from "./temp";

type Data = Record<string, any>;
const print = (value: unknown) => ({
  out: JSON.stringify(value),
  failed: null,
});
async function fixture(run: (at: Data) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-sections-")),
    db = join(dir, "work.db"),
    repo = new SqliteRepository(db);
  try {
    const space = new Workspace(repo),
      make = async (title: string) =>
        (
          await space.dispatch("create_work", {
            title,
            brief: "b",
            references: [],
          })
        ).work.id;
    await run({ dir, db, repo, space, make });
  } finally {
    repo.close();
    removeTemp(dir);
  }
}
const written = (name: string) => ({
  name,
  about: "a",
  command: "c-" + name,
  cwd: tmpdir(),
});

test("only a section the person turned on runs, one at a time, at its interval, and only in a Work in progress", () =>
  fixture(async ({ repo, space, make }) => {
    let going = 0,
      most = 0;
    const ran: string[] = [],
      sections = new WorkSections(repo, async (section) => {
        most = Math.max(most, ++going);
        ran.push(section.name);
        await new Promise((done) => setTimeout(done, 5));
        going--;
        return print({ done: ran.length, total: 9 });
      }),
      work = await make("w"),
      paused = await make("p"),
      first = print({ rows: [] }),
      on = sections.save(work, written("on"), first),
      other = sections.save(work, written("other"), first),
      away = sections.save(paused, written("away"), first),
      later = Date.now() / 1000 + 11 * 60;
    sections.save(work, written("off"), first);
    for (const s of [on, other, away])
      sections.approve({ id: s.id, command: s.command });
    space.setWorkStatus(paused, "paused");
    await sections.next();
    assert.deepEqual(ran, []);
    await Promise.all([
      sections.next(later),
      sections.next(later),
      sections.refresh(other.id),
    ]);
    await sections.next(later);
    assert.deepEqual([...new Set(ran)].sort(), ["on", "other"]);
    assert.equal(most, 1);
    assert.equal(
      sections.list(work).find((s) => s.id === on.id)!.result.total,
      9,
    );
  }));

test("a changed command waits for the person again, and approving a command that is no longer there is refused", () =>
  fixture(async ({ repo, make }) => {
    const sections = new WorkSections(repo, () => print({ rows: [] })),
      work = await make("w"),
      saved = sections.save(work, written("a"), print({ rows: [] }));
    sections.approve({ id: saved.id, command: saved.command });
    assert.equal(
      sections.save(work, { ...saved, name: "b" }, null).approved,
      true,
    );
    const changed = sections.save(
      work,
      { ...saved, command: "new" },
      print({ rows: [] }),
    );
    assert.equal(changed.approved, false);
    assert.throws(() =>
      sections.approve({ id: saved.id, command: saved.command }),
    );
    await assert.rejects(sections.refresh(saved.id));
  }));

test("a failed run keeps the last result with the reason, and a deleted section comes back until the next start", () =>
  fixture(async ({ repo, make }) => {
    let answer: { out: string; failed: string | null } = print({
      rows: [{ text: "하나" }],
    });
    const sections = new WorkSections(repo, () => answer),
      work = await make("w"),
      { id, command } = sections.save(work, written("a"), answer);
    sections.approve({ id, command });
    answer = { out: "", failed: "명령이 실패했습니다: offline" };
    await sections.refresh(id);
    const [kept] = sections.list(work);
    assert.equal(kept.result.rows[0].text, "하나");
    assert.match(kept.failed, /offline/);
    sections.delete(id);
    assert.deepEqual(sections.list(work), []);
    sections.restore(id);
    assert.equal(sections.list(work).length, 1);
    sections.delete(id);
    sections.purge();
    assert.equal(repo.rows("work_sections").length, 0);
  }));

test("a result the screen cannot show is refused: not JSON, too many rows, extra columns, long text or a script link", () => {
  for (const out of [
    "hello",
    "null",
    "[]",
    JSON.stringify({ rows: Array(21).fill({ text: "a" }) }),
    JSON.stringify({ rows: [{ text: "a", owner: "Kim" }] }),
    JSON.stringify({ rows: [{ side: "a" }] }),
    JSON.stringify({ rows: [{ text: "a".repeat(81) }] }),
    JSON.stringify({ rows: [{ text: "a", state: "red" }] }),
    JSON.stringify({ rows: [{ text: "a", detail: "1\n2\n3\n4\n5\n6" }] }),
    JSON.stringify({ rows: [{ text: "a", link: "javascript:alert(1)" }] }),
    JSON.stringify({ done: 3, total: 2 }),
  ])
    assert.throws(() => sectionResult(out), out);
  assert.deepEqual(
    sectionResult('{"rows":[{"text":"a","side":null,"detail":""}]}'),
    { rows: [{ text: "a" }] },
  );
  assert.deepEqual(sectionResult('{"done":0,"total":0}'), {
    done: 0,
    total: 0,
  });
});

test("a command that does not finish is stopped with everything it started, and one that fails gives its reason", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-command-")),
    late = join(dir, "late");
  try {
    const [stopped, broken, fine] = await Promise.all([
      runCommand(
        windows
          ? `Start-Sleep 13; New-Item '${late}'`
          : `(sleep 12; touch '${late}') & sleep 13`,
        dir,
        process.env,
      ),
      runCommand(
        windows
          ? "[Console]::Error.WriteLine('no login'); exit 3"
          : "echo 'no login' >&2; exit 3",
        dir,
        process.env,
      ),
      runCommand(
        windows ? "Write-Output '한글'" : "echo 한글",
        dir,
        process.env,
      ),
    ]);
    assert.ok(stopped.failed);
    assert.match(broken.failed!, /no login/);
    assert.deepEqual([fine.out.trim(), fine.failed], ["한글", null]);
    await new Promise((done) => setTimeout(done, 3500));
    assert.equal(existsSync(late), false);
  } finally {
    removeTemp(dir);
  }
});

test("jipsa section add runs the command first: a bad result is refused with what it printed, a good one waits for the person", () =>
  fixture(async ({ dir, db, make, repo }) => {
    const work = await make("w"),
      cli = (...args: string[]) =>
        JSON.parse(
          spawnSync(
            process.execPath,
            [join(__dirname, "../../apps/cli/index.js"), db, work, ...args],
            { encoding: "utf8", cwd: dir },
          ).stdout,
        ),
      show = (text: string) =>
        windows ? `Write-Output '${text}'` : `echo '${text}'`,
      add = (name: string, command: string) =>
        cli("section", "add", name, "--about", "a", "--command", command);
    const bad = add("칸", show("not json"));
    assert.match(bad.error.message, /not json/);
    assert.equal(repo.rows("work_sections").length, 0);
    const good = add("칸", show('{"done":7,"total":12}'));
    assert.equal(good.section.approved, false);
    assert.deepEqual(good.section.result, { done: 7, total: 12 });
    assert.ok(good.next);
    assert.ok(add("칸", show('{"done":7,"total":12}')).error);
    const id = good.section.id;
    assert.equal(
      cli("section", "edit", id, "--every", "30").section.minutes,
      30,
    );
    assert.equal(cli("section", "list").sections.length, 1);
    cli("section", "delete", id);
    assert.equal(cli("section", "list").sections.length, 0);
  }));
