import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Workspace } from "../../packages/application";
import { SqliteRepository } from "../../packages/persistence";
import { launchArguments } from "../../packages/agents";

test("reviewed handoff creates a separate immutable first prompt; reopening and resume preserve both conversations", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-handoff-"));
  const db = join(dir, "work.db");
  let repo = new SqliteRepository(db);
  try {
    let launches = 0;
    const workspace = new Workspace(repo, {
      launch: async () => {
        launches++;
      },
      input() {},
      resize() {},
      stop: async () => {},
      status: () => "running",
    });
    const { work } = await workspace.dispatch("create_work", {
      title: "업무",
      brief: "기존 결정과 구현 보존",
      references: [],
    });
    for (const agent of ["codex", "claude"]) {
      for (const workId of [work.id, null]) {
        const { session: source } = await workspace.dispatch("session", {
          agent,
          cwd: dir,
          work_id: workId,
        });
        repo.update(
          "sessions",
          { id: source.id },
          { title: "원래 대화", provider_session_id: agent + workId },
        );
        const before = repo.rows("sessions", { id: source.id })[0];
        const content =
          "결정: 기존 문서 유지\n완료: 코드 변경·검사 통과\n미확인: 실제 IME\n남은 일: 좁은 창 확인\n필요 문서: Spec v2\n";
        const data = {
          agent,
          cwd: dir,
          work_id: workId,
          language: "ko",
          handoff: { source_session_id: source.id, content },
        };
        const { prompt } = await workspace.dispatch("work_prompt", data);
        const { session: next } = await workspace.dispatch("session", data);
        assert.notEqual(next.id, source.id);
        assert.equal(next.work_id, workId);
        assert.equal(next.provider_session_id, null);
        assert.equal(next.initial_prompt, prompt);
        assert.ok(
          prompt.endsWith(content),
          "reviewed text and final newline must survive exactly",
        );
        assert.ok(prompt.includes(source.id));
        assert.ok(!prompt.includes("아직 구현을 시작하지 마세요"));
        assert.equal(prompt.includes("기존 결정과 구현 보존"), !!workId);
        assert.deepEqual(repo.rows("sessions", { id: source.id })[0], before);
        assert.equal(
          launches,
          0,
          "preparing context must not launch or interrupt a CLI",
        );
        assert.ok(
          launchArguments(
            { ...next, provider_session_id: "next-provider" },
            false,
          ).includes(prompt),
        );
        assert.ok(
          !launchArguments(
            { ...next, provider_session_id: "next-provider" },
            true,
          ).includes(prompt),
        );
      }
    }
    const before = repo.rows("sessions");
    repo.close();
    repo = new SqliteRepository(db);
    assert.deepEqual(repo.rows("sessions"), before);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("handoff rejects missing origins, cross-Work context, controls and over-limit content atomically", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-handoff-validation-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const workspace = new Workspace(repo);
    const { work } = await workspace.dispatch("create_work", {
      title: "A",
      brief: "요청",
      references: [],
    });
    const { work: other } = await workspace.dispatch("create_work", {
      title: "B",
      brief: "요청",
      references: [],
    });
    const { session: source } = await workspace.dispatch("session", {
      agent: "codex",
      cwd: dir,
      work_id: work.id,
    });
    const valid = {
      agent: "claude",
      cwd: dir,
      work_id: work.id,
      handoff: { source_session_id: source.id, content: "next" },
    };
    const invalid = [
      { ...valid, handoff: null },
      { ...valid, handoff: [] },
      { ...valid, handoff: { content: "next" } },
      { ...valid, handoff: { ...valid.handoff, source_session_id: "missing" } },
      { ...valid, work_id: other.id },
      { ...valid, work_id: null },
      ...["", "  \n", "x".repeat(16001), "escape\x1b[31m", "null\0", 12].map(
        (content) => ({ ...valid, handoff: { ...valid.handoff, content } }),
      ),
    ];
    const before = repo.rows("sessions");
    for (const data of invalid) {
      await assert.rejects(workspace.dispatch("work_prompt", data));
      await assert.rejects(workspace.dispatch("session", data));
      assert.deepEqual(repo.rows("sessions"), before);
    }
    const content = "가".repeat(16000);
    const { session } = await workspace.dispatch("session", {
      ...valid,
      language: "en",
      handoff: { ...valid.handoff, content },
    });
    assert.ok(session.initial_prompt.endsWith(content));
    assert.match(session.initial_prompt, /Continue from the reviewed handoff/);
    assert.ok(
      !session.initial_prompt.includes("Do not start implementation yet"),
    );
    assert.equal(
      session.agent,
      "claude",
      "reviewed handoff may intentionally switch provider",
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
