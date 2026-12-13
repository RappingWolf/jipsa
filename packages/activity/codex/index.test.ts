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
import { BoardLog } from "../step-boards";
import { codexLine } from "./index";
import { findInTranscript, saidInTranscript } from "../find";

const id = "01a138fe-b59e-72e0-886a-d07285ba36db";
const session = { agent: "codex", provider_session_id: id, created: 0 };
const t0 = Date.UTC(2026, 9, 14, 3, 0, 0) / 1000;
const line = (payload: object) =>
  JSON.stringify({
    type: "event_msg",
    timestamp: "2026-10-14T03:00:00Z",
    payload,
  }) + "\n";
const item = (s: number, e: number, body: object) =>
  line({
    type: "item_completed",
    started_at_ms: (t0 + s) * 1000,
    completed_at_ms: (t0 + e) * 1000,
    item: body,
  });

test("Codex counts both representations of one question once, without losing repeated questions or different turns", () => {
  const event = { type: "user_message", message: "again" },
    completed = {
      type: "item_completed",
      turn_id: "a",
      item: { type: "UserMessage", content: [{ type: "text", text: "again" }] },
    },
    questions = (...entries: object[]) => {
      const log = new BoardLog();
      for (const payload of entries)
        codexLine(log, JSON.parse(line(payload)), { offset: 0, length: 0 });
      return log.boards.map((board) => board.question);
    };
  for (const [a, b] of [
    [event, completed],
    [completed, event],
  ]) {
    assert.deepEqual(questions(a, b), ["again"]);
    assert.deepEqual(questions(a, b, a, b), ["again", "again"]);
    assert.deepEqual(questions(a, a), ["again", "again"]);
    assert.deepEqual(questions(a, { type: "task_started", turn_id: "b" }, b), [
      "again",
      "again",
    ]);
  }
  assert.deepEqual(questions({ ...event, turn_id: "b" }, completed), [
    "again",
    "again",
  ]);
  assert.deepEqual(questions({ ...event, message: "first" }, completed), [
    "first",
    "again",
  ]);
});

test("a Codex question becomes a board of completed steps; turns without a question continue it", () => {
  const root = mkdtempSync(join(tmpdir(), "activity-codex-"));
  const dir = join(root, "sessions", "2026", "10", "14");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `rollout-2026-10-14T11-59-58-other.jsonl`), "");
  const file = join(dir, `rollout-2026-10-14T12-00-00-${id}.jsonl`);
  writeFileSync(
    file,
    JSON.stringify({ type: "session_meta", payload: { id } }) +
      "\n" +
      line({ type: "task_started", turn_id: "t1", started_at: t0 }) +
      item(0, 0, {
        type: "UserMessage",
        id: "u",
        content: [{ type: "text", text: "상태 점을 붙여 주세요" }],
      }) +
      item(5, 6, {
        type: "CommandExecution",
        id: "c1",
        parsed_cmd: [
          {
            type: "read",
            cmd: "sed -n 1,200p packages/agents/index.ts",
            name: "index.ts",
            path: "packages/agents/index.ts",
          },
        ],
        exit_code: 0,
        aggregated_output: "export function launchArguments",
      }) +
      item(8, 20, {
        type: "CommandExecution",
        id: "c2",
        command: ["npm", "test"],
        parsed_cmd: [{ type: "unknown", cmd: "npm test" }],
        exit_code: 1,
        aggregated_output:
          "1 failed\n... command output truncated for persistence ...",
      }) +
      item(30, 31, {
        type: "FileChange",
        id: "f",
        status: "completed",
        changes: {
          "a.ts": { type: "update", unified_diff: "@@ -1 +1 @@\n-a\n+b" },
          "b.ts": { type: "add", content: "new" },
        },
      }) +
      item(40, 43, {
        type: "Extension",
        kind: "web.search",
        id: "w",
        query: "capyville",
        results: ["카피바라 마을"],
      }) +
      line({
        type: "task_complete",
        turn_id: "t1",
        started_at: t0,
        completed_at: t0 + 50,
        last_agent_message: "질문이 있어요",
      }),
  );
  const activity = new TranscriptActivity({
    claude: join(root, "none"),
    codex: join(root, "sessions"),
  });
  const [board] = activity.boards(session);
  assert.deepEqual(
    [board.question, board.asked - t0, board.answered! - t0, board.answer],
    ["상태 점을 붙여 주세요", 0, 50, "질문이 있어요"],
  );
  assert.deepEqual(
    board.steps.map((s) => [s.id, s.kind, s.title, s.ended! - s.started, s.ok]),
    [
      ["c1", "read", "packages/agents/index.ts", 1, true],
      ["c2", "command", "npm test", 12, false],
      ["f:0", "edit", "a.ts", 1, true],
      ["f:1", "edit", "b.ts", 1, true],
      ["w", "web", "capyville", 3, true],
    ],
  );
  assert.deepEqual(activity.summary(session), {
    state: "waiting",
    step: null,
    since: t0 + 50,
  });
  assert.equal(board.codexFormat, "transcript");
  assert.equal(activity.detail(session, "f:1")!.text, "new");
  assert.equal(activity.detail(session, "c2")!.truncated, true);
  appendFileSync(
    file,
    line({ type: "task_started", turn_id: "t2", started_at: t0 + 60 }) +
      item(60, 60, {
        type: "UserMessage",
        id: "u2",
        content: [{ type: "text", text: "<send_user_message>agent note" }],
      }) +
      item(61, 70, {
        type: "CommandExecution",
        id: "c3",
        parsed_cmd: [{ type: "unknown", cmd: "npm run check" }],
        exit_code: 0,
        aggregated_output: "ok",
      }),
  );
  const boards = activity.boards(session);
  assert.deepEqual([boards.length, boards[0].steps.at(-1)!.id], [1, "c3"]);
  assert.equal(activity.summary(session)!.state, "working");
  appendFileSync(
    file,
    line({
      type: "task_complete",
      turn_id: "t2",
      started_at: t0 + 60,
      completed_at: t0 + 80,
      last_agent_message: "확인했어요",
    }),
  );
  assert.deepEqual(activity.summary(session), {
    state: "waiting",
    step: null,
    since: t0 + 80,
  });
  assert.equal(activity.boards(session)[0].answer, "확인했어요");
  rmSync(root, { recursive: true });
});

