import { test } from "node:test";
import assert from "node:assert/strict";
import fs, {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ActivityRecords, TranscriptActivity } from ".";

const claudeId = "11111111-1111-4111-8111-111111111111",
  codexId = "22222222-2222-4222-8222-222222222222";

function place() {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-records-"));
  const records = () =>
    new ActivityRecords(
      join(dir, "activity"),
      join(dir, "activity-settings.json"),
    );
  const activity = (
    kept: ActivityRecords,
    history = async (_thread: string) => [] as never[],
  ) =>
    new TranscriptActivity(
      { claude: join(dir, "claude"), codex: join(dir, "codex") },
      kept,
      history,
    );
  return { dir, records, activity };
}

test("when Claude moves a conversation to a new ID, its step boards move with it and the next steps continue in the same record", () => {
  const { dir, records, activity } = place();
  try {
    const kept = records(),
      moved = "33333333-3333-4333-8333-333333333333",
      hook = (session_id: string, event: Record<string, unknown>) =>
        kept.claude({ session_id, ...event }),
      asked = (id: string) =>
        activity(kept)
          .boards({ agent: "claude", provider_session_id: id })
          .map((board) => board.question);
    hook(claudeId, { hook_event_name: "UserPromptSubmit", prompt: "첫 질문" });
    hook(claudeId, {
      hook_event_name: "PreToolUse",
      tool_use_id: "t1",
      tool_name: "Read",
      tool_input: { file_path: "/a.ts" },
    });
    hook(claudeId, {
      hook_event_name: "PostToolUse",
      tool_use_id: "t1",
      tool_response: {
        file: { content: "const a = 1", startLine: 1, totalLines: 1 },
      },
    });
    kept.move(claudeId, moved);
    hook(moved, {
      hook_event_name: "UserPromptSubmit",
      prompt: "넘어간 뒤 질문",
    });
    kept.flush();
    assert.deepEqual(asked(moved), ["첫 질문", "넘어간 뒤 질문"]);
    assert.deepEqual(asked(claudeId), []);
    assert.deepEqual(
      readdirSync(join(dir, "activity")).sort(),
      [moved + ".json", moved + ".steps.jsonl"],
      "the files carry the new ID, so deleting the conversation later removes them",
    );
    assert.deepEqual(
      activity(records())
        .boards({ agent: "claude", provider_session_id: moved })
        .map((board) => board.question),
      ["첫 질문", "넘어간 뒤 질문"],
      "and they are read back under the new ID after a restart",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Claude hook events become a step board that survives a restart", () => {
  const { dir, records, activity } = place();
  try {
    const kept = records();
    const hook = (event: Record<string, unknown>) =>
      kept.claude({ session_id: claudeId, ...event });
    hook({
      hook_event_name: "UserPromptSubmit",
      prompt: "로그인 버그 고쳐 줘",
      effort: "high",
    });
    hook({
      hook_event_name: "PreToolUse",
      tool_use_id: "t1",
      tool_name: "Read",
      tool_input: { file_path: "/a.ts" },
    });
    hook({
      hook_event_name: "PostToolUse",
      tool_use_id: "t1",
      tool_response: {
        file: { content: "const a = 1", startLine: 1, totalLines: 1 },
      },
    });
    hook({
      hook_event_name: "PreToolUse",
      tool_use_id: "t2",
      tool_name: "Bash",
      tool_input: { command: "npm test", description: "테스트" },
    });
    hook({
      hook_event_name: "PostToolUseFailure",
      tool_use_id: "t2",
      error: "1 failed",
    });
    hook({
      hook_event_name: "PreToolUse",
      tool_use_id: "t3",
      tool_name: "Agent",
      tool_input: { description: "찾기" },
    });
    hook({
      hook_event_name: "SubagentStart",
      agent_id: "a1",
      agent_type: "Explore",
    });
    hook({
      hook_event_name: "PreToolUse",
      agent_id: "a1",
      tool_use_id: "t4",
      tool_name: "Grep",
      tool_input: { pattern: "login" },
    });
    hook({
      hook_event_name: "SubagentStop",
      agent_id: "a1",
      last_assistant_message: "찾았다",
    });
    hook({
      hook_event_name: "PostToolUse",
      tool_use_id: "t3",
      tool_response: {
        agentId: "a1",
        content: [{ type: "text", text: "찾았다" }],
      },
    });
    hook({ hook_event_name: "Stop", last_assistant_message: "고쳤습니다" });
    kept.flush();

    const session = { agent: "claude", provider_session_id: claudeId };
    for (const source of [activity(kept), activity(records())]) {
      const [board] = source.boards(session);
      assert.equal(board.question, "로그인 버그 고쳐 줘");
      assert.equal(board.answer, "고쳤습니다");
      assert.deepEqual(
        board.steps.map((s) => [s.kind, s.title, s.ok]),
        [
          ["read", "/a.ts", true],
          ["command", "npm test", false],
          ["agent", "Agent", true],
        ],
      );
      assert.equal(source.detail(session, "t1")?.text, "const a = 1");
      assert.equal(source.detail(session, "t2")?.text, "1 failed");
      assert.equal(source.effort(session), "high");
      assert.equal(board.steps[2].agent?.state, "done");
      assert.deepEqual(
        [
          source.boards(session, "a1")[0].question,
          ...source.boards(session, "a1")[0].steps.map((s) => s.title),
        ],
        ["찾기", "login"],
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("named subagents started together each open their own step board, with the model and effort Claude recorded for them", () => {
  const { dir, records, activity } = place();
  try {
    const kept = records(),
      session = { agent: "claude", provider_session_id: claudeId },
      map = "afixtures-map-1111",
      names = "afixtures-names-2222";
    const hook = (event: Record<string, unknown>) =>
      kept.claude({ session_id: claudeId, ...event });
    hook({ hook_event_name: "UserPromptSubmit", prompt: "둘 다 만들어 줘" });
    for (const [id, name] of [
      ["t1", "fixtures-map"],
      ["t2", "fixtures-names"],
    ])
      hook({
        hook_event_name: "PreToolUse",
        tool_use_id: id,
        tool_name: "Agent",
        tool_input: { name, description: "만들기 " + name },
      });
    hook({
      hook_event_name: "SubagentStart",
      agent_id: names,
      agent_type: "fixtures-names",
    });
    hook({
      hook_event_name: "SubagentStart",
      agent_id: map,
      agent_type: "fixtures-map",
    });
    const folder = join(dir, "claude", "project", claudeId, "subagents");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(dir, "claude", "project", claudeId + ".jsonl"), "");
    writeFileSync(
      join(folder, `agent-${map}.meta.json`),
      JSON.stringify({ model: "claude-fable-5-2" }),
    );
    writeFileSync(
      join(folder, `agent-${map}.jsonl`),
      JSON.stringify({ type: "user", effort: "high" }) + "\n",
    );
    const [board] = activity(kept).boards(session, null, 0);
    assert.deepEqual(
      board.steps.map((s) => [s.note, s.agent?.id]),
      [
        ["fixtures-map · 만들기 fixtures-map", map],
        ["fixtures-names · 만들기 fixtures-names", names],
      ],
    );
    assert.deepEqual(
      [board.steps[0].agent?.model, board.steps[0].agent?.effort],
      ["Fable 5.2", "high"],
    );
    assert.equal(
      activity(kept).boards(session, names)[0].question,
      "fixtures-names · 만들기 fixtures-names",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an agent's own step board starts with the instruction it was given, also when its spawn call ended before the agent started", () => {
  const { dir, records, activity } = place();
  try {
    const kept = records(),
      session = { agent: "claude", provider_session_id: claudeId },
      mate = "afixtures-ime-3333";
    const hook = (event: Record<string, unknown>) =>
      kept.claude({ session_id: claudeId, ...event });
    hook({ hook_event_name: "UserPromptSubmit", prompt: "조사해 줘" });
    hook({
      hook_event_name: "PreToolUse",
      tool_use_id: "t1",
      tool_name: "Agent",
      tool_input: {
        name: "fixtures-ime",
        description: "Mine the IME fixes",
        prompt: "Read-only research\nList the IME fixes",
      },
    });
    hook({
      hook_event_name: "PostToolUse",
      tool_use_id: "t1",
      tool_name: "Agent",
      tool_response: { agentId: mate, status: "teammate_spawned" },
    });
    hook({
      hook_event_name: "SubagentStart",
      agent_id: mate,
      agent_type: "fixtures-ime",
    });
    assert.equal(
      activity(kept).boards(session, mate)[0].question,
      "Read-only research\nList the IME fixes",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a step record whose last line was cut off while being written still opens, without that step's detail", () => {
  const { dir, records, activity } = place();
  try {
    const kept = records(),
      session = { agent: "claude", provider_session_id: claudeId };
    const hook = (event: Record<string, unknown>) =>
      kept.claude({ session_id: claudeId, ...event });
    hook({ hook_event_name: "UserPromptSubmit", prompt: "a.ts 읽어 줘" });
    for (const id of ["t1", "t2"]) {
      hook({
        hook_event_name: "PreToolUse",
        tool_use_id: id,
        tool_name: "Read",
        tool_input: { file_path: "/a.ts" },
      });
      hook({
        hook_event_name: "PostToolUse",
        tool_use_id: id,
        tool_response: {
          file: { content: "const a = 1", startLine: 1, totalLines: 1 },
        },
      });
    }
    kept.flush();
    const file = join(dir, "activity", claudeId + ".steps.jsonl"),
      whole = readFileSync(file, "utf8");
    writeFileSync(file, whole.slice(0, whole.length - 20));
    const again = activity(records());
    assert.equal(again.boards(session)[0].steps.length, 2);
    assert.equal(again.detail(session, "t1")?.text, "const a = 1");
    assert.equal(again.detail(session, "t2"), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a message cancelled right after sending stops showing as thinking, while a question with steps keeps going", () => {
  const { dir, records, activity } = place();
  try {
    const kept = records(),
      session = { agent: "claude", provider_session_id: claudeId };
    const hook = (event: Record<string, unknown>) =>
      kept.claude({ session_id: claudeId, ...event });
    hook({ hook_event_name: "UserPromptSubmit", prompt: "잘못 보낸 말" });
    assert.equal(activity(kept).summary(session)?.state, "working");
    kept.idle(claudeId);
    assert.equal(activity(kept).summary(session)?.state, "waiting");
    assert.equal(activity(kept).boards(session)[0].answer, null);

    hook({ hook_event_name: "UserPromptSubmit", prompt: "올려 줘" });
    hook({
      hook_event_name: "PreToolUse",
      tool_use_id: "t1",
      tool_name: "Bash",
      tool_input: { command: "git push" },
    });
    kept.idle(claudeId);
    assert.equal(activity(kept).summary(session)?.state, "working");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a command blocked before it ran stops showing as running once Claude answers, also in a record saved while it still showed as running", () => {
  const { dir, records, activity } = place();
  try {
    const kept = records(),
      session = { agent: "claude", provider_session_id: claudeId },
      saved = "33333333-3333-4333-8333-333333333333";
    const hook = (event: Record<string, unknown>) =>
      kept.claude({ session_id: claudeId, ...event });
    hook({ hook_event_name: "UserPromptSubmit", prompt: "올려 줘" });
    hook({
      hook_event_name: "PreToolUse",
      tool_use_id: "t1",
      tool_name: "Bash",
      tool_input: { command: "git push" },
    });
    assert.equal(activity(kept).summary(session)?.state, "working");
    hook({ hook_event_name: "Stop", last_assistant_message: "막혔습니다" });
    assert.equal(activity(kept).summary(session)?.state, "waiting");
    assert.equal(activity(kept).boards(session)[0].steps[0].ok, false);

    writeFileSync(
      join(dir, "activity", saved + ".json"),
      JSON.stringify({
        boards: [
          {
            question: "올려 줘",
            asked: 1,
            answered: 3,
            answer: "막혔습니다",
            steps: [
              {
                id: "t1",
                kind: "command",
                title: "git push",
                note: null,
                path: null,
                started: 2,
                ended: null,
                ok: null,
              },
            ],
          },
        ],
        effort: null,
        subagent: null,
        busy: false,
        agents: [],
      }),
    );
    const loaded = activity(records()),
      old = { agent: "claude", provider_session_id: saved };
    assert.equal(loaded.summary(old)?.state, "waiting");
    assert.deepEqual(
      loaded.boards(old)[0].steps.map((s) => [s.ended, s.ok]),
      [[3, false]],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a conversation the person stopped with Esc shows as their turn, because Claude's own transcript says how the open step and the turn ended", () => {
  const { dir, records, activity } = place();
  try {
    const kept = records(),
      session = { agent: "claude", provider_session_id: claudeId },
      now = Date.now();
    const hook = (event: Record<string, unknown>) =>
      kept.claude({ session_id: claudeId, ...event });
    hook({ hook_event_name: "UserPromptSubmit", prompt: "오래 걸리는 일" });
    hook({
      hook_event_name: "PreToolUse",
      tool_use_id: "t1",
      tool_name: "Bash",
      tool_input: { command: "sleep 600" },
    });
    const source = activity(kept);
    assert.equal(source.summary(session)?.state, "working");
    const at = (ms: number) => new Date(now + ms).toISOString(),
      lines = [
        {
          type: "user",
          timestamp: at(-1000),
          message: { content: "오래 걸리는 일" },
        },
        {
          type: "assistant",
          timestamp: at(0),
          message: {
            content: [
              {
                type: "tool_use",
                id: "t1",
                name: "Bash",
                input: { command: "sleep 600" },
              },
            ],
          },
        },
        {
          type: "user",
          timestamp: at(2000),
          message: {
            content: [
              {
                type: "tool_result",
                tool_use_id: "t1",
                is_error: true,
                content: "The user doesn't want to proceed",
              },
            ],
          },
        },
        {
          type: "user",
          timestamp: at(2000),
          message: {
            content: [
              {
                type: "text",
                text: "[Request interrupted by user for tool use]",
              },
            ],
          },
        },
      ];
    mkdirSync(join(dir, "claude", "project"), { recursive: true });
    writeFileSync(
      join(dir, "claude", "project", claudeId + ".jsonl"),
      lines.map((line) => JSON.stringify(line)).join("\n") + "\n",
    );
    assert.equal(activity(kept).summary(session)?.state, "waiting");
    assert.deepEqual(
      activity(kept)
        .boards(session)[0]
        .steps.map((s) => s.ok),
      [false],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a conversation whose transcript was removed stops being read instead of failing the listing", () => {
  const { dir, records, activity } = place();
  try {
    const kept = records(),
      session = { agent: "claude", provider_session_id: claudeId },
      other = {
        agent: "claude",
        provider_session_id: "33333333-3333-4333-8333-333333333333",
      },
      write = (id: string) =>
        writeFileSync(
          join(dir, "claude", "project", id + ".jsonl"),
          JSON.stringify({
            type: "user",
            timestamp: new Date().toISOString(),
            message: { content: "질문" },
          }) + "\n",
        );
    kept.claude({
      session_id: claudeId,
      hook_event_name: "UserPromptSubmit",
      prompt: "질문",
    });
    mkdirSync(join(dir, "claude", "project"), { recursive: true });
    write(claudeId);
    write(other.provider_session_id);
    const source = activity(kept);
    assert.equal(source.summary(session)?.state, "working");
    assert.equal(source.boards(other).length, 1);
    rmSync(join(dir, "claude", "project"), { recursive: true });
    assert.equal(source.summary(session)?.state, "working");
    assert.deepEqual(source.boards(other), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a conversation whose turn ended on a usage limit shows as the person's turn instead of thinking", () => {
  const { dir, records, activity } = place();
  try {
    const kept = records(),
      session = { agent: "claude", provider_session_id: claudeId },
      at = (ms: number) => new Date(Date.now() + ms).toISOString();
    kept.claude({
      session_id: claudeId,
      hook_event_name: "UserPromptSubmit",
      prompt: "이어서 해 줘",
    });
    assert.equal(activity(kept).summary(session)?.state, "working");
    mkdirSync(join(dir, "claude", "project"), { recursive: true });
    writeFileSync(
      join(dir, "claude", "project", claudeId + ".jsonl"),
      [
        {
          type: "user",
          timestamp: at(-1000),
          message: { content: "이어서 해 줘" },
        },
        {
          type: "assistant",
          timestamp: at(0),
          isApiErrorMessage: true,
          error: "rate_limit",
          message: {
            model: "<synthetic>",
            stop_reason: "stop_sequence",
            content: [
              { type: "text", text: "You've reached your Fable limit." },
            ],
          },
        },
      ]
        .map((line) => JSON.stringify(line))
        .join("\n") + "\n",
    );
    assert.equal(activity(kept).summary(session)?.state, "waiting");
    assert.equal(
      activity(kept).boards(session)[0].answer,
      "You've reached your Fable limit.",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Codex notifications keep exact times and old turns are read once from Codex", async () => {
  const { dir, records, activity } = place();
  try {
    const kept = records();
    const notice = (method: string, params: Record<string, unknown>) =>
      kept.codex({ method, params: { threadId: codexId, ...params } });
    const command = {
      type: "commandExecution",
      id: "c1",
      command: "cat a.ts",
      commandActions: [
        { type: "read", command: "cat a.ts", name: "a.ts", path: "a.ts" },
      ],
      cwd: "/",
      status: "completed",
      exitCode: 0,
      aggregatedOutput: "const a = 1",
    };
    notice("turn/started", { turn: { id: "u1" } });
    notice("item/completed", {
      turnId: "u1",
      completedAtMs: 1000_000,
      item: {
        type: "userMessage",
        id: "m1",
        content: [{ type: "text", text: "a.ts 읽어 줘" }],
      },
    });
    notice("item/started", {
      turnId: "u1",
      startedAtMs: 1001_000,
      item: { ...command, status: "inProgress" },
    });
    notice("item/completed", {
      turnId: "u1",
      completedAtMs: 1002_500,
      item: command,
    });
    notice("item/completed", {
      turnId: "u1",
      completedAtMs: 1003_000,
      item: { type: "agentMessage", id: "m2", text: "읽었습니다" },
    });
    notice("turn/completed", { turn: { id: "u1", completedAt: 1004 } });
    const session = { agent: "codex", provider_session_id: codexId };
    const [board] = activity(kept).boards(session);
    assert.equal(board.codexFormat, "app-server");
    assert.deepEqual(
      [board.question, board.asked, board.answer, board.answered],
      ["a.ts 읽어 줘", 1000, "읽었습니다", 1004],
    );
    assert.deepEqual(
      board.steps.map((s) => [s.kind, s.title, s.started, s.ended, s.ok]),
      [["read", "a.ts", 1001, 1002.5, true]],
    );

    const old = "33333333-3333-4333-8333-333333333333";
    let asked = 0;
    const source = activity(kept, async (thread: string) => {
      asked++;
      assert.equal(thread, old);
      return [
        {
          id: "u0",
          startedAt: 500,
          completedAt: 510,
          items: [
            {
              type: "userMessage",
              id: "m0",
              content: [{ type: "text", text: "옛 질문" }],
            },
            { ...command, id: "c0", durationMs: 2000 },
            {
              type: "fileChange",
              id: "f0",
              status: "completed",
              changes: [{ path: "b.ts", kind: { type: "update" }, diff: "+b" }],
            },
            { type: "agentMessage", id: "m9", text: "옛 답" },
          ],
        },
      ] as never[];
    });
    const past = { agent: "codex", provider_session_id: old };
    assert.deepEqual(source.boards(past), []);
    await new Promise((resolve) => setImmediate(resolve));
    const [first] = source.boards(past);
    assert.deepEqual(
      [
        first.question,
        first.answer,
        first.steps.map((s) => [s.title, s.started, s.ended]),
      ],
      [
        "옛 질문",
        "옛 답",
        [
          ["a.ts", 500, 502],
          ["b.ts", 502, 502],
        ],
      ],
    );
    assert.equal(first.codexFormat, "app-server");
    assert.equal(source.detail(past, "f0:0")?.text, "+b");
    source.boards(past);
    assert.equal(asked, 1);
    kept.flush();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a Codex agent spawned through the app server keeps the prompt it was given", () => {
  const { dir, records, activity } = place();
  try {
    const kept = records();
    kept.codex({
      method: "item/completed",
      params: {
        threadId: codexId,
        completedAtMs: 1000_000,
        item: {
          type: "collabAgentToolCall",
          id: "a1",
          prompt: "Look at a.ts\nThen b.ts",
          receiverThreadIds: ["44444444-4444-4444-8444-444444444444"],
          status: "completed",
        },
      },
    });
    const [board] = activity(kept).boards({
      agent: "codex",
      provider_session_id: codexId,
    });
    assert.deepEqual(
      board.steps.map((s) => [s.kind, s.title, s.prompt]),
      [["agent", "Look at a.ts", "Look at a.ts\nThen b.ts"]],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("step boards are kept for the chosen days, forever, or not recorded at all", () => {
  const { dir, records } = place();
  try {
    const kept = records();
    assert.deepEqual(kept.settings(), { days: 30, capture: true });
    kept.claude({
      session_id: claudeId,
      hook_event_name: "UserPromptSubmit",
      prompt: "질문",
    });
    kept.flush();
    const files = join(dir, "activity"),
      old = new Date(Date.now() - 40 * 86400000);
    for (const name of readdirSync(files))
      utimesSync(join(files, name), old, old);
    kept.configure({ days: null, capture: true });
    assert.equal(readdirSync(files).length, 1);
    kept.configure({ days: 31, capture: true });
    assert.deepEqual(readdirSync(files), []);
    assert.equal(kept.get(claudeId), null);
    assert.throws(() => kept.configure({ days: 0, capture: true }), /1일 이상/);

    kept.configure({ days: 90, capture: false });
    assert.deepEqual(records().settings(), { days: 90, capture: false });
    kept.claude({
      session_id: claudeId,
      hook_event_name: "UserPromptSubmit",
      prompt: "기록 안 됨",
    });
    kept.flush();
    assert.equal(kept.get(claudeId), null);
    assert.deepEqual(readdirSync(files), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a step board removed for its age before it was saved is not saved again", () => {
  const { dir, records } = place();
  try {
    const kept = records(),
      files = join(dir, "activity"),
      old = new Date(Date.now() - 40 * 86400000),
      hook = (prompt: string) =>
        kept.claude({
          session_id: claudeId,
          hook_event_name: "UserPromptSubmit",
          prompt,
        });
    hook("질문");
    kept.flush();
    for (const name of readdirSync(files))
      utimesSync(join(files, name), old, old);
    hook("저장 전");
    kept.prune();
    kept.flush();
    assert.deepEqual(readdirSync(files), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the step boards of a deleted conversation are removed with their agents' and not saved again, while a conversation whose ID only starts the same stays", () => {
  const { dir, records } = place();
  try {
    const kept = records(),
      files = join(dir, "activity"),
      other = claudeId + "0",
      hook = (session_id: string, prompt: string) =>
        kept.claude({
          session_id,
          hook_event_name: "UserPromptSubmit",
          prompt,
        });
    hook(claudeId, "질문");
    hook(other, "다른 대화");
    kept.flush();
    writeFileSync(
      join(files, encodeURIComponent(claudeId + "/agent") + ".steps.jsonl"),
      "",
    );
    hook(claudeId, "저장 전");
    kept.forget(claudeId);
    kept.flush();
    assert.deepEqual(readdirSync(files), [other + ".json"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a conversation's step boards follow its new ID, and once it is deleted they go with its Codex subagents' and do not come back from a Codex read still on its way", async () => {
  const { dir, records, activity } = place();
  try {
    const kept = records(),
      files = join(dir, "activity"),
      moved = "33333333-3333-4333-8333-333333333333",
      tick = () => new Promise((resolve) => setImmediate(resolve));
    let answer = (_turns: never[]) => {};
    const source = activity(
      kept,
      () => new Promise<never[]>((resolve) => (answer = resolve)),
    );
    kept.claude({
      session_id: claudeId,
      hook_event_name: "UserPromptSubmit",
      prompt: "질문",
    });
    source.moved(claudeId, moved);
    assert.deepEqual(readdirSync(files), [moved + ".json"]);
    source.forget(moved);
    const child = "44444444-4444-4444-8444-444444444444",
      past = "55555555-5555-4555-8555-555555555555",
      notice = (threadId: string, item: Record<string, unknown>) =>
        kept.codex({
          method: "item/completed",
          params: { threadId, completedAtMs: 1000_000, item },
        });
    notice(codexId, {
      type: "collabAgentToolCall",
      id: "a1",
      prompt: "살펴봐",
      receiverThreadIds: [child],
      status: "completed",
    });
    notice(child, {
      type: "userMessage",
      id: "m1",
      content: [{ type: "text", text: "살펴봐" }],
    });
    kept.flush();
    assert.deepEqual(readdirSync(files).sort(), [
      codexId + ".json",
      codexId + ".steps.jsonl",
      child + ".json",
    ]);
    source.forget(codexId);
    source.boards({ agent: "codex", provider_session_id: past });
    await tick();
    source.forget(past);
    answer([
      {
        id: "u0",
        startedAt: 500,
        completedAt: 510,
        items: [
          {
            type: "userMessage",
            id: "m0",
            content: [{ type: "text", text: "옛 질문" }],
          },
        ],
      },
    ] as never[]);
    await tick();
    kept.flush();
    assert.deepEqual(readdirSync(files), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a sub-agent hand-back, task notice or message from another conversation that reaches Claude's prompt hook is not the person's question, and an agent it reports as killed stays stopped after a restart", () => {
  const { dir, records, activity } = place();
  try {
    const kept = records();
    const hook = (event: Record<string, unknown>) =>
      kept.claude({ session_id: claudeId, ...event });
    const session = { agent: "claude", provider_session_id: claudeId };
    hook({
      hook_event_name: "UserPromptSubmit",
      prompt: "빈 문자열의 길이를 물어봐 주세요",
    });
    hook({
      hook_event_name: "PreToolUse",
      tool_use_id: "t1",
      tool_name: "Agent",
      tool_input: { description: "길이 묻기" },
    });
    hook({
      hook_event_name: "SubagentStart",
      agent_id: "a1",
      agent_type: "general-purpose",
    });
    hook({
      hook_event_name: "PostToolUse",
      tool_use_id: "t1",
      tool_response: { isAsync: true, agentId: "a1" },
    });
    hook({ hook_event_name: "Stop", last_assistant_message: "물어봤어요" });
    hook({
      hook_event_name: "UserPromptSubmit",
      prompt:
        '<agent-message from="a1">\n[Subagent hand-back] 0입니다\n</agent-message>',
    });
    assert.equal(activity(kept).summary(session)!.state, "working");
    hook({ hook_event_name: "Stop", last_assistant_message: "길이는 0입니다" });
    hook({
      hook_event_name: "UserPromptSubmit",
      prompt:
        "<task-notification>\n<task-id>a1</task-id>\n<status>killed</status>\n</task-notification>",
    });
    hook({
      hook_event_name: "UserPromptSubmit",
      prompt:
        '<cross-session-message from="uds:/tmp/b.sock" from-name="다른 대화">\n시험을 마쳤습니다\n</cross-session-message>',
    });
    hook({ hook_event_name: "Stop", last_assistant_message: "끝났어요" });
    kept.flush();
    for (const source of [activity(kept), activity(records())]) {
      const boards = source.boards(session);
      assert.deepEqual(
        boards.map((b) => [b.question, b.answer]),
        [["빈 문자열의 길이를 물어봐 주세요", "끝났어요"]],
      );
      assert.equal(boards[0].steps[0].agent?.state, "stopped");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("while an AI keeps working, its whole record is written at most once in ten seconds, and quitting keeps the rest", (t) => {
  const { dir, records } = place();
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
  try {
    const kept = records(),
      ask = (prompt: string) =>
        kept.claude({
          session_id: claudeId,
          hook_event_name: "UserPromptSubmit",
          prompt,
        }),
      write = t.mock.method(fs, "renameSync");
    for (let second = 0; second < 20; second++) {
      ask("질문 " + second);
      t.mock.timers.tick(1000);
    }
    assert.ok(write.mock.callCount() >= 1 && write.mock.callCount() <= 2);
    ask("마지막 질문");
    kept.flush();
    assert.equal(
      records().get(claudeId)!.log.boards.at(-1)!.question,
      "마지막 질문",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a step board with many subagents looks for a deleted conversation file once, not once per subagent", (t) => {
  const { dir, records, activity } = place();
  try {
    mkdirSync(join(dir, "claude", "project"), { recursive: true });
    const kept = records(),
      hook = (event: Record<string, unknown>) =>
        kept.claude({ session_id: claudeId, ...event });
    hook({ hook_event_name: "UserPromptSubmit", prompt: "나눠서 해 줘" });
    for (let i = 0; i < 20; i++) {
      hook({
        hook_event_name: "PreToolUse",
        tool_use_id: "task" + i,
        tool_name: "Agent",
        tool_input: { description: "일 " + i, prompt: "일 " + i },
      });
      hook({
        hook_event_name: "SubagentStart",
        agent_id: "agent" + i,
        agent_type: "general-purpose",
      });
    }
    const listed = t.mock.method(fs, "readdirSync"),
      [board] = activity(kept).boards({
        agent: "claude",
        provider_session_id: claudeId,
      });
    assert.equal(board.steps.filter((step) => step.agent).length, 20);
    assert.equal(
      listed.mock.calls.filter((c) => c.arguments[0] === join(dir, "claude"))
        .length,
      1,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a long conversation saves only the step boards that changed, and everything is there after a restart, a move and a rewrite", () => {
  const { dir, records } = place(),
    folder = join(dir, "activity"),
    moved = "33333333-3333-4333-8333-333333333333";
  try {
    const hook = (
      kept: ActivityRecords,
      event: Record<string, unknown>,
      session_id = claudeId,
    ) => kept.claude({ session_id, ...event });
    const first = records();
    for (let i = 0; i < 300; i++)
      hook(first, {
        hook_event_name: "UserPromptSubmit",
        prompt: "질문 " + i + " " + "가".repeat(500),
      });
    hook(first, {
      hook_event_name: "PreToolUse",
      tool_use_id: "late",
      tool_name: "Read",
      tool_input: { file_path: "/a.ts" },
    });
    first.flush();
    const base = readFileSync(join(folder, claudeId + ".json"), "utf8");
    hook(first, { hook_event_name: "UserPromptSubmit", prompt: "다음 질문" });
    hook(first, {
      hook_event_name: "PostToolUse",
      tool_use_id: "late",
      tool_response: {
        file: { content: "const a = 1", startLine: 1, totalLines: 1 },
      },
    });
    first.flush();
    assert.equal(readFileSync(join(folder, claudeId + ".json"), "utf8"), base);
    const added = readFileSync(
      join(folder, claudeId + ".changes.jsonl"),
      "utf8",
    );
    assert.ok(added.length < base.length / 20);
    const now = first.get(claudeId)!.log.snapshot(),
      again = records();
    assert.deepEqual(again.get(claudeId)!.log.snapshot(), now);
    assert.equal(again.detail(claudeId, "late")?.text, "const a = 1");
    again.move(claudeId, moved);
    assert.deepEqual(records().get(moved)!.log.snapshot(), now);
    for (let i = 0; i < 12; i++) {
      hook(
        again,
        {
          hook_event_name: "UserPromptSubmit",
          prompt: i + "나".repeat(100000),
        },
        moved,
      );
      again.flush();
    }
    const files = readdirSync(folder).sort();
    assert.deepEqual(
      records().get(moved)!.log.snapshot(),
      again.get(moved)!.log.snapshot(),
    );
    assert.ok(files.every((name) => name.startsWith(moved)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("finding a conversation file and its subagents' models does not read the conversation file, however long it is", (t) => {
  const { dir, records, activity } = place();
  try {
    const kept = records(),
      session = { agent: "claude", provider_session_id: claudeId },
      main = join(dir, "claude", "project", claudeId + ".jsonl"),
      folder = join(dir, "claude", "project", claudeId, "subagents"),
      hook = (event: Record<string, unknown>) =>
        kept.claude({ session_id: claudeId, ...event });
    hook({ hook_event_name: "UserPromptSubmit", prompt: "맡겨 줘" });
    hook({
      hook_event_name: "PreToolUse",
      tool_use_id: "t1",
      tool_name: "Agent",
      tool_input: { description: "일", prompt: "일" },
    });
    hook({
      hook_event_name: "SubagentStart",
      agent_id: "a1",
      agent_type: "general-purpose",
    });
    mkdirSync(folder, { recursive: true });
    writeFileSync(main, JSON.stringify({ type: "user" }) + "\n");
    writeFileSync(
      join(folder, "agent-a1.meta.json"),
      JSON.stringify({ model: "claude-fable-5-2" }),
    );
    writeFileSync(
      join(folder, "agent-a1.jsonl"),
      JSON.stringify({ type: "user", effort: "high" }) + "\n",
    );
    const opened = t.mock.method(fs, "openSync"),
      source = activity(kept);
    assert.equal(
      source.boards(session, null, 0)[0].steps[0].agent?.model,
      "Fable 5.2",
    );
    assert.equal(source.file(session), main);
    assert.equal(
      opened.mock.calls.filter((c) => c.arguments[0] === main).length,
      0,
    );
    const moved = join(dir, "claude", "other", claudeId + ".jsonl");
    mkdirSync(join(dir, "claude", "other"));
    fs.renameSync(main, moved);
    assert.equal(source.file(session), moved);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
