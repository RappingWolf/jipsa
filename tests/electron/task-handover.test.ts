import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { SqliteRepository } from "../../packages/persistence";
import {
  Workspace,
  WorkDocuments,
  WorkTasks,
} from "../../packages/application";

test("a Task sent to another Work starts there with its whole card and where it came from, closes here with where it went, is not opened here again, and shows how it is going there", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-handover-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const app = new Workspace(repo);
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work.id;
    const here = await create("여기"),
      there = await create("저기"),
      twin = await create("같은 이름");
    await create("같은 이름");
    const tasks = new WorkTasks(repo);
    const story = tasks.add(here, {
      title: "스토리",
      criteria: "c",
      kind: "story",
    }).number;
    const card = tasks.add(here, {
      title: "넘길 일",
      criteria: "조건 1\n조건 2",
      why: "이유",
      status: "doing",
      story,
    }).number;
    tasks.note(here, card, { subtasks: ["하위 일"] });
    const star = tasks.add(here, {
      title: "중요한 일",
      criteria: "c",
      important: true,
      status: "backlog",
    }).number;
    const closed = tasks.add(here, { title: "끝난 일", criteria: "c" }).number;
    tasks.move(here, closed, "done", "확인함", "user");

    assert.throws(() => tasks.send(here, story, "저기"), /스토리/);
    assert.throws(
      () => tasks.send(here, closed, "저기"),
      (e: any) => e.code === "TASK_CLOSED",
    );
    assert.throws(
      () => tasks.send(here, card, "없는 업무"),
      (e: any) => e.code === "WORK_NOT_FOUND" && e.message.includes("저기"),
    );
    assert.throws(
      () => tasks.send(here, card, "같은 이름"),
      (e: any) => e.code === "WORK_NOT_FOUND" && e.message.includes(twin),
    );
    assert.throws(() => tasks.send(here, card, "여기"), /같은 업무/);
    assert.throws(
      () => tasks.send(here, star, "저기"),
      (e: any) =>
        e.code === "IMPORTANT_TASK" && e.message.includes("task send"),
    );
    assert.equal(tasks.list(there).length, 0);

    assert.deepEqual(tasks.send(here, card, " 저기 "), {
      number: card,
      sent: { work: "저기", work_id: there, number: 1 },
      children: [],
    });
    const received = tasks.read(there, 1);
    assert.deepEqual(
      [
        received.title,
        received.criteria,
        received.record.why,
        received.status,
        received.story,
        received.record.subtasks,
        received.record.received,
      ],
      [
        "넘길 일",
        "조건 1\n조건 2",
        "이유",
        "todo",
        null,
        [{ title: "하위 일", done: false }],
        { work_id: here, number: card },
      ],
    );
    const sent = () =>
      tasks.list(here).find((t) => t.number === card) as Record<string, any>;
    assert.deepEqual(
      [sent().status, sent().evidence, sent().record.sent, sent().sent_status],
      ["cancelled", "넘김 → 저기 · #1", { work_id: there, number: 1 }, "todo"],
    );
    tasks.note(there, 1, { subtasksDone: [1] });
    tasks.move(there, 1, "done", "끝냄", "user");
    assert.equal(sent().sent_status, "done");
    assert.throws(
      () => tasks.edit(here, card, sent().version, { status: "todo" }),
      (e: any) => e.code === "TASK_CLOSED" && e.message.startsWith("넘긴 Task"),
    );
    assert.throws(
      () => tasks.place(here, card, { status: "doing" }),
      /넘긴 Task는 다시 열지 않습니다/,
    );
    assert.equal(sent().status, "cancelled");

    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) => {
      const r = spawnSync(process.execPath, [cli, db, here, ...args], {
        encoding: "utf8",
      });
      return { exit: r.status, out: JSON.parse(r.stdout) };
    };
    assert.equal(
      run("task", "send", String(star), there).out.error.code,
      "IMPORTANT_TASK",
    );
    assert.match(
      run("task", "send", String(star), there, "--story", "99").out.error
        .message,
      /^Give --story a Story number from the receiving Work \(.+\)\. That Work has no #\d+/,
    );
    const answered = run(
      "task",
      "send",
      String(star),
      there,
      "--confirmed",
      "검토자 11-02: 넘겨",
    );
    assert.equal(answered.exit, 0);
    const moved = tasks.read(there, answered.out.sent.number);
    assert.deepEqual(
      [moved.important, moved.status, moved.record.received],
      [true, "backlog", { work_id: here, number: star }],
    );
    assert.match(tasks.read(here, star).evidence, /사람 확인: 검토자 11-02/);

    const file = join(dir, "가입 흐름.md");
    writeFileSync(file, "# 가입 흐름");
    const doc = new WorkDocuments(repo).register(here, "spec", file);
    const full = tasks.add(here, {
      title: "전부 옮길 일",
      criteria: "조건 1\n조건 2",
      why: "전부 옮긴다",
      status: "doing",
      type: "dev",
      from: closed,
    }).number;
    tasks.note(here, full, {
      plan: [{ heading: "바꿀 곳", text: "가입 화면" }],
      note: "메모 한 줄",
      did: "화면을 고쳤다",
      results: [{ line: 1, state: "met", text: "화면에서 봤다" }],
      see: ["가입 화면 › 버튼"],
      prs: ["https://github.com/x/y/pull/7"],
      links: [{ url: "https://example.com/spec", title: "스펙 링크" }],
      docs: [doc.document_id],
      related: [card, star],
      subtasks: ["단계 1"],
    });
    tasks.reply(here, full, "question", "버튼 색은 정했나요?");
    const before = tasks.read(here, full);
    const got = tasks.read(there, tasks.send(here, full, "저기").sent.number);
    assert.deepEqual(
      [
        got.title,
        got.criteria,
        got.important,
        got.status,
        got.record.why,
        got.record.type,
        got.record.plan,
        got.record.did,
        got.record.results,
        got.record.see,
        got.record.prs,
        got.record.subtasks,
        got.record.replies,
        got.record.related,
        got.record.from,
        got.record.target,
        got.record.history,
        got.record.received,
      ],
      [
        "전부 옮길 일",
        "조건 1\n조건 2",
        false,
        "todo",
        "전부 옮긴다",
        "dev",
        [{ heading: "바꿀 곳", text: "가입 화면" }],
        "화면을 고쳤다",
        before.record.results,
        ["가입 화면 › 버튼"],
        ["https://github.com/x/y/pull/7"],
        [{ title: "단계 1", done: false }],
        before.record.replies,
        [],
        null,
        null,
        [],
        { work_id: here, number: full },
      ],
    );
    assert.equal(before.record.replies.length, 1);
    assert.deepEqual(
      got.record.refs,
      before.record.refs.map((ref) =>
        ref.kind === "doc"
          ? {
              kind: "link",
              value: "jipsa://doc/" + doc.document_id,
              title: "여기 · " + doc.name,
            }
          : ref,
      ),
    );
    assert.ok(got.record.refs.some((ref) => ref.title === "스펙 링크"));
    assert.equal(
      got.record.note,
      `메모 한 줄\n관련 Task(여기): #${card} 넘길 일, #${star} 중요한 일\n이어 받은 Task(여기): #${closed} 끝난 일`,
    );
    assert.equal(tasks.read(here, full).record.history.at(-1)?.to, "cancelled");
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a Task sent to another Work takes its open child Tasks along under the received card, leaves closed ones, and needs the person's answer for an important child", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-handover-children-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const app = new Workspace(repo);
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work.id;
    const here = await create("여기"),
      there = await create("저기");
    const tasks = new WorkTasks(repo);
    const parent = tasks.add(here, { title: "부모", criteria: "c" }).number,
      open = tasks.add(here, {
        title: "열린 하위",
        criteria: "c",
        parent,
      }).number,
      closed = tasks.add(here, {
        title: "닫힌 하위",
        criteria: "c",
        parent,
      }).number,
      starred = tasks.add(here, {
        title: "중요한 하위",
        criteria: "c",
        parent,
        important: true,
      }).number;
    tasks.note(here, open, { plan: [{ heading: "바꿀 곳", text: "api.ts" }] });
    tasks.move(here, closed, "done", "커밋 abc", "user");
    const cli = join(__dirname, "../../apps/cli/index.js");
    const send = (...extra: string[]) =>
      JSON.parse(
        spawnSync(
          process.execPath,
          [cli, db, here, "task", "send", String(parent), "저기", ...extra],
          { encoding: "utf8" },
        ).stdout,
      );
    assert.equal(send().error.code, "IMPORTANT_TASK");
    const sent = send("--confirmed", "사용자 11-03: 넘겨도 됨");
    const received = tasks.read(there, sent.sent.number),
      children = tasks.list(there).filter((t) => t.parent === received.number);
    assert.deepEqual(
      children.map((t) => [t.title, t.record.received?.number]).sort(),
      [
        ["열린 하위", open],
        ["중요한 하위", starred],
      ],
    );
    assert.deepEqual(
      children.find((t) => t.title === "열린 하위")!.record.plan,
      [{ heading: "바꿀 곳", text: "api.ts" }],
    );
    assert.deepEqual(
      [open, closed, starred].map((n) => tasks.read(here, n).status),
      ["cancelled", "done", "cancelled"],
    );
    assert.ok(tasks.read(here, open).record.sent);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a card linked to a card in another Work shows on both cards, is unlinked from either side, and a sent card can land under a Story there", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-task-links-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const app = new Workspace(repo);
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work.id;
    const here = await create("여기"),
      there = await create("저기");
    const tasks = new WorkTasks(repo);
    const mine = tasks.add(here, {
      title: "로그인 고치기",
      criteria: "c",
    }).number;
    const story = tasks.add(there, {
      title: "로그인 스토리",
      criteria: "c",
      kind: "story",
    }).number;
    const theirs = tasks.add(there, {
      title: "로그인 확인",
      criteria: "c",
      story,
    }).number;
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) =>
      JSON.parse(
        spawnSync(process.execPath, [cli, db, here, ...args], {
          encoding: "utf8",
        }).stdout,
      );
    assert.deepEqual(
      run("task", "link", String(mine), "저기", String(theirs)).linked,
      [
        {
          work_id: there,
          work: "저기",
          number: theirs,
          title: "로그인 확인",
          status: "todo",
        },
      ],
    );
    run("task", "link", String(mine), "저기", String(theirs));
    assert.match(
      run("task", "link", String(mine), "저기", "abc").error.message,
      /^Write a number for M: abc\nUsage: jipsa task link N WORK M\n/,
    );
    assert.deepEqual(
      tasks.linked(there, theirs).map((l) => [l.work, l.number]),
      [["여기", mine]],
    );
    assert.deepEqual(
      run("task", String(mine)).linked.map((l: { number: number }) => l.number),
      [theirs],
    );
    assert.match(
      run("task", "link", String(mine), "여기", String(mine)).error.message,
      /Link a card in the same Work/,
    );
    tasks.link(there, theirs, "여기", mine, false);
    assert.deepEqual(tasks.linked(here, mine), []);
    assert.equal(run("task", String(mine)).linked, undefined);
    tasks.link(here, mine, "저기", theirs);
    repo.update("works", { id: there }, { status: "done" });
    for (const into of [
      () => tasks.link(here, mine, there, theirs),
      () => tasks.send(here, mine, there),
    ])
      assert.throws(into, (e: any) => e.code === "WORK_DONE");
    tasks.link(here, mine, there, theirs, false);
    assert.deepEqual(tasks.linked(here, mine), []);
    repo.update("works", { id: there }, { status: "active" });
    const sent = run(
      "task",
      "send",
      String(mine),
      "저기",
      "--story",
      String(story),
    );
    assert.equal(tasks.read(there, sent.sent.number).story, story);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("board and task with --work read another Work by name, even from a conversation without a Work, and never write", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-read-other-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    let mine = "",
      other = "",
      card = 0;
    try {
      const app = new Workspace(repo);
      const create = async (title: string) =>
        (
          await app.dispatch("create_work", {
            title,
            brief: "b",
            references: [],
          })
        ).work.id;
      mine = await create("내 업무");
      other = await create("남의 업무");
      const tasks = new WorkTasks(repo);
      tasks.add(mine, { title: "내 카드", criteria: "c" });
      card = tasks.add(other, { title: "남의 카드", criteria: "c" }).number;
    } finally {
      repo.close();
    }
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (given: string, ...args: string[]) => {
      const r = spawnSync(process.execPath, [cli, db, given, ...args], {
        encoding: "utf8",
      });
      return { exit: r.status, out: JSON.parse(r.stdout || r.stderr) };
    };
    const board = run(mine, "board", "--work", "남의 업무");
    assert.equal(board.out.work, "남의 업무");
    assert.ok(JSON.stringify(board.out).includes("남의 카드"));
    assert.ok(!JSON.stringify(board.out).includes("내 카드"));
    assert.match(
      String(board.out.next),
      /task N --work "남의 업무"/,
      "the board of another Work tells the AI to read its cards with --work, not as this Work's cards",
    );
    const read = run("", "task", String(card), "--work", other);
    assert.equal(read.out.title, "남의 카드");
    assert.equal(read.out.link, `jipsa://task/${other}/${card}`);
    assert.equal(run(mine, "task", "1").out.title, "내 카드");
    assert.equal(
      run(mine, "board", "--work", "없는 업무").out.error.code,
      "WORK_NOT_FOUND",
    );
    assert.notEqual(
      run(mine, "task", "move", String(card), "doing", "--work", other).exit,
      0,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("task find looks through every Work's cards, even without a Work, and task copy brings one into this Work linked to the original, which stays untouched", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-find-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const app = new Workspace(repo);
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work.id;
    const here = await create("여기"),
      there = await create("저기");
    const tasks = new WorkTasks(repo);
    const original = tasks.add(there, {
      title: "운영 문서에 API 목록 보이게 하기",
      criteria: "목록이 보인다",
      why: "연동할 API를 볼 수 없다",
      due: "2026-12-20",
      ticket: "PROJ-1234",
    }).number;
    tasks.note(there, original, {
      did: "커밋 3f9a2c1e",
      plan: [{ heading: "바꿀 곳", text: "설정 2줄" }],
    });
    tasks.add(here, { title: "다른 일", criteria: "c" });
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (work: string, ...args: string[]) =>
      JSON.parse(
        spawnSync(process.execPath, [cli, db, work, ...args], {
          encoding: "utf8",
        }).stdout,
      );
    const found = run("", "task", "find", "proj-1234");
    assert.deepEqual(found.tasks, [
      {
        work: "저기",
        work_id: there,
        number: original,
        kind: "task",
        title: "운영 문서에 API 목록 보이게 하기",
        status: "todo",
        story: null,
        story_title: null,
        found: "record",
        link: `jipsa://task/${there}/${original}`,
        updated: repo.rows("work_tasks", {
          work_id: there,
          number: original,
        })[0].updated,
      },
    ]);
    assert.equal(
      run(here, "task", "find", "  3F9A2C1E   목록  ").tasks.length,
      1,
    );
    assert.deepEqual(run(here, "task", "find", "없는말").tasks, []);
    const copied = run(here, "task", "copy", String(original), "저기");
    const mine = tasks.read(here, copied.number);
    assert.deepEqual(
      [
        mine.title,
        mine.criteria,
        mine.record.why,
        mine.record.ticket,
        mine.record.due,
        mine.record.plan,
        mine.status,
      ],
      [
        "운영 문서에 API 목록 보이게 하기",
        "목록이 보인다",
        "연동할 API를 볼 수 없다",
        "PROJ-1234",
        "2026-12-20",
        [{ heading: "바꿀 곳", text: "설정 2줄" }],
        "todo",
      ],
    );
    assert.match(mine.record.note, /저기 #\d+에서 복사함.*3f9a2c1e/);
    assert.deepEqual(
      tasks.linked(here, copied.number).map((l) => [l.work, l.number]),
      [["저기", original]],
    );
    assert.equal(tasks.read(there, original).status, "todo");
    const story = run(there, "story", "add", "묶음", "--criteria", "c").number;
    assert.equal(
      tasks.read(here, run(here, "task", "copy", String(story), "저기").number)
        .important,
      true,
    );
    assert.ok(run(here, "task", "copy", "1", "여기").error);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("task find tells when each card last changed", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-find-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const work = (
      await new Workspace(repo).dispatch("create_work", {
        title: "여기",
        brief: "b",
        references: [],
      })
    ).work.id;
    const tasks = new WorkTasks(repo);
    tasks.add(work, { title: "찾을 일", criteria: "c" });
    repo.update(
      "work_tasks",
      { work_id: work, number: 1 },
      { updated: 1700000000 },
    );
    assert.equal(tasks.find("찾을").tasks[0].updated, 1700000000);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("task find matches what a card says, not the names of its stored fields", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-find-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const work = (
      await new Workspace(repo).dispatch("create_work", {
        title: "여기",
        brief: "b",
        references: [],
      })
    ).work.id;
    const tasks = new WorkTasks(repo);
    tasks.add(work, { title: "다른 일", criteria: "c", why: "이유" });
    assert.deepEqual(tasks.find("why").tasks, []);
    assert.deepEqual(tasks.find("null").tasks, []);
    assert.equal(tasks.find("이유").tasks[0].found, "why");
    const today = new Date().toLocaleDateString("sv-SE");
    assert.ok(
      tasks.find(undefined, today).tasks.some((t) => t.title === "다른 일"),
      "cards changed on a day are found across Works without a word",
    );
    assert.deepEqual(tasks.find("이유", "2020-01-01").tasks, []);
    assert.throws(() => tasks.find(undefined, "어제"), /바뀐 날은/);
    tasks.add(work, { title: "묶음", criteria: "c", kind: "story" });
    tasks.add(work, { title: "안쪽 2 카드", criteria: "c", story: 2 });
    assert.deepEqual(
      tasks
        .find("#3")
        .tasks.map((t) => [t.number, t.found, t.story, t.story_title]),
      [[3, "number", 2, "묶음"]],
    );
    assert.deepEqual(
      tasks.find("2").tasks.map((t) => [t.number, t.found]),
      [
        [2, "number"],
        [3, "title"],
      ],
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
