import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { drawingJsonMaxLength, drawingsMax } from "../../packages/documents";
import { SqliteRepository } from "../../packages/persistence";
import {
  DocumentDrawings,
  WorkDocuments,
  Workspace,
} from "../../packages/application";

test("drawings are kept per document version, an empty set removes them, and sending lists each number with its line, image and comment", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-drawings-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const work = (
      await new Workspace(repo).dispatch("create_work", {
        title: "W",
        brief: "b",
        references: [],
      })
    ).work.id;
    const file = join(dir, "plan.md");
    writeFileSync(file, "# a\n\nb");
    const docs = new WorkDocuments(repo),
      first = docs.register(work, "plan", file);
    writeFileSync(file, "# a\n\nc");
    docs.register(work, "plan", file);
    const drawings = new DocumentDrawings(repo),
      shape = {
        n: 1,
        type: "rect",
        color: "#e5484d",
        width: 2,
        x1: 1,
        y1: 2,
        x2: 30,
        y2: 40,
        line: 3,
        note: { text: "줄여 주세요", style: "postit" },
      };
    assert.deepEqual(drawings.save(work, first.document_id, 1, [shape]), {
      shapes: 1,
    });
    assert.deepEqual(drawings.read(work, first.document_id, 1).shapes, [shape]);
    assert.deepEqual(drawings.read(work, first.document_id, 2).shapes, []);
    assert.throws(() => drawings.save(work, first.document_id, 1, "x"));
    assert.throws(
      () =>
        drawings.save(
          work,
          first.document_id,
          1,
          Array(drawingsMax + 1).fill(shape),
        ),
      new RegExp(String(drawingsMax)),
    );
    assert.throws(
      () =>
        drawings.save(work, first.document_id, 1, [
          { ...shape, note: { text: "x".repeat(drawingJsonMaxLength) } },
        ]),
      /그림이 너무 큽니다/,
    );
    assert.deepEqual(drawings.read(work, first.document_id, 1).shapes, [shape]);
    const sent = drawings.prompt(work, first.document_id, 1, [
      { n: 1, line: 3, text: "줄여 주세요", image: "/tmp/a.png" },
    ]);
    assert.match(sent.prompt, /^1\. L3 \/tmp\/a\.png\n적은 말: 줄여 주세요$/m);
    assert.match(sent.prompt, new RegExp(`jipsa read ${first.document_id} 1`));
    assert.throws(() =>
      drawings.prompt(work, first.document_id, 1, [{ n: 1 }]),
    );
    drawings.save(work, first.document_id, 1, []);
    assert.equal(repo.rows("document_drawings").length, 0);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
