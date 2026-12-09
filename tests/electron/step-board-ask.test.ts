import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import * as agents from "../../packages/agents";
import { stepBoardAskPrompt } from "../../packages/application";
import { askFork } from "../../apps/desktop/main/ask";
import { fakeCli } from "./fake-cli";
import { within } from "./deadline";
import { removeTemp } from "./temp";

test("a step board question forks the conversation read-only without saving the copy", () => {
  assert.deepEqual(
    agents.forkArguments(
      { agent: "claude", provider_session_id: "c-1" },
      "/tmp/out",
    ),
    [
      "--resume",
      "c-1",
      "--fork-session",
      "--print",
      "--no-session-persistence",
      "--strict-mcp-config",
      "--permission-mode",
      "dontAsk",
      "--tools",
      "Read,Grep,Glob",
    ],
  );
  assert.deepEqual(
    agents.forkArguments(
      { agent: "codex", provider_session_id: "x-1" },
      "/tmp/out",
    ),
    [
      "exec",
      "fork",
      "x-1",
      "-",
      "--ephemeral",
      "-c",
      'sandbox_mode="read-only"',
      "--skip-git-repo-check",
      "--output-last-message",
      "/tmp/out",
    ],
  );
  assert.throws(() => agents.forkArguments({ agent: "claude" }, "/tmp/out"));
  const prompt = stepBoardAskPrompt(
    {
      stepBoard: 15,
      step_board_question: "기획서를\n고쳐 주세요",
      question: " 왜 이 파일을 읽었나요? ",
      steps: [
        { number: 3, kind: "read", title: "a.ts", started: 10, ended: 11 },
      ],
    },
    "/p/s.jsonl",
  );
  assert.match(prompt, /15판\("기획서를 고쳐 주세요"\)/);
  assert.match(prompt, /- 3번째 단계 · 읽기 · a\.ts · /);
  assert.match(prompt, /질문: 왜 이 파일을 읽었나요\?\n/);
  assert.match(prompt, /\/p\/s\.jsonl/);
  assert.match(prompt, /읽기만 하고 파일은 바꾸지 마세요/);
  assert.match(
    stepBoardAskPrompt({ stepBoard: 2, question: "why", language: "en" }, null),
    /about this step board in step board 2/,
  );
  for (const input of [
    { stepBoard: 1, question: " " },
    { stepBoard: 0, question: "q" },
    { stepBoard: 1, question: "a\rb" },
    { stepBoard: 1, question: "x".repeat(2001) },
  ])
    assert.throws(() => stepBoardAskPrompt(input, null));
});

test("a follow-up step board question carries the earlier questions and answers", () => {
  const prompt = stepBoardAskPrompt(
    {
      stepBoard: 1,
      question: "그다음은요?",
      history: [{ question: "왜 읽었나요", answer: "**a.ts**를 확인하려고" }],
    },
    null,
  );
  assert.match(
    prompt,
    /앞서 묻고 답한 것[\s\S]*질문: 왜 읽었나요\n답: \*\*a\.ts\*\*를 확인하려고\n\n질문: 그다음은요\?/,
  );
});

test("the fork answer comes from stdout for Claude and the last-message file for Codex, and failures keep the CLI output", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-board-ask-"));
  const original = agents.executable;
  try {
    const fixture = fakeCli(
      dir,
      `const args = process.argv.slice(2);
let input = "";
process.stdin.on("data", (d) => (input += d)).on("end", () => {
  if (input.includes("FAIL")) { process.stderr.write("session not found"); process.exit(1); }
  const answer = "답: " + input.split("\\n")[0] + " | " + args.slice(0, 3).join(" ");
  const out = args.indexOf("--output-last-message");
  if (out >= 0) require("node:fs").writeFileSync(args[out + 1], answer);
  else process.stdout.write(answer);
});
`,
      "cli",
    );
    (agents as any).executable = () => fixture;
    assert.equal(
      await within(
        askFork(
          { agent: "claude", provider_session_id: "c-1", cwd: dir },
          "무엇을 했나요",
        ),
        30000,
        "Claude fork answer",
      ),
      "답: 무엇을 했나요 | --resume c-1 --fork-session",
    );
    assert.equal(
      await within(
        askFork(
          { agent: "codex", provider_session_id: "x-1", cwd: dir },
          "무엇을 했나요",
        ),
        30000,
        "Codex fork answer",
      ),
      "답: 무엇을 했나요 | exec fork x-1",
    );
    await assert.rejects(
      within(
        askFork(
          { agent: "claude", provider_session_id: "c-1", cwd: dir },
          "FAIL",
        ),
        30000,
        "failed fork answer",
      ),
      (e: any) =>
        e.code === "ASK_FAILED" && /session not found/.test(e.message),
    );
  } finally {
    (agents as any).executable = original;
    removeTemp(dir);
  }
});

test("a step board question looks for programs in the same folders as a conversation", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-board-ask-path-"));
  const original = agents.executable;
  try {
    const fixture = fakeCli(
      dir,
      'process.stdin.resume().on("end", () => process.stdout.write(process.env.PATH));',
      "cli",
    );
    (agents as any).executable = () => fixture;
    const path = await within(
      askFork(
        { agent: "claude", provider_session_id: "c-1", cwd: dir },
        "PATH",
      ),
      30000,
      "fork PATH answer",
    );
    assert.deepEqual(
      path.split(delimiter).slice(0, 3),
      agents.toolPath("").slice(0, 3),
    );
  } finally {
    (agents as any).executable = original;
    removeTemp(dir);
  }
});
