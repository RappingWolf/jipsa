import { test } from "node:test";
import assert from "node:assert/strict";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TranscriptActivity } from "..";
import { workGuide } from "../../application";

const id = "6f1c2a9e-0d4b-4c41-9a51-3f5a7d2b8c10";
const session = { agent: "claude", provider_session_id: id, created: 0 };
const at = (s: number) =>
  new Date(Date.UTC(2026, 9, 14, 3, 0, s)).toISOString();
const line = (entry: object) => JSON.stringify(entry) + "\n";
const user = (s: number, content: unknown, extra = {}) =>
  line({
    type: "user",
    timestamp: at(s),
    message: { role: "user", content },
    ...extra,
  });
const tool = (s: number, use: string, name: string, input: object) =>
  line({
    type: "assistant",
    timestamp: at(s),
    message: {
      role: "assistant",
      stop_reason: "tool_use",
      content: [{ type: "tool_use", id: use, name, input }],
    },
  });
const result = (
  s: number,
  use: string,
  isError: boolean,
  toolUseResult: object,
) =>
  line({
    type: "user",
    timestamp: at(s),
    message: {
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: use,
          is_error: isError,
          content: "done",
        },
      ],
    },
    toolUseResult,
  });
const answer = (s: number, text: string) =>
  line({
    type: "assistant",
    timestamp: at(s),
    message: {
      role: "assistant",
      stop_reason: "end_turn",
      content: [{ type: "text", text }],
    },
  });

function transcript() {
  const root = mkdtempSync(join(tmpdir(), "activity-claude-"));
  const dir = join(root, "projects", "-Users-me-project");
  mkdirSync(dir, { recursive: true });
  return {
    root,
    file: join(dir, id + ".jsonl"),
    activity: new TranscriptActivity({
      claude: join(root, "projects"),
      codex: join(root, "none"),
    }),
  };
}

test("each question becomes a board of timed steps, ignoring shell input, meta and sidechain lines", () => {
  const { root, file, activity } = transcript();
  writeFileSync(
    file,
    user(0, "터미널이 위로 올라가요") +
      user(1, "<bash-input>ls</bash-input>") +
      user(1, "안내문", { isMeta: true }) +
      tool(2, "side", "Read", { file_path: "/p/side.js" }).replace(
        '"type":"assistant"',
        '"type":"assistant","isSidechain":true',
      ) +
      tool(3, "read", "Read", { file_path: "/p/scroll.js" }) +
      result(4, "read", false, {
        type: "text",
        file: {
          filePath: "/p/scroll.js",
          content: "a\nb",
          startLine: 1,
          numLines: 2,
          totalLines: 29,
        },
      }) +
      tool(10, "test", "Bash", { command: "npm test" }) +
      result(24, "test", true, {
        stdout: "1 failed",
        stderr: "",
        interrupted: false,
      }) +
      answer(30, "고쳤어요") +
      user(90, "커밋해 주세요"),
  );
  const boards = activity.boards(session);
  assert.deepEqual(
    boards.map((b) => [
      b.question,
      b.asked % 3600,
      b.answered && b.answered % 3600,
      b.answer,
    ]),
    [
      ["터미널이 위로 올라가요", 0, 30, "고쳤어요"],
      ["커밋해 주세요", 90, null, null],
    ],
  );
  assert.deepEqual(
    boards[0].steps.map((s) => [
      s.kind,
      s.title,
      s.path,
      s.ended! - s.started,
      s.ok,
    ]),
    [
      ["read", "/p/scroll.js", "/p/scroll.js", 1, true],
      ["command", "npm test", null, 14, false],
    ],
  );
  assert.deepEqual(activity.detail(session, "read"), {
    text: "a\nb",
    start: 1,
    total: 29,
    truncated: false,
  });
  assert.deepEqual(activity.detail(session, "test"), {
    text: "1 failed",
    start: null,
    total: null,
    truncated: false,
  });
  rmSync(root, { recursive: true });
});

