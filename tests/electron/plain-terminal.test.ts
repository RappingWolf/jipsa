import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { Workspace } from "../../packages/application";
import { SqliteRepository } from "../../packages/persistence";
import { AgentRuntime } from "../../apps/desktop/main/runtime";
import { loginShell } from "../../packages/platform";
import { fakeCli } from "./fake-cli";
import { removeTemp } from "./temp";

test("a conversation without AI opens the login shell in its folder, gets no first message and starts fresh each time", async () => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "jipsa-shell-")));
  const binary = fakeCli(
    dir,
    'console.log("SHELL_ARGS=" + process.argv.slice(2).join(" ") + " IN=" + require("node:fs").realpathSync.native(process.cwd()));',
  );
  const agents = require("../../packages/agents"),
    executable = agents.executable;
  const repo = new SqliteRepository(join(dir, "db")),
    runtime = new AgentRuntime(repo),
    app = new Workspace(repo, runtime);
  try {
    if (process.platform !== "win32")
      assert.equal(executable("shell"), userInfo().shell);
    agents.executable = (agent: string) =>
      agent === "shell" ? binary : executable(agent);
    const { work } = await app.dispatch("create_work", {
      title: "Work",
      brief: "Brief",
      references: [],
    });
    const { session } = await app.dispatch("session", {
      agent: "shell",
      cwd: dir,
      work_id: work.id,
    });
    assert.equal(session.initial_prompt, null);
    for (let run = 0; run < 2; run++) {
      await app.dispatch("launch", { session: session.id });
      let output = "",
        cursor = 0;
      for (
        const end = Date.now() + 30000;
        Date.now() < end && !output.includes("IN=");
      ) {
        const result = await runtime.output(session.id, cursor);
        cursor = result.cursor;
        output += Buffer.from(result.data, "base64").toString();
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      assert.ok(
        output.includes(
          "SHELL_ARGS=" + loginShell()[1].join(" ") + " IN=" + dir,
        ),
        output,
      );
      for (let i = 0; i < 400 && runtime.status(session.id) !== "exited"; i++)
        await new Promise((resolve) => setTimeout(resolve, 25));
      assert.equal(app.session(session.id).launched_at, null);
    }
  } finally {
    await runtime.shutdown();
    repo.close();
    agents.executable = executable;
    removeTemp(dir);
  }
});