test("a Codex message the person starts with a tag of their own is a question, and one Codex puts there is not", () => {
  const root = mkdtempSync(join(tmpdir(), "activity-codex-"));
  const dir = join(root, "sessions", "2026", "10", "14");
  mkdirSync(dir, { recursive: true });
  const said = (s: number, text: string) =>
    item(s, s, {
      type: "UserMessage",
      id: "u" + s,
      content: [{ type: "text", text }],
    });
  writeFileSync(
    join(dir, `rollout-2026-10-14T12-00-00-${id}.jsonl`),
    JSON.stringify({ type: "session_meta", payload: { id } }) +
      "\n" +
      said(0, "<environment_context>cwd</environment_context>") +
      said(1, "<table>알림 표</table> 이 표를 설명해 줘") +
      said(2, "<turn_aborted>stopped</turn_aborted>"),
  );
  const activity = new TranscriptActivity({
    claude: join(root, "none"),
    codex: join(root, "sessions"),
  });
  assert.deepEqual(
    activity.boards(session).map((board) => board.question),
    ["<table>알림 표</table> 이 표를 설명해 줘"],
  );
  rmSync(root, { recursive: true });
});

test("Codex person turns are the same on the board, in recent words and in find, in either rollout format", () => {
  const root = mkdtempSync(join(tmpdir(), "activity-codex-"));
  const dir = join(root, "sessions", "2026", "10", "14");
  mkdirSync(dir, { recursive: true });
  const words = [
    "<environment_context>cwd</environment_context>",
    "알림 표를 설명해 줘",
    "<turn_aborted>stopped</turn_aborted>",
    "",
    "다시 설명해 줘",
  ];
  const formats = {
    event: (text: string) => line({ type: "user_message", message: text }),
    item: (text: string, s: number) =>
      item(s, s, {
        type: "UserMessage",
        id: "u" + s,
        content: [{ type: "text", text }],
      }),
  };
  for (const [name, said] of Object.entries(formats)) {
    const file = join(dir, `rollout-2026-10-14T12-00-00-${id}.jsonl`);
    writeFileSync(
      file,
      JSON.stringify({ type: "session_meta", payload: { id } }) +
        "\n" +
        words.map((text, s) => said(text, s)).join(""),
    );
    const activity = new TranscriptActivity({
      claude: join(root, "none"),
      codex: join(root, "sessions"),
    });
    assert.deepEqual(
      [
        activity.boards(session).map((board) => board.question),
        saidInTranscript(file, "codex")
          .map((said) => said.text)
          .reverse(),
        findInTranscript(file, "codex", "<").hits.map((hit) => hit.text),
      ],
      [
        ["알림 표를 설명해 줘", "다시 설명해 줘"],
        ["알림 표를 설명해 줘", "다시 설명해 줘"],
        [],
      ],
      name,
    );
  }
  rmSync(root, { recursive: true });
});

test("the last Codex turn effort is kept for resuming", () => {
  const root = mkdtempSync(join(tmpdir(), "activity-codex-"));
  const dir = join(root, "sessions", "2026", "10", "14");
  mkdirSync(dir, { recursive: true });
  const turn = (effort: string) =>
    JSON.stringify({ type: "turn_context", payload: { effort } }) + "\n";
  writeFileSync(
    join(dir, `rollout-2026-10-14T12-00-00-${id}.jsonl`),
    JSON.stringify({ type: "session_meta", payload: { id } }) +
      "\n" +
      turn("medium") +
      turn("high") +
      turn("high; rm"),
  );
  const activity = new TranscriptActivity({
    claude: join(root, "none"),
    codex: join(root, "sessions"),
  });
  assert.equal(activity.effort(session), "high");
  rmSync(root, { recursive: true });
});

