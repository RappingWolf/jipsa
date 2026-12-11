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
import { recentConversations } from "../../packages/activity";

test("recent conversations of a folder are listed newest first with the first thing the person said", () => {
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
      join(project, "bbbb.jsonl"),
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
    utimesSync(join(project, "bbbb.jsonl"), 2000, 2000);
    assert.deepEqual(
      recentConversations("claude", cwd).map((c) => [c.id, c.first, c.at]),
      [
        ["bbbb", "새 질문", 2000],
        ["aaaa", "오래된 질문", 1000],
        ["cccc", "<pasted_content>로그</pasted_content> 사람의 첫 질문", 500],
      ],
    );
    const day = join(dir, "codex", "sessions", "2026", "10", "29");
    mkdirSync(day, { recursive: true });
    const rollout = (name: string, folder: string, said: string) =>
      writeFileSync(
        join(day, name),
        line({
          type: "session_meta",
          payload: { id: name.slice(-14, -6), cwd: folder },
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
    rollout("rollout-2-codex222.jsonl", "/elsewhere", "다른 폴더");
    writeFileSync(join(day, "rollout-3-broken33.jsonl"), "{not json");
    assert.deepEqual(
      recentConversations("codex", cwd).map((c) => [c.id, c.first]),
      [["codex111", "Codex 질문"]],
    );
    assert.deepEqual(recentConversations("claude", "/nowhere"), []);
  } finally {
    process.env = saved;
    rmSync(dir, { recursive: true, force: true });
  }
});
