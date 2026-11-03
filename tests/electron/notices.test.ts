import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SqliteRepository } from "../../packages/persistence";
import { Workspace } from "../../packages/application";
import { TranscriptActivity } from "../../packages/activity";

test("a piece of work starts at the person's message and runs on through messages sent while the AI works and turns the AI starts by itself, and an answer stamped before the work went on is not its end", () => {
  const board = (
      asked: number,
      answered: number | null,
      question: string,
      steps: number[] = [],
    ) => ({
      question,
      asked,
      answered,
      answer: answered === null ? null : "답 " + answered,
      steps: steps.map((started) => ({ started, ended: started + 1 })),
    }),
    turns = (boards: object[]) =>
      new TranscriptActivity(undefined, {
        get: () => ({ log: { boards }, details: new Map() }),
      } as never).turns({ provider_session_id: "p", agent: "claude" });
  assert.deepEqual(
    turns([
      board(0, 50, "앞 일"),
      board(100, null, "새 일"),
      board(110, null, "일하는 중에 한마디"),
      board(120, 500, "한마디 더"),
    ]),
    [{ start: 100, answered: 500, answer: "답 500" }],
    "messages sent while the AI works belong to the work that began at 100",
  );
  assert.deepEqual(
    turns([
      board(100, 400, "뒤 작업을 걸어 둠"),
      board(900, 930, "<task-notification> 끝남"),
    ]),
    [
      { start: 100, answered: 400, answer: "답 400" },
      { start: 100, answered: 930, answer: "답 930" },
    ],
    "a turn the AI starts by itself continues the same work",
  );
  assert.deepEqual(
    turns([board(100, 400, "첫 일"), board(410, 420, "바로 물음")]),
    [
      { start: 100, answered: 400, answer: "답 400" },
      { start: 410, answered: 420, answer: "답 420" },
    ],
    "a question asked after the answer is a new piece of work, however soon",
  );
  assert.deepEqual(
    turns([
      board(100, null, "앞 일"),
      board(396, 400, "앞 답이 끝나기 직전에 시킨 일", [405, 450]),
      board(460, 700, "일하는 중에 한마디"),
    ]),
    [{ start: 396, answered: 700, answer: "답 700" }],
    "an answer time stamped before tools ran on is not the end, and the work counts from that message",
  );
  assert.deepEqual(turns([board(100, null, "아직")]), []);
});

test("an answer that arrives after long work leaves one notice per piece of work, rewritten when a later answer of the same work arrives, only for running conversations and only when just arrived, and notices are read, kept for a chosen time and left by the AI in one line", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-notices-test-")),
    repo = new SqliteRepository(join(dir, "work.db")),
    now = Date.now() / 1000,
    state = {
      running: true,
      started: now - 5000,
      turns: [
        {
          start: now - 430,
          answered: now - 30,
          answer: "뒤에서 도는 중입니다\n끝나면 이어서" as string | null,
        },
      ],
    },
    app = new Workspace(
      repo,
      {
        status: () => (state.running ? "running" : "stopped"),
        startedAt: () => state.started,
      } as never,
      { turns: () => state.turns, summary: () => null } as never,
    );
  try {
    const work = (
        await app.dispatch("create_work", {
          title: "조사",
          brief: "b",
          references: [],
        })
      ).work.id,
      session = (
        await app.dispatch("session", {
          agent: "claude",
          cwd: dir,
          work_id: work,
        })
      ).session.id,
      add = async (min_seconds: number, ai = true) =>
        (await app.dispatch("notice_add", { min_seconds, ai })).notices,
      list = async (keep = 7, max = 100) =>
        (await app.dispatch("notice_list", { keep, max })).notices,
      shape = (n: { text: string; took: number; source: string }) => [
        n.text,
        Math.round(n.took),
        n.source,
      ];
    assert.deepEqual(await add(600), [], "400 seconds is under 10 min");
    const [waiting] = await add(300);
    assert.deepEqual(
      [...shape(waiting), waiting.session_id, waiting.work_id, waiting.read],
      ["뒤에서 도는 중입니다", 400, "auto", session, work, 0],
    );
    assert.equal(waiting.created, now - 30);
    assert.deepEqual(await add(300), [], "the same answer is noted once");
    await app.dispatch("notice_read", { id: waiting.id });
    state.turns.push({
      start: now - 430,
      answered: now - 5,
      answer: "검사가 모두 통과했습니다",
    });
    assert.deepEqual(
      (await add(300)).map(shape),
      [["검사가 모두 통과했습니다", 425, "auto"]],
      "a later answer of the same work rewrites its notice",
    );
    assert.deepEqual(
      (await list()).map((n: { text: string; read: number }) => [
        n.text,
        n.read,
      ]),
      [["검사가 모두 통과했습니다", 0]],
      "one notice for the work, unread again",
    );
    state.turns = [
      { start: now - 4000, answered: now - 90, answer: "한참 전에 온 답" },
    ];
    assert.deepEqual(await add(0), [], "an answer older than a minute");
    state.turns = [{ start: now - 400, answered: now - 2, answer: "꺼짐" }];
    state.running = false;
    assert.deepEqual(await add(0), [], "a conversation that is not running");
    state.running = true;
    state.started = now - 20;
    assert.deepEqual(await add(60), [], "time before the start does not count");
    assert.equal(Math.round((await add(10))[0].took), 18);
    state.started = now - 5000;
    state.turns = [{ start: now - 300, answered: now + 20, answer: "AI도" }];
    assert.equal(app.notify(session, " AI가 남긴 줄 ").text, "AI가 남긴 줄");
    for (const bad of ["", "   ", "가".repeat(301), "첫 줄\n둘째 줄", 3])
      assert.throws(() => app.notify(session, bad), /1~300자/);
    assert.deepEqual(
      await add(0, true),
      [],
      "work in which the AI left its own notice gets no automatic one",
    );
    assert.equal(
      (await add(0, false))[0].source,
      "auto",
      "with AI notices turned off the work still gets its automatic notice",
    );
    const all = await list();
    assert.deepEqual(
      all.map((n: { source: string; took: number | null }) => [
        n.source,
        n.took === null,
      ]),
      [
        ["auto", false],
        ["ai", true],
        ["auto", false],
        ["auto", false],
      ],
      "the newest first; a notice the AI left has no duration",
    );
    assert.deepEqual(await app.dispatch("notice_read", { id: all[3].id }), {
      read: 1,
    });
    assert.deepEqual(await app.dispatch("notice_read", { session }), {
      read: 3,
    });
    assert.deepEqual(await app.dispatch("notice_read", { all: true }), {
      read: 0,
    });
    repo.update("notices", { id: all[3].id }, { created: now - 2 * 86400 });
    assert.equal((await list(7)).length, 4);
    assert.equal((await list(1)).length, 3, "one day drops the older notice");
    assert.equal(repo.rows("notices").length, 3);
    await assert.rejects(list(3), /1·7·14·28일/);
    await assert.rejects(list(7, 10), /50·100·200·500/);
    for (let i = 0; i < 60; i++)
      repo.insert("notices", {
        id: "old-" + i,
        session_id: session,
        work_id: work,
        text: "지난 알림 " + i,
        took: 400,
        source: "auto",
        created: now - 100 - i,
        read: i === 59 ? 0 : 1,
      });
    const kept = await list(7, 50);
    assert.deepEqual(
      [
        kept.length,
        kept.some((n: { id: string }) => n.id === "old-59"),
        kept.some((n: { id: string }) => n.id === "old-58"),
        repo.rows("notices").length,
      ],
      [50, true, false, 50],
      "over the limit the oldest read notices go first; an unread one stays however old",
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
