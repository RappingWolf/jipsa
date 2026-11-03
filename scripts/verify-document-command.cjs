const assert = require("node:assert/strict");
const { mkdtempSync, existsSync, readFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { SqliteRepository } = require("../dist/packages/persistence");
const { Workspace } = require("../dist/packages/application");
const {
  workCommandDirectory,
} = require("../dist/apps/desktop/main/work-command");
const agents = require("../dist/packages/agents");
const launchArguments = agents.launchArguments;
agents.launchArguments = (session, resume) => [
  ...launchArguments({ ...session, initial_prompt: null }, resume),
  ...(session.agent === "claude"
    ? [
        "--setting-sources",
        "",
        "--strict-mcp-config",
        "--mcp-config",
        '{"mcpServers":{}}',
        "--no-chrome",
      ]
    : []),
];
const { AgentRuntime } = require("../dist/apps/desktop/main/runtime");
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, label, timeout = 20000) {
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
    assert.ok(["codex", "claude"].includes(agent));
    const dir = mkdtempSync(join(tmpdir(), "jipsa-command-" + agent + "-"));
    const database = join(dir, "work.db"),
      repo = new SqliteRepository(database);
    const runtime = new AgentRuntime(
      repo,
      () => {},
      (id, work, changed) =>
        workCommandDirectory(
          id,
          work,
          database,
          resolve("dist/apps/cli/index.js"),
          process.execPath,
          changed,
        ),
    );
    const service = new Workspace(repo, runtime);
    let raw = "",
      reading = true;
    const readOutput = async (terminal) => {
      let cursor = 0;
      while (reading) {
        try {
          const output = await runtime.output(terminal, cursor);
          cursor = output.cursor;
          raw = (raw + Buffer.from(output.data, "base64").toString()).slice(
            -40000,
          );
          if (output.exited) return;
        } catch {
          return;
        }
      }
    };
    const reviewingHooks = () => {
      if (/trust all/i.test(raw))
        throw Error("Codex asks to review hooks; answer it in Codex first");
    };
    try {
      const { work } = await service.dispatch("create_work", {
        title: "격리 명령 검증 " + agent,
        brief: "이 fixture 업무만 조회해야 합니다.",
        references: [],
      });
      await service.dispatch("create_work", {
        title: "다른 업무",
        brief: "조회하면 안 되는 자료",
        references: [],
      });
      const { session } = await service.dispatch("session", {
        agent,
        cwd: dir,
        work_id: work.id,
      });
      await service.dispatch("launch", { session: session.id });
      void readOutput(runtime.terminalId(session.id));
      await pause(2200);
      reviewingHooks();
      if (/trust/i.test(raw))
        runtime.input(session.id, agent === "claude" ? "\x1b[B\r" : "\r");
      await until(
        () =>
          !!repo.rows("sessions", { id: session.id })[0].provider_session_id,
        "provider identity",
      );
      await pause(agent === "claude" ? 2500 : 1200);
      reviewingHooks();
      runtime.input(
        session.id,
        "!jipsa work > jipsa-work.json && jipsa guide > jipsa-guide.txt && printf JIPSA_COMMAND_OK",
      );
      await pause(200);
      runtime.input(session.id, "\r");
      const workOutput = join(dir, "jipsa-work.json"),
        guideOutput = join(dir, "jipsa-guide.txt");
      await until(
        () =>
          existsSync(workOutput) &&
          existsSync(guideOutput) &&
          readFileSync(guideOutput, "utf8").length > 0,
        "shell jipsa work and guide",
      );
      assert.deepEqual(JSON.parse(readFileSync(workOutput, "utf8")), {
        title: work.title,
        brief: work.brief,
        references: [],
      });
      const guide = readFileSync(guideOutput, "utf8");
      assert.ok(guide.includes("read") && guide.includes("save"));
      assert.equal(repo.rows("sessions").length, 1);
      console.log(
        JSON.stringify({
          agent,
          result: "PASS",
          stable_command: "jipsa",
          scoped_work: true,
          guide: true,
          model_request: false,
          dir,
        }),
      );
    } catch (error) {
      console.error(
        JSON.stringify({
          agent,
          result: "FAIL",
          error: error.message,
          screen: raw.replace(/\x1b\[[0-?]*[ -\/]*[@-~]/g, "").slice(-2500),
          dir,
        }),
      );
      throw error;
    } finally {
      reading = false;
      await runtime.shutdown();
      repo.close();
    }
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
