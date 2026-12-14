require("./hidden-windows.cjs");
const { app, dialog } = require("electron");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { randomUUID } = require("node:crypto");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jipsa-subagent-rows-"));
process.env.JIPSA_DATA_DIR = dir;
process.env.CLAUDE_CONFIG_DIR = path.join(dir, "claude");
const timeout = setTimeout(() => {
  console.error("subagent rows verification timed out", dir);
  app.exit(1);
}, 170000);
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence"),
    { Workspace } = require("../dist/packages/application");
  const repo = new SqliteRepository(path.join(dir, "work.db")),
    service = new Workspace(repo);
  const { session } = await service.dispatch("session", {
    agent: "claude",
    cwd: dir,
    title: "서브에이전트 대화",
  });
  const provider = randomUUID();
  repo.update(
    "sessions",
    { id: session.id },
    { provider_session_id: provider, launched_at: Date.now() / 1000 },
  );
  repo.close();
  fs.writeFileSync(path.join(dir, "language.json"), JSON.stringify("ko"));
  const project = path.join(dir, "claude", "projects", "-subagent-rows"),
    transcript = path.join(project, provider + ".jsonl"),
    agents = path.join(project, provider, "subagents");
  fs.mkdirSync(agents, { recursive: true });
  const fixture = path.join(dir, "fixture-cli");
  const panel = path.join(dir, "panel.cjs");
  fs.writeFileSync(
    panel,
    `const rows = ["main", "fixtures-b", "fixtures-a"];
let at = -1, view = "main", open = false;
const draw = () => process.stdout.write("\\x1b[2J\\x1b[HViewing @" + view + "\\r\\n❯ \\r\\n\\r\\n  ⏵⏵ auto mode on · ← 3 agents\\r\\n" + (at >= 0 ? "  Enter to view · x to stop\\r\\n" : "") + (open ? rows.map((name, i) => (i === at ? "❯ " : "  ") + (i ? "◯ " : "⏺ ") + name + "  task").join("\\r\\n") : ""));
process.stdin.setRawMode(true);
process.stdin.on("data", (data) => {
  const key = String(data);
  if ((key === "\\x1b[B" || key === "\\x1bOB") && !open) open = true, at = 1;
  else if (key === "\\x1b[B" || key === "\\x1bOB") at = Math.min(at + 1, rows.length - 1);
  else if (key === "\\x1b[A" || key === "\\x1bOA") at = Math.max(at - 1, 0);
  else if (key === "\\r" && at >= 0) view = rows[at];
  draw();
});
draw();
setTimeout(() => process.exit(0), 300000);
`,
  );
  fs.writeFileSync(
    fixture,
    `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec '${process.execPath}' '${panel}'\n`,
  );
  fs.chmodSync(fixture, 0o700);
  require("../dist/packages/agents").executable = () => fixture;
  dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false });
  let start = 0;
  const at = (s) => new Date(start + s * 1000).toISOString();
  const line = (entry) => JSON.stringify(entry) + "\n";
  const user = (s, content, side = false) =>
    line({
      ...(side && { isSidechain: true }),
      type: "user",
      timestamp: at(s),
      message: { role: "user", content },
    });
  const tool = (s, id, name, input, side = false) =>
    line({
      ...(side && { isSidechain: true }),
      type: "assistant",
      timestamp: at(s),
      message: {
        role: "assistant",
        stop_reason: "tool_use",
        content: [{ type: "tool_use", id, name, input }],
      },
    });
  const spawn = (s, use, agent, description, name, teammate = false) => {
    fs.writeFileSync(
      path.join(agents, `agent-${agent}.meta.json`),
      JSON.stringify({
        toolUseId: use,
        ...(name && { model: "claude-opus-5-5" }),
        ...(teammate && { taskKind: "in_process_teammate" }),
      }),
    );
    fs.writeFileSync(
      path.join(agents, `agent-${agent}.jsonl`),
      user(s, description, true) + line({ effort: "medium" }),
    );
    return (
      tool(s, use, "Agent", {
        ...(name && { name }),
        description,
        prompt: description,
      }) +
      line({
        type: "user",
        timestamp: at(s + 1),
        message: {
          role: "user",
          content: [{ type: "tool_result", tool_use_id: use, content: "ok" }],
        },
        toolUseResult: { isAsync: true, agentId: agent },
      })
    );
  };
  let checks = null;
  app.on("will-quit", () => {
    clearTimeout(timeout);
    if (!checks) {
      app.exit(1);
      return;
    }
    console.log(
      JSON.stringify({
        result: "pass",
        dataDir: dir,
        checks: [
          "a running conversation shows its working agents under its row with name and time",
          "finished agents stay folded under a count until the fold is opened; a teammate that finished its turn stays outside as idle",
          "the conversation line no longer carries an agent count",
          "choosing a named agent row moves Claude's agent panel to it and opens its conversation; an agent without a panel row opens its record in the board",
          "a new question keeps only the agents still working",
          "a failure notice for an agent that never handed back ends its row",
        ],
      }),
    );
    app.exit(0);
  });
  app.once("browser-window-created", (_, win) => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const prelude = `const wait = async (check, label) => {
        for (let i = 0; i < 1800; i++) {
          if (await check()) return;
          await new Promise((r) => setTimeout(r, 50));
        }
        throw Error(label + " " + document.querySelector('.session-row[data-session="${session.id}"]')?.textContent);
      };
      const rows = () => [...document.querySelectorAll('.session-row[data-session="${session.id}"] .session-agent')];
      const fold = () => document.querySelector('.session-row[data-session="${session.id}"] .session-agents-fold');`;
    win.webContents.once("did-finish-load", async () => {
      try {
        await js(`(async () => { ${prelude}
          await wait(() => build && listing.sessions.length, "listing");
          await selectSession("${session.id}");
          await launch();
          await wait(() => listing.sessions[0].runtime === "running", "running");
        })()`);
        start = Date.now() + 1000;
        fs.writeFileSync(
          transcript,
          user(0, "나눠서 해 주세요") +
            spawn(1, "u1", "a1", "오래 걸리는 조사", "fixtures-a") +
            spawn(3, "u2", "a2", "짧은 확인") +
            spawn(4, "u3", "a3", "쉬는 일", "fixtures-c", true),
        );
        fs.appendFileSync(
          path.join(agents, "agent-a3.jsonl"),
          tool(6, "back3", "SubagentHandback", { message: "쉽니다" }, true),
        );
        fs.appendFileSync(
          path.join(agents, "agent-a2.jsonl"),
          tool(
            5,
            "back",
            "SubagentHandback",
            { message: "확인했습니다" },
            true,
          ),
        );
        checks = await js(`(async () => { ${prelude}
          await refresh();
          await wait(() => rows().length === 2 && fold(), "working agent row, the idle teammate and the fold");
          const [first, idle] = rows();
          if (idle.querySelector(".agent-name").textContent !== "fixtures-c · 쉬는 일" || idle.querySelector("small:last-child").textContent !== "쉼" || idle.querySelector(".agent-done").textContent !== "◯") throw Error("a teammate that finished its turn shows as idle outside the fold: " + idle.textContent);
          idle.style.width = "120px";
          {
            const glyph = document.createRange(), nameBox = idle.querySelector(".agent-name");
            glyph.selectNodeContents(idle.querySelector(".agent-done"));
            const icon = glyph.getBoundingClientRect(), text = nameBox.getBoundingClientRect(), line = parseFloat(getComputedStyle(nameBox).lineHeight);
            if (icon.right > text.left - 2 || icon.top < text.top - 2 || icon.bottom > text.top + line + 2)
              throw Error("the idle mark must stay clear of the name and on its first line: icon " + [icon.left, icon.right, icon.top, icon.bottom] + " name " + [text.left, text.top, line]);
          }
          idle.style.width = "";
          first.style.width = "143px";
          const name = first.querySelector(".agent-name"), model = first.querySelector("small"), time = first.querySelector("small[data-since]");
          if (model.textContent !== "Opus 5.5 · medium") throw Error("missing model and effort: " + first.textContent);
          if (name.clientWidth < 90 || model.getBoundingClientRect().top < name.getBoundingClientRect().bottom - 1 || time.getBoundingClientRect().right > first.getBoundingClientRect().right + 1)
            throw Error("the model and elapsed time leave no room for the agent name and description: " + name.clientWidth + "px in " + first.clientWidth + "px");
          first.style.width = "";
          const shown = {
            first: [first.querySelector(".agent-name").textContent, !!first.querySelector(".status-dot.work"), !!first.querySelector("small[data-since]")],
            fold: [fold().textContent, fold().getAttribute("aria-expanded")],
            line: document.querySelector('.session-row[data-session="${session.id}"] .item > small').textContent,
          };
          fold().click();
          await wait(() => rows().length === 3 && fold().getAttribute("aria-expanded") === "true", "opened fold");
          const second = rows()[2];
          shown.second = [second.querySelector(".agent-name").textContent, second.querySelector(".agent-done")?.textContent, second.querySelector("small").textContent];
          const screen = () => { const b = terminalSessions.get(selected).term.buffer.active; let text = ""; for (let y = 0; y < b.length; y++) text += b.getLine(y).translateToString(true) + "\\n"; return text; };
          await wait(() => terminalSessions.get(selected)?.ready && screen().includes("← 3 agents"), "Claude with teammates on screen");
          rows()[0].click();
          await wait(() => screen().includes("Viewing @fixtures-a") && screen().includes("❯ ◯ fixtures-a"), "a named agent row opens that teammate's conversation in Claude");
          if ($("document-split").dataset.pane === "step-board" && $("document-split").dataset.view !== "conversation") throw Error("the board opened instead of the teammate");
          document.querySelector(".session-row .item.selected").click();
          await wait(() => screen().includes("Viewing @main"), "the conversation row brings Claude back to the main conversation after a teammate was opened");
          rows()[2].click();
          await wait(() => $("document-split").dataset.pane === "step-board" && stepBoardState.agent?.id === "a2" && $("step-board-title").textContent.includes("🤖 짧은 확인"), "an agent Claude has no row for opens its record in the board");
          return shown;
        })()`);
        const expected = [
          ["fixtures-a · 오래 걸리는 조사", true, true],
          ["끝난 서브에이전트 1", "false"],
          ["짧은 확인", "✓", "끝남"],
        ];
        if (
          JSON.stringify([checks.first, checks.fold, checks.second]) !==
            JSON.stringify(expected) ||
          checks.line.includes("🤖")
        )
          throw Error("agent rows " + JSON.stringify(checks));
        fs.appendFileSync(
          transcript,
          line({
            type: "assistant",
            timestamp: at(6),
            message: {
              role: "assistant",
              stop_reason: "end_turn",
              content: [{ type: "text", text: "나눠 맡겼습니다" }],
            },
          }) + user(10, "다음 질문"),
        );
        await js(`(async () => { ${prelude}
          await refresh();
          await wait(() => rows().length === 1 && rows()[0].textContent.includes("fixtures-a · 오래 걸리는 조사") && !fold(), "only the working agent");
        })()`);
        fs.appendFileSync(
          transcript,
          line({
            type: "user",
            timestamp: at(12),
            origin: { kind: "task-notification" },
            message: {
              role: "user",
              content:
                "<task-notification>\n<task-id>a1</task-id>\n<status>failed</status>\n<summary>Agent failed: getaddrinfo ENOTFOUND</summary>\n</task-notification>",
            },
          }),
        );
        await js(`(async () => { ${prelude}
          await refresh();
          await wait(() => rows().length === 0, "failed agent still shown as working");
        })()`);
        app.quit();
      } catch (error) {
        console.error(error);
        checks = null;
        clearTimeout(timeout);
        app.exit(1);
      }
    });
  });
  require("../dist/apps/desktop/main");
})().catch((error) => {
  console.error(error);
  app.exit(1);
});
