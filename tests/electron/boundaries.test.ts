import { test } from "node:test";
import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { removeTemp } from "./temp";

test("architecture checks reject feature bypasses and Markdown documents and permit public feature entries", () => {
  const root = mkdtempSync(join(tmpdir(), "jipsa-boundary-"));
  try {
    mkdirSync(join(root, "apps"));
    mkdirSync(join(root, "packages"));
    symlinkSync(
      join(process.cwd(), "node_modules"),
      join(root, "node_modules"),
      "junction",
    );
    copyFileSync("scripts/boundaries.cjs", join(root, "boundaries.cjs"));
    mkdirSync(join(root, "packages/agents"));
    writeFileSync(
      join(root, "packages/agents/shared.ts"),
      "export const agents = {};",
    );
    const cases: [string, string, boolean][] = [
      [
        "packages/application/probe.ts",
        'import type { ActivityStep } from "../activity/shared";',
        true,
      ],
      [
        "packages/activity/probe.ts",
        'import { Workspace } from "../application";',
        false,
      ],
      [
        "packages/application/probe.ts",
        'import { renameConversation } from "../conversations";',
        true,
      ],
      [
        "packages/conversations/probe.ts",
        'import { fail } from "../contracts";',
        true,
      ],
      [
        "packages/conversations/probe.ts",
        'import { SqliteRepository } from "../persistence";',
        false,
      ],
      [
        "packages/conversations/probe.ts",
        'import { readFileSync } from "node:fs";',
        false,
      ],
      [
        "packages/application/probe.ts",
        'import { renameConversation } from "../conversations/rename";',
        false,
      ],
      [
        "apps/cli/probe.ts",
        'import { SqliteRepository } from "../../packages/persistence";',
        true,
      ],
      [
        "packages/application/probe.ts",
        'const db = import("../persistence");',
        false,
      ],
      [
        "packages/application/probe.ts",
        'export { SqliteRepository } from "../persistence";',
        false,
      ],
      [
        "apps/desktop/renderer/probe.mjs",
        'import { Workspace } from "../../../packages/application";',
        false,
      ],
      [
        "apps/desktop/renderer/probe.mjs",
        'import { agents } from "./packages/agents/shared.js";',
        true,
      ],
      [
        "apps/desktop/renderer/probe.mjs",
        'import { agents } from "./packages/agents/index.js";',
        false,
      ],
      [
        "apps/desktop/renderer/probe.mjs",
        'import { works } from "./packages/works/shared.js";',
        false,
      ],
      [
        "packages/works/shared.ts",
        'import { fail } from "../contracts";',
        false,
      ],
      [
        "packages/works/shared.ts",
        "export const home = process.env.HOME;",
        false,
      ],
      [
        "packages/application/probe.ts",
        'import { agents } from "../agents/shared";',
        true,
      ],
      [
        "apps/desktop/main/probe.ts",
        'import { agents } from "../../../packages/agents";',
        true,
      ],
      [
        "apps/desktop/main/probe.ts",
        'import { WorkTasks } from "../../../packages/tasks";',
        false,
      ],
      ["packages/tasks/AGENTS.md", "# tasks", false],
      ["README.md", "# Jipsa", true],
    ];
    for (const [file, source, allowed] of cases) {
      const path = join(root, file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, source);
      const result = spawnSync(process.execPath, ["boundaries.cjs"], {
        cwd: root,
        encoding: "utf8",
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      });
      assert.equal(
        result.status,
        allowed ? 0 : 1,
        `${file}: ${source}\n${result.stderr}`,
      );
      rmSync(path);
    }
  } finally {
    unlinkSync(join(root, "node_modules"));
    removeTemp(root);
  }
});
