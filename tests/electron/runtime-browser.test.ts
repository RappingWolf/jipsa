import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Workspace } from "../../packages/application";
import { SqliteRepository } from "../../packages/persistence";
import { AgentRuntime } from "../../apps/desktop/main/runtime";
import { fakeCli } from "./fake-cli";
import { removeTemp } from "./temp";

test("both provider launch paths preserve browser configuration in the real child PTY", async (context) => {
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
  context.after(async () => {
    await runtime.shutdown();
    repo.close();
    agents.executable = executable;
    codex.codexBridge = codexBridge;
    claude.claudeBridge = claudeBridge;
    if (browser === undefined) delete process.env.BROWSER;
    else process.env.BROWSER = browser;
    removeTemp(dir);
  });
  for (const configured of [undefined, "/usr/bin/open"]) {
    if (configured === undefined) delete process.env.BROWSER;
    else process.env.BROWSER = configured;
    for (const agent of ["claude", "codex"]) {
      const { session } = await app.dispatch("session", { agent, cwd: dir });
      await app.dispatch("launch", { session: session.id });
      let output = "",
        cursor = 0;
      for (
        const end = Date.now() + 30000;
        Date.now() < end && !output.includes("BROWSER_VALUE=");
      ) {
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
});
