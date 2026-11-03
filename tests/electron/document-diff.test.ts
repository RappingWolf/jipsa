import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compareDocumentText, WorkDocuments } from "../../packages/application";
import { SqliteRepository } from "../../packages/persistence";

test("line comparisons identify additions and removals around unchanged and repeated lines", () => {
  const diff = compareDocumentText(
    "heading\nrepeat\nold\nrepeat\nend\n",
    "heading\nrepeat\nnew\nrepeat\nextra\nend\n",
  );
  assert.equal(diff.added, 2);
  assert.equal(diff.removed, 1);
  assert.equal(diff.coarse, false);
  assert.deepEqual(
    diff.rows
      .filter((r) => r.type !== "equal")
      .map((r) => [r.type, r.text, r.before, r.after]),
    [
      ["remove", "old", 3, null],
      ["add", "new", null, 3],
      ["add", "extra", null, 5],
    ],
  );
});
test("a partly changed line marks only the differing part on each side", () => {
  const rows = compareDocumentText(
    "기획을 반영)\n=\n값은 10이다\n=\n🙂a\n=\n전혀 다른 줄\n",
    "기획을 반영, v12에서 고침)\n=\n값은 20이다\n=\n🙃a\n=\nxyz\n",
  ).rows.filter((r) => r.type !== "equal");
  assert.deepEqual(
    rows.map((r) => [r.type, r.changed && r.text.slice(...r.changed)]),
    [
      ["remove", undefined],
      ["add", ", v12에서 고침"],
      ["remove", "1"],
      ["add", "2"],
      ["remove", "🙂"],
      ["add", "🙃"],
      ["remove", undefined],
      ["add", undefined],
    ],
  );
});
test("empty files, final newline, CRLF and raw markup remain distinguishable", () => {
  assert.equal(compareDocumentText("", "").added, 0);
  assert.equal(compareDocumentText("", "\n").added, 1);
  const eol = compareDocumentText("한글\r\nlast", "한글\nlast\n");
  assert.equal(eol.added, 2);
  assert.equal(eol.removed, 2);
  assert.deepEqual(
    eol.rows.map((r) => r.ending),
    ["crlf", "none", "lf", "lf"],
  );
  const html = '<img src=x onerror="globalThis.injection=true">';
  assert.equal(compareDocumentText("", html).rows[0].text, html);
});
test("long identical spans collapse with original line numbers intact", () => {
  const before = Array.from({ length: 1000 }, (_, i) => `line ${i}\n`);
  const after = [...before];
  after[500] = "changed\n";
  const diff = compareDocumentText(before.join(""), after.join(""));
  assert.equal(diff.added, 1);
  assert.equal(diff.removed, 1);
  assert.equal(diff.rows[0].type, "skip");
  assert.equal(diff.rows[0].omitted, 497);
  assert.equal(diff.rows.find((r) => r.type === "add")?.after, 501);
  assert.equal(diff.limited, null);
});
test("large changed blocks and single long lines have explicit bounded previews", () => {
  const diff = compareDocumentText("a\n".repeat(10000), "b\n".repeat(10000));
  assert.equal(diff.coarse, true);
  assert.equal(diff.added, 10000);
  assert.equal(diff.removed, 10000);
  assert.equal(diff.rows.length, 2000);
  assert.equal(diff.limited, "preview-limit");
  const line = compareDocumentText("", "x".repeat(8 * 1024 * 1024));
  assert.equal(line.rows[0].text.length, 4000);
  assert.equal(line.rows[0].omitted, 8 * 1024 * 1024 - 4000);
  assert.equal(line.limited, "preview-limit");
  const many = compareDocumentText("a\n".repeat(100001), "different");
  assert.equal(many.limited, "line-limit");
  assert.equal(many.added, null);
  assert.equal(many.rows.length, 0);
});
test("exact comparisons reconstruct both documents across small varied inputs", () => {
  let seed = 17;
  const next = () => (seed = (seed * 16807) % 2147483647);
  for (let i = 0; i < 200; i++) {
    const text = () =>
      Array.from(
        { length: next() % 7 },
        () => ["a\n", "b\r\n", "\n"][next() % 3],
      ).join("");
    const before = text(),
      after = text();
    const diff = compareDocumentText(before, after);
    if (before === after) {
      assert.equal(diff.rows.length, 0);
      continue;
    }
    const token = (r: (typeof diff.rows)[number]) =>
      r.text + (r.ending === "lf" ? "\n" : r.ending === "crlf" ? "\r\n" : "");
    // Skip rows are common prefix/suffix outside the three-line context.
    const expand = (side: "before" | "after") => {
      const source =
        (side === "before" ? before : after).match(/[^\n]*\n|[^\n]+$/g) || [];
      let position = 0,
        output = "";
      for (const row of diff.rows) {
        if (row.type === "skip") {
          output += source.slice(position, position + row.omitted).join("");
          position += row.omitted;
        } else if (row[side] !== null) {
          output += token(row);
          position++;
        }
      }
      return output;
    };
    assert.equal(expand("before"), before);
    assert.equal(expand("after"), after);
  }
});
test("comparison requires an exact document identity and versions within its Work", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-diff-")),
    repo = new SqliteRepository(join(dir, "work.db"));
  try {
    for (const id of ["w", "other"])
      repo.insert("works", {
        id,
        title: id,
        brief: "test",
        references_json: "[]",
        created: 1,
      });
    const docs = new WorkDocuments(repo),
      file = join(dir, "spec.md");
    writeFileSync(file, "first");
    const first = docs.register("w", "spec", file);
    writeFileSync(file, "second");
    docs.register("w", "spec", file);
    const diff = docs.compare("w", first.document_id, 1, 2);
    assert.equal(diff.base_version, 1);
    assert.equal(diff.version, 2);
    assert.equal(diff.added, 1);
    assert.equal(
      docs
        .compare("w", first.document_id, 2, 1)
        .rows.find((r) => r.type === "remove")?.text,
      "second",
    );
    assert.equal(docs.read("w", first.document_id, 1).content, "first");
    assert.throws(() => docs.compare("other", first.document_id, 1, 2));
    assert.throws(() => docs.compare("w", "spec", 1, 2), /문서 ID/);
    assert.throws(() => docs.compare("w", first.document_id, 1, 3));
    assert.throws(() => docs.compare("w", first.document_id, 0, 2));
    assert.throws(() =>
      docs.compare("w", first.document_id, 1, undefined as unknown as number),
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
