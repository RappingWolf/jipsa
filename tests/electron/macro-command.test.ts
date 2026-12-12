import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SqliteRepository } from "../../packages/persistence";
import { Workspace, macroCatalog } from "../../packages/application";

test("the AI adds, edits and deletes the person's own macros with jipsa macro, and the macro list shows them", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-macro-cli-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "Work",
      brief: "b",
      references: [],
    });
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) => {
      const r = spawnSync(process.execPath, [cli, db, work.id, ...args], {
        encoding: "utf8",
      });
      return { exit: r.status, out: JSON.parse(r.stdout) };
    };
    const shown = () =>
      macroCatalog("ko", repo).filter((macro: any) =>
        macro.id.startsWith("custom:"),
      );

    const added = run(
      "macro",
      "add",
      "Think big",
      "--instruction",
      "Do not cap the work at human estimates.",
      "--description",
      "No human limits",
    );
    assert.equal(added.exit, 0);
    const id = added.out.macro.id;
    assert.deepEqual(
      shown().map((macro: any) => [macro.id, macro.title]),
      [[id, "Think big"]],
    );
    assert.equal(repo.readMacro(id)?.include_context, false);

    assert.equal(
      run("macro", "edit", id, "--name", "Think bigger", "--context", "yes")
        .exit,
      0,
    );
    const edited = repo.readMacro(id)!;
    assert.equal(edited.title, "Think bigger");
    assert.equal(edited.instruction, "Do not cap the work at human estimates.");
    assert.equal(edited.include_context, true);

    assert.deepEqual(
      run("macro", "list").out.macros.map((macro: any) => macro.id),
      [id],
    );
    assert.equal(
      run("macro", "add", "x".repeat(61), "--instruction", "i").exit,
      2,
    );
    assert.equal(run("macro", "add", "No instruction").exit, 2);

    assert.equal(run("macro", "delete", id).exit, 0);
    assert.deepEqual(shown(), []);
    assert.equal(run("macro", "edit", id, "--name", "gone").exit, 2);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
