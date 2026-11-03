import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Workspace } from "../../packages/application";
import { SqliteRepository } from "../../packages/persistence";
import { AgentRuntime } from "../../apps/desktop/main/runtime";
import { fakeCli } from "./fake-cli";

test("both provider launch paths preserve browser configuration in the real child PTY", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-browser-env-"));
  const binary = fakeCli(
    dir,
    'console.log("BROWSER_VALUE=" + (process.env.BROWSER ?? "unset"));process.stdin.resume();',
  );
  const agents = require("../../packages/agents"),
    codex = require("../../packages/agents/codex"),
    claude = require("../../packages/agents/claude");
  const executable = agents.executable,
    codexBridge = codex.codexBridge,
    claudeBridge = claude.claudeBridge,
    browser = process.env.BROWSER;
  const repo = new SqliteRepository(join(dir, "db")),
    runtime = new AgentRuntime(repo),
    app = new Workspace(repo, runtime);
  agents.executable = () => binary;
  codex.codexBridge = claude.claudeBridge = async () => ({
    args: [],
    close: async () => {},
  });
  try {
    for (const configured of [undefined, "/usr/bin/open"]) {
      if (configured === undefined) delete process.env.BROWSER;
      else process.env.BROWSER = configured;
      for (const agent of ["claude", "codex"]) {
        const { session } = await app.dispatch("session", { agent, cwd: dir });
        await app.dispatch("launch", { session: session.id });
        let output = "",
          cursor = 0;
        for (let i = 0; i < 400 && !output.includes("BROWSER_VALUE="); i++) {
          const result = await runtime.output(session.id, cursor);
          cursor = result.cursor;
          output += Buffer.from(result.data, "base64").toString();
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        assert.ok(
          output.includes("BROWSER_VALUE=" + (configured ?? "unset")),
          agent + ": " + output,
        );
        await runtime.stop(session.id);
      }
    }
  } finally {
    await runtime.shutdown();
    repo.close();
    agents.executable = executable;
    codex.codexBridge = codexBridge;
    claude.claudeBridge = claudeBridge;
    if (browser === undefined) delete process.env.BROWSER;
    else process.env.BROWSER = browser;
    rmSync(dir, { recursive: true, force: true });
  }
});
