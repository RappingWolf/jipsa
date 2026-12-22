import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findConversation, latestConversations } from "../../packages/activity";

test("the newest conversations of every folder and both AIs are listed with their name, folder and first request, and an ID finds its AI and folder", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-recent-"));
  const saved = { ...process.env };
  try {
    process.env.CLAUDE_CONFIG_DIR = join(dir, "claude");
    process.env.CODEX_HOME = join(dir, "codex");
    const cwd = "/work/my.repo";
    const project = join(dir, "claude", "projects", "-work-my-repo");
    mkdirSync(project, { recursive: true });
    const line = (entry: object) => JSON.stringify(entry) + "\n";
    writeFileSync(
      join(project, "aaaa.jsonl"),
      line({
        type: "user",
        message: { content: "<command-name>/clear</command-name>" },
      }) + line({ type: "user", message: { content: "오래된 질문" } }),
    );
    writeFileSync(
      join(project, "bbbbbbbb-0000-4000-8000-000000000000.jsonl"),
      line({
        type: "user",
        message: {
          content: [{ type: "tool_result", content: "도구 결과" }],
        },
      }) +
        line({
          type: "user",
          message: { content: [{ type: "text", text: "새 질문" }] },
        }),
    );
    writeFileSync(
      join(project, "cccc.jsonl"),
      line({ type: "user", isMeta: true, message: { content: "안내문" } }) +
        line({
          type: "user",
          isSidechain: true,
          message: { content: "하위 대화가 받은 일" },
        }) +
        line({
          type: "user",
          message: {
            content:
              'Another Claude session sent a message:\n<teammate-message teammate_id="a">보고</teammate-message>',
          },
        }) +
        line({
          type: "user",
          message: {
            content: "<pasted_content>로그</pasted_content> 사람의 첫 질문",
          },
        }),
    );
    utimesSync(join(project, "cccc.jsonl"), 500, 500);
    utimesSync(join(project, "aaaa.jsonl"), 1000, 1000);
    utimesSync(
      join(project, "bbbbbbbb-0000-4000-8000-000000000000.jsonl"),
      2000,
      2000,
    );
    writeFileSync(
      join(project, "bbbbbbbb-0000-4000-8000-000000000000.jsonl"),
      line({ type: "user", cwd, message: { content: "새 질문" } }) +
        line({ type: "ai-title", aiTitle: "처음 붙은 제목" }) +
        line({ type: "custom-title", customTitle: "결제 재시도 설계" }),
    );
    utimesSync(join(project, "cccc.jsonl"), 500, 500);
    utimesSync(join(project, "aaaa.jsonl"), 1000, 1000);
    utimesSync(
      join(project, "bbbbbbbb-0000-4000-8000-000000000000.jsonl"),
      2000,
      2000,
    );
    const day = join(dir, "codex", "sessions", "2026", "10", "29");
    mkdirSync(day, { recursive: true });
    const rollout = (name: string, folder: string, said: string) =>
      writeFileSync(
        join(day, name),
        line({
          type: "session_meta",
          payload: { id: name.slice("rollout-1-".length, -6), cwd: folder },
        }) +
          line({
            type: "response_item",
            payload: {
              type: "message",
              role: "user",
              content: [{ type: "input_text", text: "<environment_context>" }],
            },
          }) +
          line({
            type: "response_item",
            payload: {
              type: "message",
              role: "user",
              content: [
                {
                  type: "input_text",
                  text: "# AGENTS.md instructions for /work",
                },
              ],
            },
          }) +
          line({
            type: "event_msg",
            payload: { type: "user_message", message: said },
          }),
      );
    rollout("rollout-1-codex111.jsonl", cwd, "Codex 질문");
    rollout(
      "rollout-2-c0de0222-0000-4000-8000-000000000222.jsonl",
      "/elsewhere",
      "다른 폴더",
    );
    writeFileSync(join(day, "rollout-3-broken33.jsonl"), "{not json");
    for (const [name, at] of [
      ["rollout-1-codex111.jsonl", 3000],
      ["rollout-2-c0de0222-0000-4000-8000-000000000222.jsonl", 1500],
      ["rollout-3-broken33.jsonl", 4000],
    ] as const)
      utimesSync(join(day, name), at, at);
    assert.deepEqual(
      latestConversations().map((c) => [
        c.agent,
        c.id,
        c.cwd,
        c.title || c.first,
      ]),
      [
        ["codex", "codex111", cwd, "Codex 질문"],
        [
          "claude",
          "bbbbbbbb-0000-4000-8000-000000000000",
          cwd,
          "결제 재시도 설계",
        ],
        [
          "codex",
          "c0de0222-0000-4000-8000-000000000222",
          "/elsewhere",
          "다른 폴더",
        ],
        ["claude", "aaaa", "", "오래된 질문"],
        [
          "claude",
          "cccc",
          "",
          "<pasted_content>로그</pasted_content> 사람의 첫 질문",
        ],
      ],
    );
    assert.deepEqual(findConversation("bbbbbbbb-0000-4000-8000-000000000000"), {
      agent: "claude",
      cwd,
      title: "결제 재시도 설계",
      first: "새 질문",
    });
    assert.deepEqual(findConversation("c0de0222-0000-4000-8000-000000000222"), {
      agent: "codex",
      cwd: "/elsewhere",
      title: "",
      first: "다른 폴더",
    });
    for (const part of ["000000000222", "222", "nothere"])
      assert.equal(findConversation(part), null);
  } finally {
    process.env = saved;
    rmSync(dir, { recursive: true, force: true });
  }
});
