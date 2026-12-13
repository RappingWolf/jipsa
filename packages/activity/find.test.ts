import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { findInTranscript, saidInTranscript } from "./find";
import { TranscriptActivity } from "./source";
import { findQueryMaxLength } from "./shared";
import { workGuide } from "../application";

test("finding in a conversation file gives the newest matches first from what the person and the AI said, not from the commands run, and goes further back from where it stopped", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-find-"));
  try {
    const at = (n: number) =>
        new Date(Date.UTC(2026, 10, 1, 0, 0, n)).toISOString(),
      say = (n: number, text: string) => ({
        type: "assistant",
        timestamp: at(n),
        message: { content: [{ type: "text", text }] },
      }),
      claude = join(dir, "claude.jsonl");
    writeFileSync(
      claude,
      [
        {
          type: "user",
          timestamp: at(1),
          message: { content: "재시도 횟수를 설정으로 빼 줘" },
        },
        say(2, "먼저 RetryPolicy를 읽겠습니다. 재시도는 지금 5번입니다."),
        {
          type: "assistant",
          timestamp: at(3),
          message: {
            content: [
              {
                type: "tool_use",
                id: "t1",
                name: "Bash",
                input: { command: "grep -n 재시도 src" },
              },
            ],
          },
        },
        {
          type: "user",
          timestamp: at(4),
          message: {
            content: [
              {
                type: "tool_result",
                tool_use_id: "t1",
                content: "재시도 재시도",
              },
            ],
          },
        },
        {
          type: "assistant",
          isSidechain: true,
          timestamp: at(5),
          message: { content: [{ type: "text", text: "재시도" }] },
        },
        say(
          6,
          "고쳤습니다.\n설정이 없으면 재시도 0번, 있으면 그 값만큼 재시도합니다.",
        ),
        {
          type: "user",
          isCompactSummary: true,
          timestamp: at(7),
          message: { content: "요약: 재시도 횟수를 설정으로 뺌" },
        },
        {
          type: "user",
          isMeta: true,
          timestamp: at(8),
          message: { content: "재시도 안내" },
        },
        {
          type: "user",
          timestamp: at(9),
          message: {
            content:
              "<task-notification>\n<summary>재시도 점검 끝남</summary>\n</task-notification>",
          },
        },
        {
          type: "attachment",
          timestamp: at(10),
          attachment: {
            type: "queued_command",
            commandMode: "prompt",
            origin: { kind: "human" },
            prompt: "작업 중에 보낸 말: 재시도는 3번까지",
          },
        },
        "잘린 줄 재시도",
      ]
        .map((line) => (typeof line === "string" ? line : JSON.stringify(line)))
        .join("\n") + "\n",
    );
    const all = findInTranscript(claude, "claude", " 재시도 ");
    assert.deepEqual(
      all.hits.map((hit) => [
        hit.who,
        hit.count,
        hit.text.slice(0, 10),
        hit.at,
      ]),
      [
        [
          "user",
          1,
          "작업 중에 보낸 말",
          Date.UTC(2026, 10, 1, 0, 0, 10) / 1000,
        ],
        ["ai", 2, "고쳤습니다.\n설정이", Date.UTC(2026, 10, 1, 0, 0, 6) / 1000],
        ["ai", 1, "먼저 RetryPo", Date.UTC(2026, 10, 1, 0, 0, 2) / 1000],
        [
          "user",
          1,
          "재시도 횟수를 설정",
          Date.UTC(2026, 10, 1, 0, 0, 1) / 1000,
        ],
      ],
    );
    assert.deepEqual(
      all.hits.map((hit) => [
        hit.before?.who ?? null,
        hit.before?.text.slice(0, 10) ?? null,
        hit.after?.who ?? null,
        hit.after?.text.slice(0, 10) ?? null,
      ]),
      [
        ["ai", "고쳤습니다.\n설정이", null, null],
        ["user", "재시도 횟수를 설정", "user", "작업 중에 보낸 말"],
        ["user", "재시도 횟수를 설정", "user", "작업 중에 보낸 말"],
        [null, null, "ai", "먼저 RetryPo"],
      ],
    );
    assert.equal(all.next, null);
    const first = findInTranscript(claude, "claude", "재시도", null, 1);
    assert.deepEqual([first.hits.length, first.hits[0].who], [1, "user"]);
    const rest = findInTranscript(claude, "claude", "재시도", first.next, 20);
    assert.deepEqual(
      rest.hits.map((hit) => hit.who),
      ["ai", "ai", "user"],
    );
    assert.deepEqual(
      findInTranscript(claude, "claude", "RETRYPOLICY").hits.length,
      1,
    );
    assert.deepEqual(findInTranscript(claude, "claude", "없는 말"), {
      hits: [],
      next: null,
    });
    assert.throws(() => findInTranscript(claude, "claude", "  "), /찾을 말/);
    const edge = "İ".repeat(findQueryMaxLength);
    assert.deepEqual(
      findInTranscript(claude, "claude", " " + edge + " ").hits,
      [],
    );
    assert.throws(
      () => findInTranscript(claude, "claude", edge + "x"),
      /찾을 말/,
    );
    assert.throws(
      () => findInTranscript(claude, "claude", "말", -1),
      /이어 갈 자리/,
    );

    const codex = join(dir, "codex.jsonl");
    writeFileSync(
      codex,
      [
        {
          type: "event_msg",
          timestamp: at(1),
          payload: { type: "user_message", message: "알림 문구 봐 줘" },
        },
        {
          type: "response_item",
          timestamp: at(2),
          payload: {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: "알림" }],
          },
        },
        {
          type: "event_msg",
          timestamp: at(2),
          payload: {
            type: "agent_message",
            message: "알림 문구는 두 곳에 있습니다.",
          },
        },
        {
          type: "event_msg",
          timestamp: at(3),
          payload: {
            type: "item_completed",
            item: { type: "CommandExecution", command: ["rg", "알림"] },
          },
        },
      ]
        .map((line) => JSON.stringify(line))
        .join("\n") + "\n",
    );
    assert.deepEqual(
      findInTranscript(codex, "codex", "알림").hits.map((hit) => [
        hit.who,
        hit.text,
      ]),
      [
        ["ai", "알림 문구는 두 곳에 있습니다."],
        ["user", "알림 문구 봐 줘"],
      ],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("what the person said is read from the end of a conversation file, newest first: typed messages and messages sent while the AI worked, in either form Codex writes them, not what the tools, the app, another agent or a summary put there", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-said-"));
  try {
    const at = (n: number) =>
        new Date(Date.UTC(2026, 10, 1, 0, 0, n)).toISOString(),
      user = (n: number, content: unknown, more = {}) => ({
        type: "user",
        timestamp: at(n),
        message: { content },
        ...more,
      }),
      human = { origin: { kind: "human" } },
      claude = join(dir, "claude.jsonl");
    writeFileSync(
      claude,
      [
        user(1, "재시도 횟수를\n설정으로 빼 줘\n\n" + workGuide(), human),
        user(2, "요약입니다", { isCompactSummary: true }),
        user(3, "<task-notification>끝</task-notification>", {
          origin: { kind: "task-notification" },
        }),
        user(4, [{ type: "tool_result", tool_use_id: "t1", content: "결과" }]),
        user(5, [{ type: "text", text: "[Request interrupted by user]" }]),
        {
          type: "attachment",
          timestamp: at(6),
          attachment: {
            type: "queued_command",
            commandMode: "prompt",
            origin: { kind: "human" },
            prompt: [
              { type: "text", text: "그 전에 테스트부터" },
              { type: "image" },
            ],
          },
        },
        {
          type: "attachment",
          timestamp: at(7),
          attachment: {
            type: "queued_command",
            commandMode: "task-notification",
            origin: { kind: "task-notification" },
            prompt: "알림",
          },
        },
        user(8, "예전 형식으로 적힌 말"),
        user(9, "안내", { isMeta: true }),
        user(9, "<bash-input>ls</bash-input>"),
        user(9, "<bash-stdout>a.txt</bash-stdout><bash-stderr></bash-stderr>"),
        user(9, "<command-name>/clear</command-name>"),
        user(9, "<local-command-stdout></local-command-stdout>"),
        {
          type: "assistant",
          timestamp: at(10),
          message: { content: [{ type: "text", text: "고쳤습니다" }] },
        },
      ]
        .map((line) => JSON.stringify(line))
        .join("\n") + "\n",
    );
    assert.deepEqual(saidInTranscript(claude, "claude"), [
      { at: Date.parse(at(8)) / 1000, text: "예전 형식으로 적힌 말" },
      { at: Date.parse(at(6)) / 1000, text: "그 전에 테스트부터" },
      { at: Date.parse(at(1)) / 1000, text: "재시도 횟수를 설정으로 빼 줘" },
    ]);
    assert.equal(saidInTranscript(claude, "claude", 1).length, 1);

    const codex = join(dir, "codex.jsonl");
    writeFileSync(
      codex,
      [
        {
          type: "event_msg",
          timestamp: at(1),
          payload: { type: "user_message", message: "알림 문구 봐 줘" },
        },
        {
          type: "event_msg",
          timestamp: at(2),
          payload: { type: "agent_message", message: "두 곳에 있습니다." },
        },
      ]
        .map((line) => JSON.stringify(line))
        .join("\n") + "\n",
    );
    assert.deepEqual(saidInTranscript(codex, "codex"), [
      { at: Date.parse(at(1)) / 1000, text: "알림 문구 봐 줘" },
    ]);

    const items = join(dir, "codex-items.jsonl"),
      item = (n: number, type: string, kind: string, text: string) => ({
        type: "event_msg",
        timestamp: at(n),
        payload: {
          type: "item_completed",
          item: { type, content: [{ type: kind, text }] },
        },
      });
    writeFileSync(
      items,
      [
        item(1, "UserMessage", "text", "알림 문구 봐 줘"),
        item(2, "AgentMessage", "Text", "알림 문구는 두 곳에 있습니다."),
        item(
          3,
          "UserMessage",
          "text",
          "<environment_context>알림</environment_context>",
        ),
        item(4, "UserMessage", "text", "둘 다 고쳐 줘"),
        item(
          5,
          "UserMessage",
          "text",
          "<table>알림 표</table> 이 표를 설명해 줘",
        ),
        item(6, "UserMessage", "text", "가".repeat(7000) + " 꼬리말"),
      ]
        .map((line) => JSON.stringify(line))
        .join("\n") + "\n",
    );
    assert.deepEqual(saidInTranscript(items, "codex").slice(1), [
      {
        at: Date.parse(at(5)) / 1000,
        text: "<table>알림 표</table> 이 표를 설명해 줘",
      },
      { at: Date.parse(at(4)) / 1000, text: "둘 다 고쳐 줘" },
      { at: Date.parse(at(1)) / 1000, text: "알림 문구 봐 줘" },
    ]);
    assert.deepEqual(
      findInTranscript(items, "codex", "알림").hits.map((hit) => [
        hit.who,
        hit.text,
      ]),
      [
        ["user", "<table>알림 표</table> 이 표를 설명해 줘"],
        ["ai", "알림 문구는 두 곳에 있습니다."],
        ["user", "알림 문구 봐 줘"],
      ],
    );
    const [tail] = findInTranscript(items, "codex", "꼬리말").hits;
    assert.ok(tail.text.startsWith("…") && tail.text.endsWith(" 꼬리말"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("what the person said across conversations is one list, newest first, cut to the number asked for and telling which conversation each came from", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-said-"));
  try {
    const at = (n: number) => Date.UTC(2026, 10, 1, 0, 0, n) / 1000,
      line = (n: number, text: string) =>
        JSON.stringify({
          type: "user",
          timestamp: new Date(at(n) * 1000).toISOString(),
          origin: { kind: "human" },
          message: { content: text },
        }) + "\n",
      first = "11111111-1111-4111-8111-111111111111",
      second = "22222222-2222-4222-8222-222222222222",
      codex = "33333333-3333-4333-8333-333333333333";
    mkdirSync(join(dir, "claude", "p"), { recursive: true });
    mkdirSync(join(dir, "codex", "2026", "11", "01"), { recursive: true });
    writeFileSync(
      join(dir, "claude", "p", first + ".jsonl"),
      line(1, "첫 대화 처음") + line(5, "첫 대화 나중"),
    );
    writeFileSync(
      join(dir, "claude", "p", second + ".jsonl"),
      line(3, "둘째 대화"),
    );
    writeFileSync(
      join(dir, "codex", "2026", "11", "01", `rollout-x-${codex}.jsonl`),
      JSON.stringify({
        type: "event_msg",
        timestamp: new Date(at(4) * 1000).toISOString(),
        payload: { type: "user_message", message: "Codex 대화" },
      }) + "\n",
    );
    const said = new TranscriptActivity({
      claude: join(dir, "claude"),
      codex: join(dir, "codex"),
    }).said(
      [
        {
          id: "a",
          agent: "claude",
          provider_session_id: first,
          last_used_at: at(5),
        },
        {
          id: "b",
          agent: "claude",
          provider_session_id: second,
          updated_at: at(3),
        },
        {
          id: "c",
          agent: "codex",
          provider_session_id: codex,
          last_used_at: at(4),
        },
        {
          id: "d",
          agent: "terminal",
          provider_session_id: null,
          last_used_at: at(9),
        },
        {
          id: "e",
          agent: "claude",
          provider_session_id: "gone",
          last_used_at: at(8),
        },
      ],
      3,
    );
    assert.deepEqual(said, [
      { session: "a", at: at(5), text: "첫 대화 나중" },
      { session: "c", at: at(4), text: "Codex 대화" },
      { session: "b", at: at(3), text: "둘째 대화" },
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
