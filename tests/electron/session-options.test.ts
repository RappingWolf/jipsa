import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { modelOptions, validateModelSelection } from "../../packages/agents";
import { SqliteRepository } from "../../packages/persistence";

test("model choices follow the Codex cache; unavailable models and unsupported effort are rejected", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-models-"));
  const previous = process.env.CODEX_HOME;
  process.env.CODEX_HOME = dir;
  try {
    assert.deepEqual(modelOptions().codex, []);
    validateModelSelection({ agent: "codex", model: null, effort: null });
    writeFileSync(
      join(dir, "models_cache.json"),
      JSON.stringify({
        models: [
          {
            slug: "model-a",
            display_name: "Model A",
            visibility: "list",
            supported_reasoning_levels: [{ effort: "high" }],
          },
          { slug: "hidden-model", visibility: "hide" },
        ],
      }),
    );
    assert.deepEqual(modelOptions().codex, [
      { id: "model-a", label: "Model A", efforts: ["high"] },
    ]);
    validateModelSelection({
      agent: "codex",
      model: "model-a",
      effort: "high",
    });
    for (const data of [
      { agent: "codex", model: "hidden-model" },
      { agent: "codex", model: "model-a", effort: "low" },
      { agent: "claude", model: "haiku", effort: "high" },
      { agent: "codex", effort: "high" },
    ])
      assert.throws(() => validateModelSelection(data));
    writeFileSync(join(dir, "models_cache.json"), "invalid");
    assert.deepEqual(modelOptions().codex, []);
  } finally {
    if (previous === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("version 3 migration preserves work, links and prompts, creates a backup and is idempotent", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-options-migration-"));
  const path = join(dir, "work.db");
  try {
    const db = new DatabaseSync(path);
    db.exec(`CREATE TABLE works (id TEXT PRIMARY KEY, title TEXT, brief TEXT, references_json TEXT, created REAL);
      CREATE TABLE sessions (id TEXT PRIMARY KEY, version INTEGER, agent TEXT, cwd TEXT, created REAL, updated_at REAL, title TEXT, provider_session_id TEXT, launched_at REAL, work_id TEXT REFERENCES works(id), initial_prompt TEXT);
      INSERT INTO works VALUES ('w','Work','Background','[]',1);
      INSERT INTO sessions VALUES ('s',1,'codex','/tmp',1,2,'Session','provider',1,'w','Original prompt');
      PRAGMA user_version=3;`);
    const original = { ...db.prepare("SELECT * FROM sessions").get() };
    const work = { ...db.prepare("SELECT * FROM works").get() };
    db.close();
    for (let i = 0; i < 2; i++) {
      const repo = new SqliteRepository(path);
      try {
        assert.deepEqual(repo.rows("sessions"), [
          {
            ...original,
            model: null,
            effort: null,
            hidden: 0,
            mark: "normal",
            last_used_at: null,
          },
        ]);
        assert.deepEqual(repo.rows("works"), [
          {
            ...work,
            status: "active",
            version: 1,
            kind: "dev",
            show_deploy_tag: 1,
          },
        ]);
      } finally {
        repo.close();
      }
    }
    assert.equal(
      readdirSync(dir).filter((name) => name.endsWith(".bak")).length,
      1,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
