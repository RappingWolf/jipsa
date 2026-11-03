const assert = require("node:assert/strict");
const { mkdtempSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { SqliteRepository } = require("../dist/packages/persistence");
const { Workspace } = require("../dist/packages/application");
const agents = require("../dist/packages/agents");
const launch = agents.launchArguments;
agents.launchArguments = (session, resume) => [
  ...launch(session, resume),
  ...(session.agent === "claude"
    ? [
        "--setting-sources",
        "",
        "--strict-mcp-config",
        "--mcp-config",
        '{"mcpServers":{}}',
        "--no-chrome",
        "--permission-mode",
        "default",
      ]
    : []),
];
const { AgentRuntime } = require("../dist/apps/desktop/main/runtime");
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, label, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (check()) return;
    await pause(50);
  }
  throw Error("Timed out: " + label);
}
(async () => {
  for (const agent of process.argv.slice(2).length
    ? process.argv.slice(2)
    : ["codex", "claude"]) {
    const dir = mkdtempSync(join(tmpdir(), "jipsa-real-" + agent + "-"));
    const repo = new SqliteRepository(join(dir, "work.db"));
    let runtime = new AgentRuntime(repo),
      service = new Workspace(repo, runtime),
      raw = "",
      observed = [],
      watch = true;
    const { session } = await service.dispatch("session", { agent, cwd: dir });
    const active = () =>
      repo.rows("sessions").find((s) => runtime.status(s.id) === "running");
    let skipped = 0;
    const reviewingHooks = async () => {
      const shown = (raw.match(/trust all|approaching rate limits/gi) ?? [])
        .length;
      if (shown <= skipped) return;
      skipped = shown;
      runtime.input(active()?.id ?? session.id, "\x1b");
      await pause(600);
    };
    const send = async (text) => {
      await reviewingHooks();
      runtime.input(active().id, text);
      await pause(160);
      runtime.input(active().id, "\r");
    };
    const command = async (text, changed, label) => {
      await send(text);
      for (let i = 0; agent === "codex" && i < 5 && !changed(); i++) {
        await pause(3000);
        if (!changed()) runtime.input(active().id, "\r");
      }
      await until(changed, label);
    };
    const shell = async (word) => {
      await send("!printf " + word);
      for (
        let i = 0;
        agent === "codex" && i < 5 && !raw.includes("ran printf " + word);
        i++
      ) {
        await pause(3000);
        if (!raw.includes("ran printf " + word))
          runtime.input(active().id, "\r");
      }
    };
    const restored = async (word, label) => {
      const end = Date.now() + 30000;
      while (Date.now() < end && !raw.includes(word)) {
        await reviewingHooks();
        await pause(100);
      }
      if (!raw.includes(word)) throw Error("Timed out: " + label);
    };
    const reader = async (terminalId) => {
      let cursor = 0;
      while (watch) {
        try {
          const result = await runtime.output(terminalId, cursor);
          cursor = result.cursor;
          raw = (raw + Buffer.from(result.data, "base64").toString()).slice(
            -40000,
          );
          if (result.exited) return;
        } catch {
          return;
        }
      }
    };
    try {
      await service.dispatch("launch", { session: session.id });
      void reader(runtime.terminalId(session.id));
      await pause(2200);
      await reviewingHooks();
      if (/trust/i.test(raw)) {
        runtime.input(session.id, agent === "claude" ? "\x1b[B\r" : "\r");
      }
      await until(
        () => !!repo.rows("sessions")[0].provider_session_id,
        "initial identity",
      );
      await pause(agent === "claude" ? 2500 : 1200);
      const original = active(),
        originalId = original.provider_session_id;
      observed.push({ step: "start", provider: originalId });
      await shell("JIPSA_ORIGINAL");
      await pause(1500);
      await command(
        agent === "claude" ? "/branch JIPSA-BRANCH" : "/fork",
        () => active()?.provider_session_id !== originalId,
        "fork identity",
      );
      const branchId = active().provider_session_id;
      observed.push({ step: "branch", provider: branchId });
      await command(
        "/clear",
        () => active()?.provider_session_id !== branchId,
        "clear identity",
      );
      const cleared = active();
      observed.push({ step: "clear", provider: cleared.provider_session_id });
      await pause(900);
      await shell("JIPSA_CLEARED");
      await pause(1500);
      assert.equal(
        repo.rows("sessions", { id: original.id })[0].provider_session_id,
        originalId,
      );
      assert.equal(
        new Set(repo.rows("sessions").map((s) => s.provider_session_id)).size,
        3,
      );
      await runtime.stop(cleared.id);
      watch = false;
      runtime = new AgentRuntime(repo);
      service = new Workspace(repo, runtime);
      await service.dispatch("resume", { session: cleared.id });
      watch = true;
      raw = "";
      skipped = 0;
      void reader(runtime.terminalId(cleared.id));
      await restored("JIPSA_CLEARED", "cleared conversation restored");
      assert.equal(active().provider_session_id, cleared.provider_session_id);
      await runtime.stop(cleared.id);
      watch = false;
      await service.dispatch("resume", { session: original.id });
      watch = true;
      raw = "";
      skipped = 0;
      void reader(runtime.terminalId(original.id));
      await restored("JIPSA_ORIGINAL", "original conversation restored");
      assert.equal(active().provider_session_id, originalId);
      console.log(
        JSON.stringify({
          agent,
          result: "PASS",
          observed,
          original_and_clear_resume: true,
          conversations: repo.rows("sessions").length,
          dir,
        }),
      );
    } catch (error) {
      console.error(
        JSON.stringify({
          agent,
          error: error.message,
          observed,
          records: repo.rows("sessions").map((s) => ({
            id: s.id,
            provider: s.provider_session_id,
            runtime: runtime.status(s.id),
            error: runtime.error(s.id),
          })),
          screen: raw.replace(/\x1b\[[0-?]*[ -\/]*[@-~]/g, "").slice(-1600),
          dir,
        }),
      );
      throw error;
    } finally {
      watch = false;
      await runtime.shutdown();
      repo.close();
    }
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
