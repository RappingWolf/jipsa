const assert = require("node:assert/strict");
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { SqliteRepository } = require("../dist/packages/persistence");
const { Workspace } = require("../dist/packages/application");
const {
  ActivityRecords,
  TranscriptActivity,
} = require("../dist/packages/activity");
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

(async () => {
  const word = "jipsa-step-" + Date.now().toString(36);
  for (const agent of process.argv.slice(2).length
    ? process.argv.slice(2)
    : ["codex", "claude"]) {
    const data = mkdtempSync(join(tmpdir(), "jipsa-capture-")),
      cwd = mkdtempSync(join(tmpdir(), "jipsa-capture-cwd-"));
    writeFileSync(join(cwd, "note.txt"), word + "\n");
    const repo = new SqliteRepository(join(data, "work.db")),
      records = new ActivityRecords(
        join(data, "activity"),
        join(data, "settings.json"),
      ),
      runtime = new AgentRuntime(repo, () => {}, undefined, {
        claude: (event) => records.claude(event),
        codex: (message) => records.codex(message),
        capture: () => true,
        continued: (row) => activity.continued(row),
      }),
      service = new Workspace(repo, runtime),
      activity = new TranscriptActivity(
        { claude: join(data, "none"), codex: join(data, "none") },
        records,
      );
    let raw = "",
      watch = true;
    try {
      const { session } = await service.dispatch("session", {
        agent,
        cwd,
        first_message:
          "Read note.txt with a tool and reply with exactly its contents.",
      });
      await service.dispatch("launch", { session: session.id });
      void (async () => {
        let cursor = 0;
        while (watch)
          try {
            const result = await runtime.output(
              runtime.terminalId(session.id),
              cursor,
            );
            cursor = result.cursor;
            raw = (raw + Buffer.from(result.data, "base64").toString()).slice(
              -20000,
            );
            if (result.exited) return;
          } catch {
            return;
          }
      })();
      let board,
        skipped = 0,
        trusted = false;
      for (let i = 0; i < 1200 && !board; i++) {
        await pause(100);
        if (
          !trusted &&
          /quick\s*safety\s*check/i.test(
            raw.replace(/\x1b\[[0-?]*[ -\/]*[@-~]/g, ""),
          )
        ) {
          trusted = true;
          await pause(1500);
          runtime.input(session.id, "\x1b[B");
          await pause(300);
          runtime.input(session.id, "\r");
        }
        const shown = (raw.match(/trust all|approaching rate limits/gi) ?? [])
          .length;
        if (shown > skipped) {
          skipped = shown;
          runtime.input(session.id, "\x1b");
        }
        const current = repo.rows("sessions", { id: session.id })[0];
        board = activity.boards(current).find((b) => b.answer?.includes(word));
      }
      assert.ok(board, "the step board recorded the answer");
      const current = repo.rows("sessions", { id: session.id })[0],
        step = board.steps.find(
          (s) => s.ok && activity.detail(current, s.id)?.text.includes(word),
        );
      assert.match(board.question, /note\.txt/);
      assert.ok(step, "a finished step shows the file it read");
      console.log(
        JSON.stringify({
          agent,
          result: "PASS",
          question: board.question,
          steps: board.steps.map((s) => [s.kind, s.title, s.ok]),
          took: board.answered - board.asked,
        }),
      );
    } catch (error) {
      console.error(
        JSON.stringify({
          agent,
          error: error.message,
          boards: (() => {
            try {
              return activity.boards(repo.rows("sessions")[0]);
            } catch {
              return null;
            }
          })(),
          screen: raw.replace(/\x1b\[[0-?]*[ -\/]*[@-~]/g, "").slice(-1200),
        }),
      );
      process.exitCode = 1;
    } finally {
      watch = false;
      await runtime.shutdown();
      records.flush();
      repo.close();
      rmSync(cwd, { recursive: true, force: true });
      rmSync(data, { recursive: true, force: true });
    }
  }
})();