test("status is working while a tool has no result and waiting after the answer", () => {
  const { root, file, activity } = transcript();
  writeFileSync(
    file,
    user(0, "테스트 돌려 주세요") +
      tool(5, "run", "Bash", { command: "npm test" }),
  );
  assert.deepEqual(activity.summary(session), {
    state: "working",
    step: {
      id: "run",
      kind: "command",
      title: "npm test",
      note: null,
      path: null,
      started: Date.UTC(2026, 9, 14, 3, 0, 5) / 1000,
      ended: null,
      ok: null,
    },
    since: Date.UTC(2026, 9, 14, 3, 0, 5) / 1000,
  });
  appendFileSync(
    file,
    result(9, "run", false, { stdout: "ok", stderr: "" }) +
      answer(11, "통과했어요"),
  );
  assert.deepEqual(activity.summary(session), {
    state: "waiting",
    step: null,
    since: Date.UTC(2026, 9, 14, 3, 0, 11) / 1000,
  });
  rmSync(root, { recursive: true });
});

test("a question left unanswered before the CLI started again is the person's turn, not working", () => {
  const { root, file, activity } = transcript();
  const second = (s: number) => Date.UTC(2026, 9, 14, 3, 0, s) / 1000;
  writeFileSync(
    file,
    user(0, "앱을 띄워 주세요") +
      answer(3, "띄웠어요") +
      user(9, "다시 띄워 주세요"),
  );
  assert.equal(activity.summary(session, second(0))!.state, "working");
  assert.deepEqual(activity.summary(session, second(60)), {
    state: "waiting",
    step: null,
    since: second(9),
  });
  rmSync(root, { recursive: true });
});

test("the last effort of the main conversation is kept for resuming", () => {
  const { root, file, activity } = transcript();
  const said = (s: number, effort: unknown, extra = {}) =>
    line({
      type: "assistant",
      timestamp: at(s),
      effort,
      message: {
        role: "assistant",
        stop_reason: "end_turn",
        content: [{ type: "text", text: "ok" }],
      },
      ...extra,
    });
  writeFileSync(file, user(0, "질문") + said(1, "medium"));
  assert.equal(activity.effort(session), "medium");
  appendFileSync(
    file,
    said(2, "max") +
      said(3, "low", { isSidechain: true }) +
      said(4, undefined) +
      said(5, "max --model x"),
  );
  assert.equal(activity.effort(session), "max");
  rmSync(root, { recursive: true });
});

test("a transcript that Claude continued in a new file names the conversation it continues in", () => {
  const { root, file, activity } = transcript();
  const continued = (s: number, next: string) =>
    line({
      type: "continued-in",
      timestamp: at(s),
      sessionId: id,
      continuedInSessionId: next,
    });
  writeFileSync(file, user(0, "질문") + continued(1, "../x"));
  assert.equal(activity.continued(session), null);
  appendFileSync(file, continued(2, "eb9d5654-0ba1-44e3-a40d-c1cd60286ff7"));
  assert.equal(
    activity.continued(session),
    "eb9d5654-0ba1-44e3-a40d-c1cd60286ff7",
  );
  appendFileSync(file, user(3, "옛 화면에서 다시 물음"));
  assert.equal(
    activity.continued(session),
    null,
    "a message written after the pointer means the old conversation went on by itself",
  );
  rmSync(root, { recursive: true });
});

test("lines appended across reads are parsed once, including a line split mid-write", () => {
  const { root, file, activity } = transcript();
  const edit = tool(3, "edit", "Edit", {
    file_path: "/p/a.js",
    old_string: "a",
    new_string: "b",
  });
  writeFileSync(file, user(0, "고쳐 주세요") + edit.slice(0, 40));
  assert.equal(activity.boards(session)[0].steps.length, 0);
  appendFileSync(
    file,
    edit.slice(40) +
      result(5, "edit", false, {
        filePath: "/p/a.js",
        structuredPatch: [
          {
            oldStart: 3,
            oldLines: 1,
            newStart: 3,
            newLines: 1,
            lines: ["-a", "+b"],
          },
        ],
      }),
  );
  const steps = activity.boards(session)[0].steps;
  assert.deepEqual(
    steps.map((s) => [s.id, s.ok]),
    [["edit", true]],
  );
  assert.equal(
    activity.detail(session, "edit")!.text,
    "@@ -3,1 +3,1 @@\n-a\n+b",
  );
  rmSync(root, { recursive: true });
});