test("Codex sub-agents keep their name and prompt and link to their child rollouts in the older and the newer record format", () => {
  const root = mkdtempSync(join(tmpdir(), "activity-codex-"));
  const dir = join(root, "sessions", "2026", "10", "14");
  mkdirSync(dir, { recursive: true });
  const child = "01a11098-d304-7a63-a622-372c9ff42174",
    fresh = "01a1074a-2399-72d2-8f99-fb51cce1a0b8";
  const own = join(dir, `rollout-2026-10-14T12-00-05-${child}.jsonl`);
  const meta = (thread: string, spawn: object) =>
    JSON.stringify({
      type: "session_meta",
      payload: { id: thread, source: { subagent: { thread_spawn: spawn } } },
    }) + "\n";
  writeFileSync(
    join(dir, `rollout-2026-10-14T12-00-00-${id}.jsonl`),
    JSON.stringify({ type: "session_meta", payload: { id } }) +
      "\n" +
      item(0, 0, {
        type: "UserMessage",
        id: "u",
        content: [{ type: "text", text: "나눠서 검토해 주세요" }],
      }) +
      item(2, 2, {
        type: "CollabAgentToolCall",
        id: "spawn",
        tool: "spawn_agent",
        prompt: "읽기 전용으로 검토하세요\n자세한 지시",
        receiver_thread_ids: [child],
        receiver_agents: [{ thread_id: child, agent_nickname: "Huygens" }],
        status: "completed",
      }) +
      item(3, 13, {
        type: "CollabAgentToolCall",
        id: "wait",
        tool: "wait",
        receiver_thread_ids: [],
        status: "completed",
      }) +
      item(14, 14, {
        type: "SubAgentActivity",
        id: "call_fresh",
        kind: "started",
        agent_thread_id: fresh,
        agent_path: "/root/fresh_check",
      }) +
      item(15, 15, {
        type: "SubAgentActivity",
        id: "call_again",
        kind: "interacted",
        agent_thread_id: fresh,
        agent_path: "/root/fresh_check",
      }),
  );
  writeFileSync(
    join(dir, `rollout-2026-10-14T12-00-14-${fresh}.jsonl`),
    meta(fresh, { parent_thread_id: id, agent_path: "/root/fresh_check" }) +
      line({ type: "task_started", started_at: t0 + 14 }) +
      line({
        type: "task_complete",
        completed_at: t0 + 20,
        last_agent_message: "확인 완료",
      }),
  );
  writeFileSync(
    own,
    meta(child, { parent_thread_id: id, agent_nickname: "Huygens" }) +
      line({ type: "task_started", started_at: t0 + 3 }) +
      item(3, 3, {
        type: "UserMessage",
        id: "cu",
        content: [{ type: "text", text: "읽기 전용으로 검토하세요" }],
      }) +
      item(4, 5, {
        type: "CommandExecution",
        id: "c1",
        parsed_cmd: [{ type: "read", cmd: "cat a.ts", path: "a.ts" }],
        exit_code: 0,
        aggregated_output: "x",
      }),
  );
  const activity = new TranscriptActivity({
    claude: join(root, "none"),
    codex: join(root, "sessions"),
  });
  const step = (alive: number | null) =>
    activity.boards(session, null, alive)[0].steps;
  assert.deepEqual(
    step(t0).map((s) => [s.id, s.kind, s.title, s.note, s.assignee, s.prompt]),
    [
      [
        "spawn",
        "agent",
        "읽기 전용으로 검토하세요",
        "Huygens",
        "Huygens",
        "읽기 전용으로 검토하세요\n자세한 지시",
      ],
      [
        "call_fresh",
        "agent",
        "/root/fresh_check",
        "fresh_check",
        "fresh_check",
        null,
      ],
    ],
  );
  assert.deepEqual(step(t0)[1].agent, {
    id: fresh,
    state: "done",
    started: t0 + 14,
    ended: t0 + 20,
    steps: 0,
    last: t0 + 14,
  });
  assert.deepEqual(
    activity.boards(session, fresh).map((b) => [b.question, b.answer]),
    [["fresh_check", "확인 완료"]],
  );
  assert.deepEqual(step(t0)[0].agent, {
    id: child,
    state: "working",
    started: t0 + 3,
    ended: null,
    steps: 1,
    last: t0 + 5,
  });
  assert.deepEqual(
    activity.summary(session, t0)!.agents!.map((a) => [a.name, a.state]),
    [
      ["Huygens", "working"],
      ["fresh_check", "done"],
    ],
  );
  assert.equal(step(t0 + 60)[0].agent!.state, "stopped");
  appendFileSync(
    own,
    line({
      type: "task_complete",
      completed_at: t0 + 9,
      last_agent_message: "문제 없습니다",
    }),
  );
  assert.equal(step(t0)[0].agent!.state, "done");
  assert.deepEqual(
    activity
      .boards(session, child)
      .map((b) => [b.question, b.answer, b.steps.length]),
    [["읽기 전용으로 검토하세요", "문제 없습니다", 1]],
  );
  assert.equal(activity.detail(session, "c1", child)!.text, "x");
  assert.equal(
    activity.detail(session, "spawn")!.text.split("\n")[1],
    "자세한 지시",
  );
  assert.deepEqual(activity.boards(session, "other"), []);
  rmSync(root, { recursive: true });
});