test("a delegated agent links to its own transcript and is working, done or stopped", () => {
  const { root, file, activity } = transcript();
  const dir = join(file.slice(0, -".jsonl".length), "subagents"),
    own = join(dir, "agent-a1.jsonl"),
    side = (text: string) => text.replace(/^\{/gm, '{"isSidechain":true,'),
    start = Date.UTC(2026, 9, 14, 3, 0, 0) / 1000;
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    file,
    user(0, "나눠서 해 주세요") +
      tool(1, "spawn", "Agent", {
        description: "말판 고치기",
        prompt: "말판을 고쳐라",
        subagent_type: "general-purpose",
      }) +
      result(2, "spawn", false, { isAsync: true, agentId: "a1" }),
  );
  writeFileSync(
    join(dir, "agent-a1.meta.json"),
    JSON.stringify({ toolUseId: "spawn" }),
  );
  writeFileSync(
    own,
    side(
      user(1, "말판을 고쳐라") +
        tool(3, "read", "Read", { file_path: "/p/view.js" }) +
        result(5, "read", false, {
          file: { content: "x", startLine: 1, totalLines: 1 },
        }),
    ),
  );
  const step = (alive: number | null) =>
    activity.boards(session, null, alive)[0].steps[0];
  assert.deepEqual(
    [step(start).kind, step(start).note, step(start).agent],
    [
      "agent",
      "말판 고치기",
      {
        id: "a1",
        state: "working",
        started: start + 1,
        ended: null,
        steps: 1,
        last: start + 5,
      },
    ],
  );
  assert.equal(activity.summary(session, start)!.agents?.length, 1);
  assert.equal(step(start + 60).agent!.state, "stopped");
  assert.equal(step(null).agent!.state, "stopped");
  assert.equal(activity.summary(session, start + 60)!.agents, undefined);
  appendFileSync(
    own,
    side(tool(9, "back", "SubagentHandback", { message: "고쳤습니다" })),
  );
  assert.deepEqual(step(start).agent, {
    id: "a1",
    state: "done",
    started: start + 1,
    ended: start + 9,
    steps: 1,
    last: start + 5,
  });
  assert.deepEqual(
    activity
      .boards(session, "a1")
      .map((b) => [b.question, b.answer, b.steps.length]),
    [["말판을 고쳐라", "고쳤습니다", 1]],
  );
  assert.equal(activity.detail(session, "read", "a1")!.text, "x");
  assert.deepEqual(activity.boards(session, "../a1"), []);
  assert.equal(activity.agent(session, "a2"), null);
  appendFileSync(
    file,
    tool(20, "named", "Agent", {
      description: "기획 대조",
      prompt: "기획과 구현을 대조하라",
      name: "north-star-review",
    }) +
      result(21, "named", false, {
        status: "teammate_spawned",
        agentId: "anorth-star-review-96b7",
      }),
  );
  writeFileSync(
    join(dir, "agent-anorth-star-review-96b7.meta.json"),
    JSON.stringify({
      agentType: "north-star-review",
      name: "north-star-review",
    }),
  );
  writeFileSync(
    join(dir, "agent-anorth-star-review-96b7.jsonl"),
    side(
      user(
        22,
        '<teammate-message teammate_id="team-lead" summary="기획 대조">\n기획과 구현을 대조하라\n</teammate-message>',
      ) +
        tool(30, "back2", "SubagentHandback", {
          message: "부분적으로 기획대로",
        }),
    ),
  );
  const named = activity
    .boards(session, null, start)
    .flatMap((b) => b.steps)
    .find((s) => s.id === "named")!;
  assert.deepEqual(named.agent, {
    id: "anorth-star-review-96b7",
    state: "done",
    started: start + 22,
    ended: start + 30,
    steps: 0,
    last: start + 22,
  });
  assert.deepEqual(
    activity
      .boards(session, "anorth-star-review-96b7")
      .map((b) => [b.question, b.answer]),
    [["기획과 구현을 대조하라", "부분적으로 기획대로"]],
  );
  rmSync(root, { recursive: true });
});

test("a delegated step keeps the name the agent was spawned with, its description and the prompt it was given", () => {
  const { root, file, activity } = transcript();
  writeFileSync(
    file,
    user(0, "나눠서 해 주세요") +
      tool(1, "named", "Agent", {
        name: "fixtures-a",
        description: "Find the gaps",
        prompt: "Read a.ts\nList the gaps",
      }) +
      tool(2, "plain", "Agent", { description: "Check b.ts" }) +
      tool(3, "read", "Read", { file_path: "/p/a.ts" }),
  );
  assert.deepEqual(
    activity
      .boards(session)[0]
      .steps.map((s) => [s.note, s.assignee, s.prompt]),
    [
      ["fixtures-a · Find the gaps", "fixtures-a", "Read a.ts\nList the gaps"],
      ["Check b.ts", null, null],
      [null, undefined, undefined],
    ],
  );
  rmSync(root, { recursive: true });
});

test("a conversation lists the agents of its latest question and the ones still working, as the name they were spawned with and their description", () => {
  const { root, file, activity } = transcript();
  const dir = join(file.slice(0, -".jsonl".length), "subagents"),
    side = (text: string) => text.replace(/^\{/gm, '{"isSidechain":true,'),
    start = Date.UTC(2026, 9, 14, 3, 0, 0) / 1000;
  mkdirSync(dir, { recursive: true });
  const spawn = (
    s: number,
    use: string,
    agent: string,
    description: string,
    name?: string,
  ) => {
    writeFileSync(
      join(dir, `agent-${agent}.meta.json`),
      JSON.stringify({ toolUseId: use }),
    );
    writeFileSync(
      join(dir, `agent-${agent}.jsonl`),
      side(user(s, description)),
    );
    return (
      tool(s, use, "Agent", { description, prompt: description, name }) +
      result(s + 1, use, false, { isAsync: true, agentId: agent })
    );
  };
  writeFileSync(
    file,
    user(0, "나눠서 해 주세요") +
      spawn(1, "u1", "a1", "오래 걸리는 조사") +
      spawn(3, "u2", "a2", "짧은 확인") +
      spawn(4, "u3", "a3", "질문 목록 만들기", "impl-batch-7"),
  );
  appendFileSync(
    join(dir, "agent-a2.jsonl"),
    side(tool(5, "back", "SubagentHandback", { message: "확인했습니다" })),
  );
  const listed = () =>
    (activity.summary(session, start)!.agents ?? []).map((a) => [
      a.name,
      a.state,
    ]);
  assert.deepEqual(listed(), [
    ["오래 걸리는 조사", "working"],
    ["짧은 확인", "done"],
    ["impl-batch-7 · 질문 목록 만들기", "working"],
  ]);
  appendFileSync(file, answer(6, "나눠 맡겼습니다") + user(10, "다음 질문"));
  assert.deepEqual(listed(), [
    ["오래 걸리는 조사", "working"],
    ["impl-batch-7 · 질문 목록 만들기", "working"],
  ]);
  rmSync(root, { recursive: true });
});

test("an agent that never hands back ends when the conversation hears it completed or failed, or when it is marked ended", () => {
  const { root, file } = transcript();
  const ends: Record<string, number> = {},
    activity = new TranscriptActivity(
      { claude: join(root, "projects"), codex: join(root, "none") },
      null,
      null,
      () => ends,
    );
  const dir = join(file.slice(0, -".jsonl".length), "subagents"),
    side = (text: string) => text.replace(/^\{/gm, '{"isSidechain":true,'),
    start = Date.UTC(2026, 9, 14, 3, 0, 0) / 1000;
  mkdirSync(dir, { recursive: true });
  const spawn = (s: number, use: string, agent: string, text: string) => {
    writeFileSync(
      join(dir, `agent-${agent}.meta.json`),
      JSON.stringify({ toolUseId: use }),
    );
    writeFileSync(join(dir, `agent-${agent}.jsonl`), side(user(s, text)));
    return (
      tool(s, use, "Agent", { description: text, prompt: text }) +
      result(s + 1, use, false, { isAsync: true, agentId: agent })
    );
  };
  const notice = (s: number, agent: string, status: string) =>
    user(
      s,
      `<task-notification>\n<task-id>${agent}</task-id>\n<status>${status}</status>\n<summary>Agent ${status}</summary>\n</task-notification>`,
      { origin: { kind: "task-notification" } },
    );
  writeFileSync(
    file,
    user(0, "나눠서 해 주세요") +
      spawn(1, "u1", "a1", "조사") +
      spawn(3, "u2", "a2", "확인") +
      spawn(5, "u3", "a3", "대조"),
  );
  const states = () =>
    activity
      .boards(session, null, start)
      .flatMap((b) => b.steps)
      .map((s) => [s.agent!.id, s.agent!.state, s.agent!.ended]);
  assert.deepEqual(states(), [
    ["a1", "working", null],
    ["a2", "working", null],
    ["a3", "working", null],
  ]);
  assert.equal(activity.summary(session, start)!.agents?.length, 3);
  appendFileSync(
    file,
    notice(8, "a1", "failed") + notice(9, "a2", "completed"),
  );
  ends.a3 = start + 12;
  assert.deepEqual(states(), [
    ["a1", "stopped", start + 8],
    ["a2", "done", start + 9],
    ["a3", "stopped", start + 12],
  ]);
  assert.deepEqual(
    activity.summary(session, start)!.agents?.map((a) => a.state),
    ["stopped", "done", "stopped"],
  );
  rmSync(root, { recursive: true });
});

test("a message the person sends while the AI works stays on that board, and other queued lines do not", () => {
  const { root, file, activity } = transcript();
  const queued = (s: number, attachment: object) =>
    line({ type: "attachment", timestamp: at(s), attachment });
  writeFileSync(
    file,
    user(0, "배포해 주세요") +
      tool(2, "run", "Bash", { command: "npm run deploy" }) +
      queued(4, {
        type: "queued_command",
        commandMode: "prompt",
        origin: { kind: "human" },
        prompt: [{ type: "text", text: "api만 먼저" }],
      }) +
      queued(5, {
        type: "queued_command",
        commandMode: "task-notification",
        origin: { kind: "task-notification" },
        prompt: "알림",
      }) +
      result(6, "run", false, { stdout: "ok", stderr: "" }) +
      answer(8, "api만 올렸어요"),
  );
  const [board] = activity.boards(session);
  assert.deepEqual(board.said, [
    { text: "api만 먼저", at: Date.UTC(2026, 9, 14, 3, 0, 4) / 1000 },
  ]);
  assert.equal(board.answer, "api만 올렸어요");
  rmSync(root, { recursive: true });
});

test("a sub-agent hand-back or task notice is not the person's question, so the final answer stays on the person's board", () => {
  const { root, file, activity } = transcript();
  writeFileSync(
    file,
    user(0, "빈 문자열의 길이를 물어봐 주세요", { origin: { kind: "human" } }) +
      tool(1, "ask", "Agent", { description: "길이 묻기", prompt: "?" }) +
      result(2, "ask", false, { isAsync: true, agentId: "a1" }) +
      answer(3, "물어봤어요") +
      user(
        6,
        '<agent-message from="a1">\n[Subagent hand-back] 0입니다\n</agent-message>',
        { origin: { kind: "peer", from: "a1" } },
      ),
  );
  assert.equal(activity.summary(session)!.state, "working");
  appendFileSync(
    file,
    answer(8, "길이는 0입니다") +
      user(9, "<task-notification>\n<status>completed</status>", {
        origin: { kind: "task-notification" },
      }) +
      answer(10, "끝났어요") +
      user(
        11,
        'Another Claude session sent a message:\n<teammate-message teammate_id="a2">\n다 봤습니다\n</teammate-message>',
      ) +
      answer(12, "모두 끝났어요"),
  );
  assert.deepEqual(
    activity.boards(session).map((b) => [b.question, b.answer]),
    [["빈 문자열의 길이를 물어봐 주세요", "모두 끝났어요"]],
  );
  rmSync(root, { recursive: true });
});

test("the Work guide Jipsa adds to a new conversation's first message is not part of the person's question", () => {
  const { root, file, activity } = transcript();
  writeFileSync(
    file,
    user(0, "로그인 화면을 고쳐 주세요\n\n" + workGuide(), {
      origin: { kind: "human" },
    }) + answer(5, "고쳤어요"),
  );
  assert.deepEqual(
    activity.boards(session).map((b) => b.question),
    ["로그인 화면을 고쳐 주세요"],
  );
  rmSync(root, { recursive: true });
});

test("a first message saved by an earlier build keeps losing its guide after the guide's wording changes", () => {
  const { root, file, activity } = transcript();
  writeFileSync(
    file,
    user(
      0,
      "로그인 화면을 고쳐 주세요\n\n1. Several conversations handle one Work, in turn or together, and an earlier rule.\n2. An earlier second rule.",
      { origin: { kind: "human" } },
    ) + answer(5, "고쳤어요"),
  );
  assert.deepEqual(
    activity.boards(session).map((b) => b.question),
    ["로그인 화면을 고쳐 주세요"],
  );
  rmSync(root, { recursive: true });
});
