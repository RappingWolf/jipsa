import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFile, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { SqliteRepository, schemaVersion } from "../../packages/persistence";
import {
  DocumentList,
  Workspace,
  WorkDocuments,
  WorkTasks,
  taskReply,
} from "../../packages/application";
import { WorkTask, taskCount } from "../../packages/tasks";
import { commands } from "../../packages/contracts";
import { downgradeSql } from "./database";
import { removeTemp } from "./temp";

const report = {
  did: "한 일",
  results: [{ line: 1, state: "met", text: "확인함" }],
  see: ["업무 보드"],
};

test("Work Tasks are numbered per Work, moved with evidence, kept closed and recorded through the Work CLI", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-tasks-"));
  const db = join(dir, "work.db");
  let repo = new SqliteRepository(db);
  try {
    const app = new Workspace(repo);
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work;
    const work = await create("Work"),
      other = await create("Other");
    const tasks = new WorkTasks(repo);
    const file = join(dir, "spec.md");
    writeFileSync(file, "# spec");
    const spec = new WorkDocuments(repo).register(work.id, "spec", file);
    const foreign = new WorkDocuments(repo).register(other.id, "spec", file);

    assert.deepEqual(
      tasks.add(work.id, { title: " 첫 일 ", criteria: "확인 1" }),
      { number: 1, status: "todo" },
    );
    assert.deepEqual(
      tasks.add(work.id, {
        title: "둘째",
        criteria: "확인 2",
        status: "backlog",
      }),
      { number: 2, status: "backlog" },
    );
    assert.deepEqual(
      tasks.add(other.id, { title: "다른 업무", criteria: "확인" }),
      { number: 1, status: "todo" },
    );
    assert.throws(
      () => tasks.add("deleted-work", { title: "없는 업무", criteria: "c" }),
      /업무를 찾을 수 없습니다/,
    );
    for (const input of [
      { title: "", criteria: "c" },
      { title: "t", criteria: "c", status: "review" },
      { title: "t", criteria: "c", status: "done" },
    ])
      assert.throws(() => tasks.add(work.id, input));
    assert.throws(
      () => tasks.read(other.id, 2),
      (e: any) => e.code === "TASK_NOT_FOUND",
    );

    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) => {
      const r = spawnSync(process.execPath, [cli, db, work.id, ...args], {
        encoding: "utf8",
      });
      return { exit: r.status, out: JSON.parse(r.stdout) };
    };
    const error = (...args: string[]) => {
      const r = run(...args);
      assert.equal(r.exit, 2);
      return r.out.error;
    };
    const { next: cliNext, ...cliAdded } = run(
      "task",
      "add",
      "CLI 일",
      "--criteria",
      "보드에 보인다",
      "--why",
      "카드만 보고 무슨 일인지 알게 한다",
      "--important",
      "yes",
    ).out;
    assert.deepEqual(cliAdded, {
      number: 3,
      status: "todo",
      link: "jipsa://task/3",
    });
    assert.match(cliNext, / jipsa task note 3 --plan /);
    assert.equal(run("task", "3").out.link, "jipsa://task/3");
    assert.match(
      error("task", "add", "x", "--criteria", "c", "--important", "no").message,
      /accepts only yes/,
    );
    assert.match(error("task").message, /task add TITLE/);
    assert.match(error("task", "add").message, /task add TITLE/);
    assert.match(
      error("task", "move", "3", "doing", "--evidence").message,
      /--evidence/,
    );
    assert.deepEqual(run("task", "move", "3", "doing").out, {
      number: 3,
      status: "doing",
    });
    assert.match(error("task", "move", "3", "review").message, /evidence/);
    assert.equal(
      error("task", "move", "3", "done", "--evidence", "커밋 abc").code,
      "IMPORTANT_TASK",
    );
    assert.match(
      error("task", "move", "3", "review", "--evidence", "커밋 abc").message,
      /Write what you did: task note 3 --did/,
    );
    for (const args of [
      ["--met", "2", "x"],
      ["--met", "1", "a", "--decide", "1", "b"],
      ["--met", "1"],
      ["--met", "1", " "],
      ["--see", " "],
      ["--answer", "답"],
    ])
      error("task", "note", "3", ...args);
    run(
      "task",
      "note",
      "3",
      "--did",
      "보드 카드를 만들었다",
      "--met",
      "1",
      "보드에서 3번 카드를 봤다",
      "--see",
      "업무 보드 › 3번 카드",
    );
    assert.deepEqual(
      run(
        "task",
        "move",
        "3",
        "review",
        "--evidence",
        "커밋 abc · npm test 통과",
      ).out,
      { number: 3, status: "review" },
    );
    run(
      "task",
      "note",
      "1",
      "--did",
      "한 일",
      "--met",
      "1",
      "확인함",
      "--see",
      "업무 보드",
    );
    assert.deepEqual(
      run("task", "move", "1", "done", "--evidence", "테스트 통과").out,
      { number: 1, status: "done" },
    );
    assert.equal(error("task", "move", "1", "doing").code, "TASK_CLOSED");
    assert.equal(
      error("task", "move", "2", "review", "--evidence", "x").code,
      "NOT_IMPORTANT",
    );
    assert.equal(error("task", "move", "9", "doing").code, "TASK_NOT_FOUND");
    assert.deepEqual(run("task", "flag", "2", "범위를 정해 주세요").out, {
      number: 2,
      blocked: "범위를 정해 주세요",
    });

    const noted = run(
      "task",
      "note",
      "3",
      "--pr",
      "https://github.com/x/y/pull/1",
      "--pr",
      "https://github.com/x/y/pull/2",
      "--doc",
      spec.document_id,
      "--append",
      "DB 백업 확인",
      "--append",
      "#1 먼저 설치",
    ).out;
    assert.deepEqual(noted.record, {
      why: "카드만 보고 무슨 일인지 알게 한다",
      did: "보드 카드를 만들었다",
      results: [{ line: 1, state: "met", text: "보드에서 3번 카드를 봤다" }],
      see: ["업무 보드 › 3번 카드"],
      plan: [],
      note: "DB 백업 확인\n#1 먼저 설치",
      prs: ["https://github.com/x/y/pull/1", "https://github.com/x/y/pull/2"],
      pr_states: {},
      refs: [{ kind: "doc", value: spec.document_id, title: "" }],
      related: [],
      replies: [],
      history: noted.record.history,
      subtasks: [],
      type: "general",
      target: null,
      criteria_confirmed: "",
      tags: [],
      from: null,
      due: "",
      ticket: "",
      deploy_note: "",
      merged: [],
      images: [],
    });
    assert.deepEqual(
      run("task", "note", "3", "--pr", "https://github.com/x/y/pull/1").out
        .record.prs,
      ["https://github.com/x/y/pull/1", "https://github.com/x/y/pull/2"],
    );
    const renamed = run(
      "task",
      "note",
      "3",
      "--title",
      "CLI로 만든 일",
      "--why",
      "제목과 이유를 고친다",
    ).out;
    assert.equal(renamed.title, "CLI로 만든 일");
    assert.equal(renamed.record.why, "제목과 이유를 고친다");
    assert.match(
      error("task", "note", "3", "--judgment", "판단").message,
      /^Unknown option: --judgment\nUsage: jipsa task note N /,
    );
    assert.equal(renamed.record.note, "DB 백업 확인\n#1 먼저 설치");
    for (const args of [
      ["--pr", "ftp://x"],
      ["--doc", foreign.document_id],
      ["--doc", "spec"],
      ["--append", "a\rb"],
      ["--criteria", ""],
      ["--title", ""],
      ["--why", "a\u0007b"],
      ["--status", "done"],
    ])
      error("task", "note", "3", ...args);
    assert.equal(
      error("task", "note", "3", "--criteria", "바뀐 조건").code,
      "IMPORTANT_TASK",
    );

    const { next: boardNext, ...board } = run("board").out;
    assert.match(boardNext, /task add/);
    assert.deepEqual(board, {
      work: "Work",
      stories: [],
      tasks: [
        {
          number: 2,
          title: "둘째",
          status: "backlog",
          important: false,
          blocked: "범위를 정해 주세요",
          criteria: "확인 2",
          story: null,
          type: "general",
        },
        {
          number: 3,
          title: "CLI로 만든 일",
          status: "review",
          important: true,
          blocked: null,
          criteria: "보드에 보인다",
          story: null,
          type: "general",
        },
      ],
      done: [{ number: 1, title: "첫 일" }],
      cancelled: [],
    });
    const third = run("task", "3").out;
    assert.equal(third.version, 6);
    assert.equal(third.evidence, "커밋 abc · npm test 통과");
    assert.equal(third.done_at, null);
    run("tag", "add", "3", "backend");
    const tagged = run("task", "3").out;
    for (const unchanged of [
      ["task", "note", "3"],
      ["task", "note", "3", "--type", "general"],
      ["task", "flag", "3", ""],
      ["tag", "add", "3", "backend"],
      ["tag", "remove", "3", "absent"],
    ]) {
      run(...unchanged);
      const after = run("task", "3").out;
      assert.deepEqual(
        [after.version, after.updated],
        [tagged.version, tagged.updated],
        unchanged.join(" "),
      );
    }
    const first = tasks.read(work.id, 1);
    assert.equal(first.done_by, "cli");
    assert.ok(first.done_at);
    assert.equal(first.record.why, "");
    repo.update(
      "work_tasks",
      { work_id: work.id, number: 2 },
      { record_json: "{}" },
    );
    assert.equal(tasks.read(work.id, 2).record.why, "");
    assert.equal(run("task", "flag", "2", "").out.blocked, null);
    assert.equal(
      tasks.move(work.id, 1, "doing", undefined, "user").status,
      "doing",
    );
    assert.equal(tasks.read(work.id, 1).done_at, null);
    assert.deepEqual(
      tasks.list(other.id).map((t) => t.title),
      ["다른 업무"],
    );
    repo.close();

    const old = new DatabaseSync(db);
    old.exec(downgradeSql(17, "DROP TABLE work_tasks;"));
    old.close();
    try {
      assert.equal(error("board").code, "VERSION_MISMATCH");
    } finally {
      repo = new SqliteRepository(db);
    }
    assert.equal(new WorkDocuments(repo).list(work.id).length, 1);
    assert.deepEqual(new WorkTasks(repo).list(work.id), []);
    assert.ok(
      readdirSync(dir).some((name) =>
        name.startsWith(`work.db.before-v${schemaVersion}-`),
      ),
    );
    const check = new DatabaseSync(db, { readOnly: true });
    try {
      assert.equal(
        check.prepare("PRAGMA user_version").get()?.user_version,
        schemaVersion,
      );
    } finally {
      check.close();
    }
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("the screen edits a Task as the user, keeps what the user sent on it, refuses stale versions and counts Work progress without the backlog", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-task-edit-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const app = new Workspace(repo);
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work;
    const work = await create("Work");
    await create("Other");
    const tasks = new WorkTasks(repo);
    const file = join(dir, "spec.md");
    writeFileSync(file, "# spec");
    const spec = new WorkDocuments(repo).register(work.id, "spec", file);
    tasks.add(work.id, { title: "설치", criteria: "설치됨", important: true });
    tasks.add(work.id, { title: "나중", criteria: "c", status: "backlog" });
    tasks.note(work.id, 1, report);
    tasks.move(work.id, 1, "review", "로그 확인", "cli");
    const current = tasks.read(work.id, 1);
    const input = {
      title: " 운영 설치 ",
      why: "운영에서 새 저장 구조가 실제로 도는지 사람이 확인한다",
      plan: [{ heading: "할 것", text: "운영 설치를 확인한다" }],
      criteria: "설치 로그가 있다",
      status: "done",
      evidence: current.evidence,
      important: true,
      blocked: "",
      prs: ["https://github.com/x/y/pull/3", "https://github.com/x/y/pull/3"],
      note: "#2 다음\n백업 확인",
      refs: [{ kind: "doc", value: spec.document_id, title: "스펙" }],
    };
    const done = tasks.edit(work.id, 1, current.version, input);
    assert.equal(done.title, "운영 설치");
    assert.equal(done.status, "done");
    assert.equal(done.done_by, "user");
    assert.equal(done.evidence, "로그 확인");
    assert.deepEqual(done.record, {
      why: "운영에서 새 저장 구조가 실제로 도는지 사람이 확인한다",
      did: "한 일",
      results: [],
      see: ["업무 보드"],
      plan: [{ heading: "할 것", text: "운영 설치를 확인한다" }],
      note: "#2 다음\n백업 확인",
      prs: ["https://github.com/x/y/pull/3"],
      pr_states: {},
      refs: [{ kind: "doc", value: spec.document_id, title: "스펙" }],
      related: [],
      replies: [],
      history: done.record.history,
      subtasks: [],
      type: "general",
      target: null,
      criteria_confirmed: "",
      tags: [],
      from: null,
      due: "",
      ticket: "",
      deploy_note: "",
      merged: [],
      images: [],
    });
    assert.throws(
      () => tasks.edit(work.id, 1, current.version, input),
      (e: any) => e.code === "CONFLICT",
    );
    const changed = tasks.edit(work.id, 1, done.version, {
      ...input,
      important: false,
      blocked: "질문",
      prs: [],
      refs: [],
    });
    assert.equal(changed.important, false);
    assert.equal(changed.blocked, "질문");
    assert.deepEqual(changed.record.prs, []);
    assert.equal(changed.done_at, done.done_at);
    for (const bad of [
      { title: "" },
      { status: "closed" },
      { prs: ["ftp://x"] },
      { prs: ["C:\\repo\\pr.md"] },
      { refs: [{ kind: "link", value: "C:\\repo\\a.md", title: "" }] },
      { refs: [{ kind: "doc", value: "spec", title: "" }] },
      { note: "a\rb" },
      { why: "a\u0007b" },
      { plan: [{ heading: "", text: "x" }] },
    ])
      assert.throws(() =>
        tasks.edit(work.id, 1, changed.version, { ...input, ...bad }),
      );
    assert.equal(tasks.read(work.id, 1).version, changed.version);
    const replied = tasks.reply(work.id, 1, "done", " 화면에서 확인 ");
    assert.deepEqual(
      replied.record.replies.map(({ kind, text }) => [kind, text]),
      [["done", "화면에서 확인"]],
    );
    assert.ok(replied.record.replies[0].at >= replied.created);
    assert.equal(tasks.reply(work.id, 1, "done", " ").record.replies.length, 1);
    assert.throws(() => tasks.reply(work.id, 1, "other", "x"));
    assert.deepEqual(
      tasks.note(work.id, 1, { append: ["남김"] }).record.replies,
      replied.record.replies,
    );
    assert.deepEqual(
      tasks.edit(work.id, 1, tasks.read(work.id, 1).version, input).record
        .replies,
      replied.record.replies,
    );
    assert.deepEqual(
      Object.fromEntries(
        (await app.dispatch("list", {})).works.map((w: any) => [
          w.title,
          w.tasks,
        ]),
      ),
      { Work: { done: 1, total: 1 }, Other: { done: 0, total: 0 } },
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Tasks waiting on a person come from every Work that is neither on hold nor completed, oldest first, show when an answer was put in, and replies are worded for the conversation", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-task-attention-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const app = new Workspace(repo);
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work;
    const one = await create("One"),
      two = await create("Two");
    const tasks = new WorkTasks(repo);
    for (const work of [one, two])
      for (const title of ["a", "b", "c"])
        tasks.add(work.id, { title, criteria: "c" });
    const afterChange = async () => {
      const changed = tasks.read(two.id, 2).updated;
      while (Date.now() / 1000 <= changed)
        await new Promise((resolve) => setTimeout(resolve, 1));
    };
    tasks.flag(two.id, 2, "질문");
    await afterChange();
    tasks.note(one.id, 1, { important: true, ...report });
    tasks.move(one.id, 1, "review", "근거", "cli");
    tasks.flag(one.id, 3, "끝난 일의 질문");
    tasks.note(one.id, 3, report);
    tasks.move(one.id, 3, "done", "근거", "cli");
    assert.deepEqual(
      tasks.attention().map((t) => [t.work_id, t.number, t.status, t.blocked]),
      [
        [two.id, 2, "todo", "질문"],
        [one.id, 1, "review", null],
      ],
    );
    const answered = () =>
      tasks.attention().find((t) => t.work_id === two.id)!.answered;
    assert.equal(answered(), false);
    tasks.reply(two.id, 2, "answer", "화면만");
    assert.equal(answered(), true);
    assert.equal(tasks.read(two.id, 2).record.replies.at(-1)?.question, "질문");
    await afterChange();
    tasks.flag(two.id, 2, "새 질문");
    assert.equal(answered(), false);
    await app.dispatch("work_status", {
      work_id: two.id,
      status: "done",
      version: 1,
    });
    assert.deepEqual(
      tasks.attention().map((t) => t.work_id),
      [one.id],
    );
    await app.dispatch("work_status", {
      work_id: one.id,
      status: "paused",
      version: 1,
    });
    assert.deepEqual(tasks.attention(), []);
    assert.equal(
      taskReply("answer", 4, " 범위는 화면만 ", "ko"),
      'Task #4 막힘에 대한 답입니다: 범위는 화면만\njipsa task 4로 Task를 다시 읽고, 답을 반영했으면 jipsa task flag 4 ""로 막힘을 푼 뒤 이어가세요. 답이 기존 결정이나 범위를 바꾸면 관련 문서도 고치세요.',
    );
    assert.equal(
      taskReply("question", 2, " 화면 증거는 어디 있나요 ", "ko"),
      'Task #2에 대해 보낸 글입니다: 화면 증거는 어디 있나요\njipsa task 2로 다시 읽으세요. 질문이면 대화에서 답하고 같은 답을 카드에도 짧게 적으세요: jipsa task note 2 --answer "답 내용". 할 일이면 하고, 한 일을 jipsa task note 2로 카드에 남기세요. 상태는 평소 규칙대로 옮기고, 닫힌 카드면 jipsa task add "요약" --from 2로 이어 올리세요.',
    );
    assert.match(
      taskReply("question", 5, "관련 PR은 #44입니다", "ko", true),
      /^스토리 #5에 대해 보낸 글입니다: 관련 PR은 #44입니다\n/,
    );
    assert.match(
      taskReply("question", 5, "Link PR 44", "en", true),
      /^Message about Story #5: Link PR 44\nRe-read it with jipsa task 5\. If it is a question, .+ If it is a request, do it and record what you did on the card with jipsa task note 5\. Move its status by the usual rules; if the card is closed, add the follow-up with jipsa task add "Summary" --from 5\.$/,
    );
    assert.match(
      taskReply("return", 2, "근거가 계획뿐입니다", "en"),
      /^Changes requested on Task #2\. Reason: 근거가 계획뿐입니다\n/,
    );
    assert.equal(
      taskReply("cancel", 3, "방향이 바뀜", "ko"),
      "사람이 Task #3을 취소했습니다. 이유: 방향이 바뀜\n이 카드의 일은 멈추고, 여기에 기대던 Task가 있으면 보드를 고치세요.",
    );
    for (const [kind, number, text] of [
      ["answer", 4, " "],
      ["question", 2, ""],
      ["return", 0, "이유"],
      ["other", 1, "x"],
      ["answer", 1, "a\rb"],
    ] as const)
      assert.throws(() => taskReply(kind, number, text, "ko"));
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a Task closed as cancelled needs a reason, needs the person's answer when important and leaves progress and my decisions", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-task-cancel-"));
  const db = join(dir, "work.db");
  let repo = new SqliteRepository(db);
  try {
    const work = (
      await new Workspace(repo).dispatch("create_work", {
        title: "Work",
        brief: "b",
        references: [],
      })
    ).work;
    const tasks = new WorkTasks(repo);
    tasks.add(work.id, {
      title: "하지 않을 일",
      criteria: "c",
      status: "todo",
    });
    tasks.add(work.id, {
      title: "중요한 일",
      criteria: "c",
      status: "doing",
      important: true,
    });
    tasks.add(work.id, { title: "할 일", criteria: "c", status: "todo" });
    tasks.flag(work.id, 1, "정말 할까요?");
    assert.throws(
      () => tasks.move(work.id, 1, "cancelled", undefined, "cli"),
      /이유/,
    );
    assert.throws(
      () => tasks.move(work.id, 1, "cancelled", " ", "user"),
      /이유/,
    );
    assert.throws(
      () => tasks.move(work.id, 2, "cancelled", "필요 없어짐", "cli"),
      { code: "IMPORTANT_TASK" },
    );
    tasks.move(work.id, 1, "cancelled", "Spec 하나로 가기로 함", "cli");
    tasks.move(work.id, 2, "cancelled", "사용자가 접음", "user");
    const first = tasks.read(work.id, 1);
    assert.equal(first.done_by, "cli");
    assert.ok(first.done_at);
    assert.deepEqual(taskCount(tasks.list(work.id)), { done: 0, total: 1 });
    assert.deepEqual(tasks.attention(), []);
    assert.deepEqual(tasks.board(work.id).cancelled, [
      { number: 1, title: "하지 않을 일", evidence: "Spec 하나로 가기로 함" },
      { number: 2, title: "중요한 일", evidence: "사용자가 접음" },
    ]);
    assert.deepEqual(
      tasks.board(work.id).tasks.map((t) => t.number),
      [3],
    );
    repo.close();

    const old = new DatabaseSync(db);
    old.exec(
      downgradeSql(
        20,
        `ALTER TABLE work_tasks RENAME TO tasks_v21;
      CREATE TABLE work_tasks (
        work_id TEXT NOT NULL REFERENCES works(id), number INTEGER NOT NULL CHECK(number > 0),
        title TEXT NOT NULL, criteria TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('backlog','todo','doing','review','done')),
        important INTEGER NOT NULL DEFAULT 0 CHECK(important IN (0,1)),
        blocked TEXT, evidence TEXT NOT NULL DEFAULT '', record_json TEXT NOT NULL DEFAULT '{}',
        done_by TEXT CHECK(done_by IN ('user','cli')), done_at REAL,
        version INTEGER NOT NULL DEFAULT 1, created REAL NOT NULL, updated REAL NOT NULL,
        PRIMARY KEY(work_id,number)
      );
      INSERT INTO work_tasks SELECT work_id,number,title,criteria,status,important,blocked,evidence,record_json,done_by,done_at,version,created,updated FROM tasks_v21 WHERE status != 'cancelled';
      DROP TABLE tasks_v21;`,
      ),
    );
    old.close();
    repo = new SqliteRepository(db);
    const migrated = new WorkTasks(repo);
    assert.deepEqual(
      migrated.list(work.id).map((t) => [t.title, t.kind, t.story]),
      [["할 일", "task", null]],
    );
    assert.equal(
      migrated.move(
        work.id,
        3,
        "cancelled",
        "판을 올린 뒤에도 취소된다",
        "user",
      ).status,
      "cancelled",
    );
    assert.ok(
      readdirSync(dir).some((name) =>
        name.startsWith(`work.db.before-v${schemaVersion}-`),
      ),
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("what the person sends from a Task card is kept on it and moves it without the card's version", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-task-reply-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "Work",
      brief: "b",
      references: [],
    });
    const tasks = new WorkTasks(repo);
    tasks.add(work.id, { title: "검토할 일", criteria: "c", important: true });
    tasks.note(work.id, 1, report);
    tasks.move(work.id, 1, "review", "커밋 abc", "cli");
    const opened = tasks.read(work.id, 1);
    tasks.note(work.id, 1, { append: ["AI가 그사이 고침"] });
    assert.equal(
      tasks.reply(work.id, 1, "question", "근거가 어디 있나요").status,
      "review",
    );
    const returned = tasks.reply(work.id, 1, "return", "화면 근거가 없습니다");
    assert.equal(returned.status, "doing");
    assert.equal(returned.record.note, "AI가 그사이 고침");
    assert.ok(returned.version > opened.version + 1);
    assert.throws(() => tasks.reply(work.id, 1, "cancel", " "), /이유/);
    const cancelled = tasks.reply(work.id, 1, "cancel", "범위에서 뺌");
    assert.deepEqual(
      [cancelled.status, cancelled.evidence, cancelled.done_by],
      ["cancelled", "범위에서 뺌", "user"],
    );
    assert.deepEqual(
      cancelled.record.replies.map((r) => r.kind),
      ["question", "return", "cancel"],
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

function form(t: WorkTask) {
  return {
    title: t.title,
    why: t.record.why,
    plan: t.record.plan,
    criteria: t.criteria,
    status: t.status,
    evidence: t.evidence,
    important: t.important,
    blocked: t.blocked ?? "",
    prs: t.record.prs,
    note: t.record.note,
    refs: t.record.refs,
    story: t.story,
    subtasks: t.record.subtasks,
  };
}

test("Stories hold a Work's Tasks one level deep, take Tasks only while open, stay out of the Work count and are listed apart on the board", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-task-stories-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const app = new Workspace(repo);
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work;
    const work = await create("Work"),
      other = await create("Other");
    const tasks = new WorkTasks(repo);
    tasks.add(work.id, {
      title: "가입",
      criteria: "새 사용자가 가입한다",
      kind: "story",
      important: true,
    });
    tasks.add(work.id, { title: "가입 화면", criteria: "c", story: 1 });
    tasks.add(work.id, { title: "따로 할 일", criteria: "c" });
    tasks.add(other.id, {
      title: "다른 업무 스토리",
      criteria: "c",
      kind: "story",
    });
    for (const [input, message] of [
      [{ story: 3 }, /#3은 스토리가 아닙니다/],
      [{ story: 9 }, /찾을 수 없습니다/],
      [{ story: 1, kind: "story" }, /스토리 안에 스토리/],
    ] as const)
      assert.throws(
        () => tasks.add(work.id, { title: "x", criteria: "c", ...input }),
        message,
      );
    assert.throws(
      () => tasks.add(other.id, { title: "x", criteria: "c", story: 2 }),
      /찾을 수 없습니다/,
    );
    assert.equal(tasks.note(work.id, 3, { story: 1 }).story, 1);
    assert.throws(
      () => tasks.note(work.id, 1, { story: 1 }),
      /스토리 안에 스토리/,
    );
    const third = tasks.read(work.id, 3);
    assert.equal(
      tasks.edit(work.id, 3, third.version, { ...form(third), story: null })
        .story,
      null,
    );
    assert.deepEqual(tasks.board(work.id), {
      stories: [
        {
          number: 1,
          title: "가입",
          status: "todo",
          important: true,
          blocked: null,
          criteria: "새 사용자가 가입한다",
        },
      ],
      tasks: [
        {
          number: 2,
          title: "가입 화면",
          status: "todo",
          important: false,
          blocked: null,
          criteria: "c",
          story: 1,
          type: "general",
        },
        {
          number: 3,
          title: "따로 할 일",
          status: "todo",
          important: false,
          blocked: null,
          criteria: "c",
          story: null,
          type: "general",
        },
      ],
      done: [],
      cancelled: [],
    });
    assert.deepEqual(
      (await app.dispatch("list", {})).works.find((w: any) => w.id === work.id)
        .tasks,
      { done: 0, total: 2 },
    );
    tasks.note(work.id, 1, report);
    tasks.move(work.id, 1, "review", "가입까지 확인", "cli");
    assert.deepEqual(
      tasks.attention().map((t) => [t.number, t.kind]),
      [[1, "story"]],
    );
    tasks.reply(work.id, 1, "done", "");
    assert.throws(
      () => tasks.add(work.id, { title: "x", criteria: "c", story: 1 }),
      /닫힌 스토리/,
    );
    assert.throws(() => tasks.note(work.id, 3, { story: 1 }), /닫힌 스토리/);
    const second = tasks.read(work.id, 2);
    assert.equal(tasks.edit(work.id, 2, second.version, form(second)).story, 1);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a Task keeps sub-tasks as a checklist, reaches review or done only once every one is ticked, and a Story has none", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-task-subtasks-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "Work",
      brief: "b",
      references: [],
    });
    const tasks = new WorkTasks(repo);
    tasks.add(work.id, { title: "로그인", criteria: "c", important: true });
    tasks.add(work.id, { title: "가입", criteria: "c", kind: "story" });
    tasks.add(work.id, { title: "버릴 일", criteria: "c" });
    assert.deepEqual(
      tasks.note(work.id, 1, { subtasks: ["API", "화면"] }).record.subtasks,
      [
        { title: "API", done: false },
        { title: "화면", done: false },
      ],
    );
    assert.throws(
      () => tasks.note(work.id, 1, { subtasksDone: [3] }),
      /체크리스트 3번이 없습니다/,
    );
    assert.deepEqual(
      tasks
        .note(work.id, 1, { subtasksDone: [1] })
        .record.subtasks.map((s) => s.done),
      [true, false],
    );
    tasks.note(work.id, 1, report);
    assert.throws(
      () => tasks.move(work.id, 1, "review", "로그인 확인", "cli"),
      (e: any) => e.code === "OPEN_SUBTASKS" && e.message.endsWith(": 화면"),
    );
    assert.throws(
      () => tasks.note(work.id, 2, { subtasks: ["x"] }),
      /스토리에는 체크리스트/,
    );
    const first = tasks.read(work.id, 1);
    assert.throws(
      () =>
        tasks.edit(work.id, 1, first.version, {
          ...form(first),
          status: "done",
        }),
      (e: any) => e.code === "OPEN_SUBTASKS",
    );
    assert.throws(
      () =>
        tasks.edit(work.id, 1, first.version, {
          ...form(first),
          subtasks: "API",
        }),
      /목록으로/,
    );
    const done = tasks.edit(work.id, 1, first.version, {
      ...form(first),
      status: "done",
      subtasks: [
        { title: "API", done: true },
        { title: "화면", done: true },
      ],
    });
    assert.equal(done.status, "done");
    assert.throws(
      () => tasks.note(work.id, 1, { subtasks: ["더 할 일"] }),
      (e: any) => e.code === "OPEN_SUBTASKS",
    );
    tasks.note(work.id, 3, { subtasks: ["남은 단계"] });
    assert.equal(
      tasks.move(work.id, 3, "cancelled", "하지 않기로 함", "cli").status,
      "cancelled",
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the Work CLI makes Stories that the AI closes with evidence alone, puts Tasks under them and takes them out with none", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-story-cli-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "Work",
      brief: "b",
      references: [],
    });
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) =>
      JSON.parse(
        spawnSync(process.execPath, [cli, db, work.id, ...args], {
          encoding: "utf8",
        }).stdout,
      );
    const added = run(
      "story",
      "add",
      "결제",
      "--criteria",
      "카드로 결제한다",
      "--why",
      "가입한 사람이 바로 산다",
    );
    assert.deepEqual(
      [added.number, added.status, added.link],
      [1, "todo", "jipsa://task/1"],
    );
    assert.match(
      added.next,
      /^So another conversation can continue from this card alone.* jipsa task note 1 --plan "title" "content"/,
    );
    const card = run(
      "task",
      "add",
      "카드 입력",
      "--criteria",
      "c",
      "--story",
      "1",
    );
    assert.deepEqual([card.number, card.status], [2, "todo"]);
    assert.match(card.next, / jipsa task note 2 --plan /);
    run("task", "add", "영수증", "--criteria", "c");
    assert.equal(run("task", "note", "3", "--story", "1").story, 1);
    assert.match(
      run("task", "add", "x", "--criteria", "c", "--story", "x").error.message,
      /positive integer/,
    );
    assert.match(
      run("story", "add", "x", "--criteria", "c", "--important", "yes").error
        .message,
      /^Usage: jipsa story add TITLE \[--criteria TEXT\]\.\.\. \[--why TEXT\] \[--status backlog\|todo\|doing\]$/m,
    );
    const story = run("task", "1");
    assert.deepEqual(
      [story.kind, story.important, story.record.why],
      ["story", true, "가입한 사람이 바로 산다"],
    );
    const board = run("board");
    assert.deepEqual(
      board.stories.map((s: any) => s.number),
      [1],
    );
    assert.deepEqual(
      board.tasks.map((t: any) => [t.number, t.story]),
      [
        [2, 1],
        [3, 1],
      ],
    );
    assert.equal(run("task", "note", "3", "--story", "none").story, null);
    assert.equal(
      run("task", "move", "1", "done", "--evidence", "결제됨").status,
      "done",
    );
    assert.equal(run("task", "1").evidence, "결제됨");
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("the Work CLI adds sub-tasks to a Task, ticks them and removes dropped ones by their place in the list", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-subtask-cli-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "Work",
      brief: "b",
      references: [],
    });
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) =>
      JSON.parse(
        spawnSync(process.execPath, [cli, db, work.id, ...args], {
          encoding: "utf8",
        }).stdout,
      );
    run("task", "add", "로그인", "--criteria", "c");
    assert.deepEqual(
      run(
        "task",
        "note",
        "1",
        "--subtask",
        "옛 계획",
        "--subtask",
        "API",
        "--subtask",
        "화면",
      ).record.subtasks,
      [
        { title: "옛 계획", done: false },
        { title: "API", done: false },
        { title: "화면", done: false },
      ],
    );
    assert.match(
      run("task", "note", "1", "--subtask-remove", "4").error.message,
      /Checklist item 4 does not exist/,
    );
    assert.deepEqual(
      run("task", "note", "1", "--subtask-remove", "1").record.subtasks,
      [
        { title: "API", done: false },
        { title: "화면", done: false },
      ],
    );
    run(
      "task",
      "note",
      "1",
      "--did",
      "한 일",
      "--met",
      "1",
      "확인함",
      "--see",
      "업무 보드",
    );
    assert.equal(
      run("task", "move", "1", "done", "--evidence", "로그인됨").error.code,
      "OPEN_SUBTASKS",
    );
    assert.match(
      run("task", "note", "1", "--subtask-done", "x").error.message,
      /Checklist item x does not exist/,
    );
    assert.deepEqual(
      run(
        "task",
        "note",
        "1",
        "--subtask-done",
        "1",
        "--subtask-done",
        "2",
      ).record.subtasks.map((s: any) => s.done),
      [true, true],
    );
    assert.equal(
      run("task", "move", "1", "done", "--evidence", "로그인됨").status,
      "done",
    );
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("a Task has a type, and a QA Task checks one Task, a Story or the whole Work", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-task-types-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "Work",
      brief: "b",
      references: [],
    });
    const tasks = new WorkTasks(repo);
    tasks.add(work.id, { title: "가입", criteria: "가입된다", kind: "story" });
    tasks.add(work.id, {
      title: "API",
      criteria: "200을 준다",
      story: 1,
      type: "dev",
    });
    tasks.add(work.id, { title: "화면", criteria: "버튼이 보인다", story: 1 });
    tasks.add(work.id, { title: "뺀 일", criteria: "c", story: 1 });
    tasks.move(work.id, 4, "cancelled", "안 함", "user");
    tasks.note(work.id, 2, { subtasks: ["검증"], append: ["토큰 만료 주의"] });
    assert.deepEqual(
      [tasks.read(work.id, 2).record.type, tasks.read(work.id, 3).record.type],
      ["dev", "general"],
    );
    assert.throws(
      () => tasks.add(work.id, { title: "x", criteria: "c", type: "test" }),
      /종류: general, dev, qa/,
    );
    assert.throws(
      () =>
        tasks.add(work.id, {
          title: "x",
          criteria: "c",
          kind: "story",
          type: "qa",
        }),
      /스토리에는 종류를 두지 않습니다/,
    );
    assert.throws(
      () => tasks.add(work.id, { title: "x", criteria: "c", target: 2 }),
      /QA Task에만/,
    );
    tasks.add(work.id, {
      title: "가입 QA",
      criteria: "다 확인",
      story: 1,
      type: "qa",
    });
    tasks.add(work.id, {
      title: "다른 QA",
      criteria: "c",
      story: 1,
      type: "qa",
    });
    const storyChecks = tasks.checks(work.id, tasks.read(work.id, 5));
    assert.deepEqual(
      storyChecks.map((c) => [c.number, c.kind]),
      [
        [1, "story"],
        [2, "task"],
        [3, "task"],
      ],
    );
    assert.deepEqual(
      [storyChecks[1].criteria, storyChecks[1].subtasks, storyChecks[1].note],
      ["200을 준다", [{ title: "검증", done: false }], "토큰 만료 주의"],
    );
    assert.equal(tasks.note(work.id, 5, { target: 2 }).record.target, 2);
    assert.deepEqual(
      tasks.checks(work.id, tasks.read(work.id, 5)).map((c) => c.number),
      [2],
    );
    assert.throws(
      () => tasks.note(work.id, 5, { target: 5 }),
      /자신은 확인할 범위가 될 수 없습니다/,
    );
    assert.deepEqual(
      [
        tasks.note(work.id, 5, { type: "dev" }).record.target,
        tasks.read(work.id, 5).record.type,
      ],
      [null, "dev"],
    );
    const current = tasks.read(work.id, 6);
    const edited = tasks.edit(work.id, 6, current.version, {
      title: current.title,
      criteria: current.criteria,
      why: "",
      blocked: "",
      note: "",
      prs: [],
      refs: [],
      status: current.status,
      evidence: "",
      important: false,
      type: "qa",
      target: 3,
    });
    assert.deepEqual([edited.record.type, edited.record.target], ["qa", 3]);
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) =>
      JSON.parse(
        spawnSync(process.execPath, [cli, db, work.id, ...args], {
          encoding: "utf8",
        }).stdout,
      );
    const { next: qaNext, ...qaAdded } = run(
      "task",
      "add",
      "로그인 QA",
      "--criteria",
      "c",
      "--type",
      "qa",
      "--target",
      "2",
    );
    assert.deepEqual(qaAdded, {
      number: 7,
      status: "todo",
      link: "jipsa://task/7",
    });
    assert.match(qaNext, / jipsa task note 7 --plan /);
    assert.equal(run("task", "7").link, "jipsa://task/7");
    assert.deepEqual(
      run("task", "7").checks.map((c: any) => [c.number, c.criteria]),
      [[2, "200을 준다"]],
    );
    assert.deepEqual(
      run("task", "note", "7", "--target", "1").record.target,
      1,
    );
    assert.deepEqual(
      run("task", "7").checks.map((c: any) => c.number),
      [1, 2, 3, 5],
    );
    assert.equal(
      run("task", "note", "7", "--target", "none").record.target,
      null,
    );
    assert.equal(run("task", "3").checks, undefined);
    assert.equal(run("task", "note", "3", "--type", "dev").record.type, "dev");
    run("task", "add", "전체 QA", "--criteria", "c", "--type", "qa");
    assert.deepEqual(
      run("task", "8").checks.map((c: any) => [c.number, c.kind]),
      [
        [1, "story"],
        [2, "task"],
        [3, "task"],
        [5, "task"],
      ],
    );
    assert.deepEqual(
      run("board").tasks.map((t: any) => [t.number, t.type]),
      [
        [2, "dev"],
        [3, "dev"],
        [5, "dev"],
        [6, "qa"],
        [7, "qa"],
        [8, "qa"],
      ],
    );
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("the Work CLI takes acceptance lines one by one and a result for each, and keeps the answer to a question on the card", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-task-report-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "Work",
      brief: "b",
      references: [],
    });
    const tasks = new WorkTasks(repo);
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) => {
      const r = spawnSync(process.execPath, [cli, db, work.id, ...args], {
        encoding: "utf8",
      });
      return { exit: r.status, out: JSON.parse(r.stdout) };
    };
    run(
      "task",
      "add",
      "두 조건",
      "--criteria",
      "화면이 보인다",
      "--criteria",
      "명령이 거절한다",
    );
    assert.equal(
      tasks.read(work.id, 1).criteria,
      "화면이 보인다\n명령이 거절한다",
    );
    const worded = run("task", "note", "1", "--met", "첫째", "사진으로 확인");
    assert.equal(worded.exit, 2);
    assert.equal(
      worded.out.error.message,
      "After --met, write the acceptance criterion number (from 1) and its answer: 첫째",
    );
    const noted = run(
      "task",
      "note",
      "1",
      "--did",
      "창을 고쳤다",
      "--met",
      "1",
      "사진으로 확인",
      "--decide",
      "2",
      "사용자가 정한다",
      "--see",
      "업무 보드 › 1번",
      "--see",
      "npm test",
    ).out.record;
    assert.deepEqual(
      [noted.did, noted.results, noted.see],
      [
        "창을 고쳤다",
        [
          { line: 1, state: "met", text: "사진으로 확인" },
          { line: 2, state: "decide", text: "사용자가 정한다" },
        ],
        ["업무 보드 › 1번", "npm test"],
      ],
    );
    assert.deepEqual(
      run(
        "task",
        "note",
        "1",
        "--unchecked",
        "1",
        "다시 봐야 함",
      ).out.record.results.map((r: any) => r.state),
      ["unchecked", "decide"],
    );
    const open = run("task", "move", "1", "done", "--evidence", "테스트 통과");
    assert.equal(open.exit, 2);
    assert.equal(open.out.error.code, "OPEN_RESULTS");
    assert.deepEqual(
      run("task", "note", "1", "--criteria", "하나만").out.record.results,
      [],
    );
    tasks.note(work.id, 1, { important: true });
    tasks.reply(work.id, 1, "question", "사진은 어디 있나요");
    tasks.reply(work.id, 1, "question", "명령은 무엇인가요");
    const two = run("task", "note", "1", "--answer", "업무 보드에 있습니다");
    assert.equal(two.exit, 2);
    assert.match(two.out.error.message, /2 questions have no answer/);
    const first = run(
      "task",
      "note",
      "1",
      "--answer",
      "업무 보드에 있습니다",
      "--question",
      "1",
    ).out.record.replies;
    assert.equal(first[0].answer, "업무 보드에 있습니다");
    assert.ok(first[0].answered_at);
    assert.equal(first[1].answer, undefined);
    assert.equal(
      run("task", "note", "1", "--answer", "npm test입니다").out.record
        .replies[1].answer,
      "npm test입니다",
    );
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("a wrong option, a wrong number of arguments or --help right after the command words shows that command's options with one line of help each and the reason first, an unknown command names what was typed and lists the first word of every command, an unknown word after a command that has sub-commands lists those, a later --help is a value, and errors carry no guide hint", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-help-cli-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "Work",
      brief: "b",
      references: [],
    });
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) =>
      JSON.parse(
        spawnSync(process.execPath, [cli, db, work.id, ...args], {
          encoding: "utf8",
        }).stdout,
      );
    const wrong = run("task", "note", "1", "--bogus");
    assert.equal(wrong.recovery, undefined);
    const [reason, ...lines] = wrong.error.message.split("\n");
    assert.ok(reason.includes("--bogus"), reason);
    assert.match(lines[0], /^Usage: jipsa task note N \[--title TEXT\] /);
    assert.ok(
      lines.includes(
        "--confirmed TEXT: The answer you asked the person for when changing the acceptance criteria of a ★ card that has answers on its criteria or is in review (who answered, when and what)",
      ),
    );
    assert.equal(lines[1], commands.taskNote.about);
    assert.equal(lines.length - 2, lines[0].match(/ \[?--/g).length);
    const help = (...args: string[]) =>
      spawnSync(process.execPath, [cli, db, work.id, ...args, "--help"], {
        encoding: "utf8",
      });
    const noteHelp = help("task", "note");
    assert.equal(noteHelp.status, 0);
    assert.equal(noteHelp.stdout.trim(), lines.join("\n"));
    for (const [words, rest, named] of [
      [["task", "add"], [], "TITLE"],
      [["task", "add"], ["두", "낱말"], "낱말"],
      [["task", "note"], ["x", "--did", "함"], "x"],
      [["task", "note"], ["1", "--met", "1"], "--met"],
      [["task", "note"], ["1", "--why", "a", "--why", "b"], "--why"],
      [["task", "note"], ["1", "--did", "한", "일"], "일"],
      [["work", "new"], ["X"], "--brief"],
      [["work", "new"], ["X", "--brief", " "], "--brief"],
      [["ref", "remove"], [], "URL|ABSOLUTE_PATH"],
    ] as [string[], string[], string][]) {
      const [reason, ...usage] = run(...words, ...rest).error.message.split(
        "\n",
      );
      assert.ok(
        reason.includes(named),
        [...words, ...rest].join(" ") + ": " + reason,
      );
      assert.equal(usage.join("\n"), help(...words).stdout.trim());
    }
    const [, own, about, , others, ...siblings] = run(
      "task",
      "x",
    ).error.message.split("\n");
    assert.deepEqual(
      [own, about, others],
      [
        "Usage: jipsa task N [--work WORK]",
        commands.task.about,
        "Other task commands:",
      ],
    );
    assert.ok(
      siblings.some((line: string) => line.startsWith("jipsa task add TITLE ")),
    );
    assert.ok(siblings.every((line: string) => line.startsWith("jipsa task ")));
    assert.deepEqual(
      run("status").error.message.match(/^(Missing arguments|Usage): .*$/gm),
      [
        "Missing arguments: DOCUMENT_ID",
        "Usage: jipsa status DOCUMENT_ID [VERSION]",
        "Missing arguments: DOCUMENT_ID VERSION STATE",
        "Usage: jipsa status DOCUMENT_ID VERSION STATE --reason TEXT --revision N [--confirmed TEXT]",
      ],
    );
    assert.match(
      run("status", "doc-1", "2", "--reason", "r", "--revision", "0").error
        .message,
      /jipsa status DOCUMENT_ID VERSION STATE /,
      "an option only status record takes still shows the record usage",
    );
    const family = run("deploy", "bogus").error.message.split("\n");
    assert.equal(
      family[0],
      "Unknown command: deploy bogus. Available deploy commands:",
    );
    assert.ok(
      family.slice(1).every((line: string) => /^jipsa deploy /.test(line)),
    );
    for (const [typed, reason] of [
      [["bogus"], "Unknown command: bogus"],
      [["gadget", "list"], "Unknown command: gadget"],
      [[], "Missing command"],
    ] as [string[], string][]) {
      const [first, words, ...more] = run(...typed).error.message.split("\n");
      assert.equal(
        first,
        reason + ". Available commands (jipsa <command> --help):",
      );
      assert.deepEqual(words.split(" · "), [
        ...new Set(
          Object.values(commands).map(
            (command: { words: string[] }) => command.words[0],
          ),
        ),
      ]);
      assert.deepEqual(more, []);
    }
    for (const group of ["daily", "work"]) {
      const lines = run(group, "bogus").error.message.split("\n");
      assert.equal(
        lines[0],
        `Unknown command: ${group} bogus. Available ${group} commands:`,
      );
      assert.ok(
        lines
          .slice(1)
          .every((line: string) => line.startsWith("jipsa " + group)),
      );
    }
    assert.equal(run("task", "999").error.code, "TASK_NOT_FOUND");
    assert.match(help().stdout, /^task note N /m);
    assert.deepEqual(help("note").stdout.match(/^Usage: .*$/gm), [
      "Usage: jipsa note reply NOTE_ID TEXT",
      "Usage: jipsa note add DOCUMENT_ID TEXT [--line K]",
    ]);
    assert.equal(run("memo", "add", "메모", "--name", "--help").name, "--help");
    const status = help("status").stdout.split("\n");
    assert.deepEqual(
      status.filter((line: string) => line.startsWith("Usage: ")),
      [
        "Usage: jipsa status DOCUMENT_ID [VERSION]",
        "Usage: jipsa status DOCUMENT_ID VERSION STATE --reason TEXT --revision N [--confirmed TEXT]",
      ],
    );
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("a refusal for want of evidence or the person's answer gives the exact command to retry with it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-retry-cli-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "Work",
      brief: "b",
      references: [],
    });
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) =>
      JSON.parse(
        spawnSync(process.execPath, [cli, db, work.id, ...args], {
          encoding: "utf8",
        }).stdout,
      ).error.message;
    const answer = '--confirmed "who answered, when and what"';
    spawnSync(
      process.execPath,
      [cli, db, work.id, "task", "add", "배포", "--criteria", "c"],
      { encoding: "utf8" },
    );
    spawnSync(
      process.execPath,
      [cli, db, work.id, "task", "note", "1", "--important", "yes"],
      { encoding: "utf8" },
    );
    assert.equal(
      run("task", "move", "1", "done"),
      'review and done need evidence you actually checked: task move 1 done --evidence "…"',
    );
    assert.ok(
      run("task", "move", "1", "done", "--evidence", "커밋 a").includes(
        `: task move 1 done --evidence "…" ${answer}. `,
      ),
    );
    assert.ok(
      run("task", "move", "1", "cancelled", "--evidence", "안 함").endsWith(
        `: task move 1 cancelled --evidence "…" ${answer}`,
      ),
    );
    spawnSync(
      process.execPath,
      [cli, db, work.id, "task", "note", "1", "--unchecked", "1", "아직"],
      { encoding: "utf8" },
    );
    assert.ok(
      run("task", "note", "1", "--criteria", "바뀐 조건").endsWith(
        `: task note 1 --criteria "…" ${answer}`,
      ),
    );
    const file = join(dir, "plan.md");
    writeFileSync(file, "# 기획");
    const doc = new WorkDocuments(repo).register(work.id, "plan", file);
    assert.ok(
      run(
        "status",
        doc.document_id,
        "1",
        "adopted",
        "--reason",
        "이 판으로",
        "--revision",
        "0",
      ).includes(
        `: status ${doc.document_id} 1 adopted --reason "…" --revision 0 ${answer}. `,
      ),
    );
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("the Work CLI adds a Task that continues a closed one, and refuses an open or missing one", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-from-cli-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "Work",
      brief: "b",
      references: [],
    });
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) =>
      JSON.parse(
        spawnSync(process.execPath, [cli, db, work.id, ...args], {
          encoding: "utf8",
        }).stdout,
      );
    run("task", "add", "설치", "--criteria", "c");
    run("task", "add", "로그", "--criteria", "c");
    run(
      "task",
      "note",
      "1",
      "--did",
      "한 일",
      "--met",
      "1",
      "확인함",
      "--see",
      "업무 보드",
    );
    run("task", "move", "1", "done", "--evidence", "설치함");
    assert.match(
      run("task", "move", "1", "doing").error.message,
      /: task add "summary" --from 1$/,
    );
    assert.match(
      run("task", "add", "남은 일", "--criteria", "c", "--from", "2").error
        .message,
      /Task #2 is still open/,
    );
    assert.equal(
      run("task", "add", "남은 일", "--criteria", "c", "--from", "9").error
        .code,
      "TASK_NOT_FOUND",
    );
    const { number } = run(
      "task",
      "add",
      "남은 일",
      "--criteria",
      "c",
      "--from",
      "1",
    );
    assert.equal(run("task", String(number)).record.from, 1);
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("the AI fixes the acceptance lines of an important Task freely until it answers one or asks for review, then only with the person's answer, which stays on the card until the lines change again", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-criteria-cli-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "Work",
      brief: "b",
      references: [],
    });
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) =>
      JSON.parse(
        spawnSync(process.execPath, [cli, db, work.id, ...args], {
          encoding: "utf8",
        }).stdout,
      );
    run(
      "task",
      "add",
      "배포",
      "--criteria",
      "운영에 올라감",
      "--important",
      "yes",
    );
    assert.equal(
      run("task", "note", "1", "--criteria", "운영 배포 서버에 올라감")
        .criteria,
      "운영 배포 서버에 올라감",
    );
    run("task", "note", "1", "--unchecked", "1", "아직 배포 전");
    assert.equal(
      run("task", "note", "1", "--criteria", "스테이징에 올라감").error.code,
      "IMPORTANT_TASK",
    );
    assert.equal(
      run(
        "task",
        "note",
        "1",
        "--criteria",
        "스테이징에 올라감",
        "--confirmed",
        "사용자 10-30 대화: 스테이징까지만",
      ).record.criteria_confirmed,
      "사용자 10-30 대화: 스테이징까지만",
    );
    const tasks = new WorkTasks(repo),
      task = tasks.read(work.id, 1);
    assert.equal(
      tasks.edit(work.id, 1, task.version, {
        ...task,
        ...task.record,
        blocked: "",
        criteria: "사람이 고친 조건",
      }).record.criteria_confirmed,
      "",
    );
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("saving a Task from its card keeps every record field the card does not edit", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-task-card-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const work = (
      await new Workspace(repo).dispatch("create_work", {
        title: "Work",
        brief: "b",
        references: [],
      })
    ).work;
    const tasks = new WorkTasks(repo);
    tasks.add(work.id, { title: "설치", criteria: "설치됨\n로그 있음" });
    tasks.note(work.id, 1, report);
    tasks.reply(work.id, 1, "question", "물음");
    const before = tasks.read(work.id, 1);
    const saved = tasks.edit(work.id, 1, before.version, {
      title: before.title,
      why: "왜",
      criteria: before.criteria,
      status: before.status,
      important: false,
      blocked: "",
      evidence: before.evidence,
      prs: [],
      note: "",
      refs: [],
      story: null,
      type: before.record.type,
      target: null,
      subtasks: before.record.subtasks,
    });
    const card = [
      "why",
      "plan",
      "prs",
      "note",
      "refs",
      "related",
      "subtasks",
      "type",
      "target",
    ];
    for (const [key, value] of Object.entries(before.record))
      if (!card.includes(key))
        assert.deepEqual(
          saved.record[key as keyof WorkTask["record"]],
          value,
          key,
        );
    assert.deepEqual(saved.record.results, report.results);
    assert.equal(saved.record.replies.length, 1);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("dragging places a Task in another column, Story and spot, reorders Stories, and refuses closed Stories and open sub-tasks", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-task-place-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const work = (
      await new Workspace(repo).dispatch("create_work", {
        title: "Work",
        brief: "b",
        references: [],
      })
    ).work;
    const tasks = new WorkTasks(repo);
    const add = (title: string, input = {}) =>
      tasks.add(work.id, { title, criteria: "c", ...input }).number;
    const s1 = add("S1", { kind: "story" }),
      s2 = add("S2", { kind: "story" }),
      s3 = add("S3", { kind: "story" }),
      a = add("A", { story: s1, status: "todo" }),
      b = add("B", { story: s1, status: "todo" }),
      c = add("C", { story: s1, status: "doing" });
    const key = (t: WorkTask) => t.position ?? t.number;
    const cell = (story: number | null, status: WorkTask["status"]) =>
      tasks
        .list(work.id)
        .filter(
          (t) => t.kind === "task" && t.story === story && t.status === status,
        )
        .map((t) => t.number);
    const stories = () =>
      tasks
        .list(work.id)
        .filter((t) => t.kind === "story")
        .sort((x, y) => key(x) - key(y))
        .map((t) => t.number);
    tasks.place(work.id, c, { status: "todo", before: a });
    assert.deepEqual(cell(s1, "todo"), [c, a, b]);
    assert.deepEqual(cell(s1, "doing"), []);
    tasks.place(work.id, b, { status: "doing", story: s2 });
    assert.deepEqual(cell(s2, "doing"), [b]);
    tasks.place(work.id, a, { before: c });
    assert.deepEqual(cell(s1, "todo"), [a, c]);
    tasks.place(work.id, a, { story: null });
    assert.deepEqual(cell(null, "todo"), [a]);
    const done = tasks.place(work.id, c, { status: "done" });
    assert.equal(done.done_by, "user");
    tasks.place(work.id, s3, { before: s1 });
    assert.deepEqual(stories(), [s3, s1, s2]);
    tasks.place(work.id, s1, {});
    assert.deepEqual(stories(), [s3, s2, s1]);
    const order = (...numbers: number[]) =>
      numbers
        .map((n) => tasks.read(work.id, n))
        .sort((x, y) => key(x) - key(y))
        .map((t) => t.number);
    tasks.place(work.id, b, { after: null, before: a });
    assert.deepEqual(order(a, b), [b, a]);
    tasks.place(work.id, b, { after: a, before: null });
    assert.deepEqual(order(a, b), [a, b]);
    tasks.place(work.id, c, { after: a, before: b });
    assert.deepEqual(order(a, b, c), [a, c, b]);
    assert.deepEqual(
      [a, b, c].map((n) => [
        tasks.read(work.id, n).status,
        tasks.read(work.id, n).story,
      ]),
      [
        ["todo", null],
        ["doing", s2],
        ["done", s1],
      ],
    );
    tasks.move(work.id, s2, "done", "끝", "user");
    assert.throws(
      () => tasks.place(work.id, a, { story: s2 }),
      /닫힌 스토리에는 Task를 넣을 수 없습니다/,
    );
    tasks.note(work.id, a, { subtasks: ["남은 일"] });
    assert.throws(
      () => tasks.place(work.id, a, { status: "review" }),
      /체크리스트가 다 끝나지 않으면/,
    );
    assert.equal(tasks.read(work.id, a).status, "todo");
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a card keeps a status history with who and which conversation, questions and answers with their conversation, and its plan, memo, references and related cards, each reference once", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-task-history-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const work = (
      await new Workspace(repo).dispatch("create_work", {
        title: "Work",
        brief: "b",
        references: [],
      })
    ).work;
    const tasks = new WorkTasks(repo);
    const file = join(dir, "spec.md");
    writeFileSync(file, "# spec");
    const spec = new WorkDocuments(repo).register(work.id, "spec", file);
    tasks.add(work.id, { title: "측정", criteria: "c" });
    tasks.add(work.id, { title: "규칙", criteria: "c" });
    tasks.move(work.id, 1, "doing", undefined, "cli", undefined, "s-ai");
    tasks.flag(work.id, 1, "표본을 늘릴까요?", "s-ai");
    tasks.reply(work.id, 1, "answer", "200건으로", "s-me");
    tasks.note(
      work.id,
      1,
      {
        plan: [{ heading: "할 것", text: "표본 비교" }],
        append: ["명절 표본 없음", "#2 뒤에 다시"],
        docs: [spec.document_id],
        links: [{ url: "https://example.com/jira/CS-1", title: "티켓" }],
        related: [2],
      },
      "s-ai",
    );
    const t = tasks.read(work.id, 1);
    assert.deepEqual(
      t.record.history.map(({ by, kind, from, to, text, session }) => [
        by,
        kind,
        from ?? null,
        to ?? null,
        text,
        session,
      ]),
      [
        ["cli", "status", "todo", "doing", "", "s-ai"],
        ["cli", "question", null, null, "표본을 늘릴까요?", "s-ai"],
      ],
    );
    assert.deepEqual(
      t.record.replies.map(({ kind, text, question, session }) => [
        kind,
        text,
        question,
        session,
      ]),
      [["answer", "200건으로", "표본을 늘릴까요?", "s-me"]],
    );
    assert.deepEqual(t.record.plan, [{ heading: "할 것", text: "표본 비교" }]);
    assert.equal(t.record.note, "명절 표본 없음\n#2 뒤에 다시");
    assert.deepEqual(t.record.refs, [
      { kind: "doc", value: spec.document_id, title: "" },
      { kind: "link", value: "https://example.com/jira/CS-1", title: "티켓" },
    ]);
    assert.deepEqual(t.record.related, [2]);
    assert.throws(() => tasks.note(work.id, 1, { related: [1] }), /자기 자신/);
    tasks.note(work.id, 2, {
      docs: [spec.document_id, spec.document_id],
      links: [
        { url: "https://example.com/a", title: "처음" },
        { url: "https://example.com/a", title: "다시" },
      ],
    });
    const twice = tasks.read(work.id, 2);
    assert.deepEqual(twice.record.refs, [
      { kind: "doc", value: spec.document_id, title: "" },
      { kind: "link", value: "https://example.com/a", title: "처음" },
    ]);
    assert.deepEqual(
      tasks.edit(work.id, 2, twice.version, {
        refs: [
          ...twice.record.refs,
          { kind: "doc", value: spec.document_id, title: "다시" },
        ],
      }).record.refs,
      twice.record.refs,
    );
    const db = new DatabaseSync(join(dir, "work.db"));
    db.prepare(
      "UPDATE work_tasks SET record_json=? WHERE work_id=? AND number=2",
    ).run(
      JSON.stringify({
        warn: "예전 주의",
        after: "예전 의존성",
        judgment: "예전 판단",
        docs: [spec.document_id],
      }),
      work.id,
    );
    db.close();
    const old = tasks.read(work.id, 2).record;
    assert.equal(old.note, "예전 주의\n예전 의존성\n예전 판단");
    assert.deepEqual(old.refs, [
      { kind: "doc", value: spec.document_id, title: "" },
    ]);
    assert.ok(!("warn" in old) && !("docs" in old) && !("judgment" in old));
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a sub-task sits one level under a Task, follows its Story and keeps the parent from review or done until it closes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-task-parent-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const work = (
      await new Workspace(repo).dispatch("create_work", {
        title: "Work",
        brief: "b",
        references: [],
      })
    ).work;
    const tasks = new WorkTasks(repo);
    const s1 = tasks.add(work.id, {
        title: "S1",
        criteria: "c",
        kind: "story",
      }).number,
      s2 = tasks.add(work.id, {
        title: "S2",
        criteria: "c",
        kind: "story",
      }).number,
      parent = tasks.add(work.id, {
        title: "부모",
        criteria: "c",
        story: s1,
      }).number,
      child = tasks.add(work.id, {
        title: "하위",
        criteria: "c",
        parent,
        story: s2,
      }).number;
    assert.deepEqual(
      [tasks.read(work.id, child).parent, tasks.read(work.id, child).story],
      [parent, s1],
    );
    assert.throws(
      () => tasks.add(work.id, { title: "x", criteria: "c", parent: child }),
      /하위 Task 밑에는/,
    );
    assert.throws(
      () => tasks.add(work.id, { title: "x", criteria: "c", parent: s1 }),
      /Task가 아닙니다/,
    );
    assert.throws(
      () => tasks.place(work.id, parent, { status: "done" }),
      /하위 Task가 남아 있으면/,
    );
    assert.throws(
      () => tasks.place(work.id, child, { story: s2 }),
      /부모 Task와 같은 스토리/,
    );
    tasks.place(work.id, parent, { story: s2 });
    assert.equal(tasks.read(work.id, child).story, s2);
    tasks.place(work.id, child, { status: "done" });
    assert.equal(
      tasks.place(work.id, parent, { status: "done" }).status,
      "done",
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a Task or Story starts without acceptance criteria and needs them only to be done", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-task-criteria-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const work = (
      await new Workspace(repo).dispatch("create_work", {
        title: "Work",
        brief: "b",
        references: [],
      })
    ).work;
    const tasks = new WorkTasks(repo);
    const story = tasks.add(work.id, { title: "스토리", kind: "story" }).number,
      task = tasks.add(work.id, { title: "조건 없는 Task", story }).number;
    assert.equal(tasks.read(work.id, task).criteria, "");
    assert.equal(
      tasks.place(work.id, task, { status: "doing" }).status,
      "doing",
    );
    assert.throws(
      () => tasks.place(work.id, task, { status: "done" }),
      /완료 조건을 적어야/,
    );
    assert.equal(
      tasks.move(work.id, task, "cancelled", "하지 않기로 함", "cli").status,
      "cancelled",
    );
    assert.throws(
      () => tasks.move(work.id, story, "done", "확인", "user"),
      /완료 조건을 적어야/,
    );
    const current = tasks.read(work.id, story);
    tasks.edit(work.id, story, current.version, {
      criteria: "세 팀이 같은 이름을 쓴다",
    });
    assert.equal(
      tasks.move(work.id, story, "done", "확인", "user").status,
      "done",
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the Work CLI puts a Task before or after another in the same column, as dragging on the board does, and refuses one in another column", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-order-cli-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "Work",
      brief: "b",
      references: [],
    });
    const tasks = new WorkTasks(repo);
    for (const title of ["하나", "둘", "셋"])
      tasks.add(work.id, { title, criteria: "c" });
    tasks.add(work.id, { title: "넷", criteria: "c", status: "backlog" });
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) =>
      JSON.parse(
        spawnSync(
          process.execPath,
          [cli, db, work.id, "task", "order", ...args],
          {
            encoding: "utf8",
          },
        ).stdout,
      );
    const column = () =>
      tasks
        .list(work.id)
        .filter((t) => t.status === "todo")
        .sort((a, b) => (a.position ?? a.number) - (b.position ?? b.number))
        .map((t) => t.number);
    assert.deepEqual(run("3", "--before", "1").order, [3, 1, 2]);
    assert.deepEqual(column(), [3, 1, 2]);
    assert.deepEqual(run("3", "--after", "1").order, [1, 3, 2]);
    assert.deepEqual(run("1", "--after", "2").order, [3, 2, 1]);
    assert.match(run("1", "--before", "4").error.message, /same column/);
    assert.ok(run("1").error);
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("a Task or Story keeps an optional due date that the person sets from the card and the AI sets or clears with --due, and open dated Tasks of active Works come by date", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-task-due-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const app = new Workspace(repo);
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work;
    const one = await create("One"),
      two = await create("Two"),
      held = await create("Held");
    const tasks = new WorkTasks(repo);
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) =>
      JSON.parse(
        spawnSync(process.execPath, [cli, db, one.id, ...args], {
          encoding: "utf8",
        }).stdout,
      );
    run("task", "add", "보고서", "--criteria", "c", "--due", "2026-11-06");
    assert.equal(run("task", "1").record.due, "2026-11-06");
    assert.match(
      run("task", "add", "틀린 날짜", "--due", "11/06").error.message,
      /Write the due date like 2026-11-04/,
    );
    for (const outside of ["0002-01-01", "1999-12-31"])
      assert.match(
        run("task", "note", "1", "--due", outside).error.message,
        /Write the due date like 2026-11-04/,
      );
    assert.equal(run("task", "note", "1", "--due", "none").record.due, "");
    assert.equal(
      run("task", "note", "1", "--due", "2026-11-04").record.due,
      "2026-11-04",
    );
    assert.equal(
      run("task", "note", "1", "--title", "보고서 쓰기").record.due,
      "2026-11-04",
    );
    tasks.add(one.id, { title: "스토리", kind: "story", due: "2026-11-03" });
    tasks.add(one.id, { title: "날짜 없음" });
    tasks.add(one.id, {
      title: "끝남",
      criteria: "c",
      due: "2026-11-01",
      status: "doing",
    });
    tasks.move(one.id, 4, "done", "근거", "user");
    tasks.add(two.id, { title: "다른 업무", due: "2026-11-05" });
    const card = tasks.read(two.id, 1);
    assert.equal(
      tasks.edit(two.id, 1, card.version, { due: "2026-11-02" }).record.due,
      "2026-11-02",
    );
    tasks.add(held.id, { title: "보류된 업무", due: "2026-11-01" });
    await app.dispatch("work_status", {
      work_id: held.id,
      status: "paused",
      version: 1,
    });
    assert.deepEqual(
      tasks.due().map((t) => [t.work_id, t.number, t.kind, t.title, t.due]),
      [
        [two.id, 1, "task", "다른 업무", "2026-11-02"],
        [one.id, 2, "story", "스토리", "2026-11-03"],
        [one.id, 1, "task", "보고서 쓰기", "2026-11-04"],
      ],
    );
    const edited = tasks.read(two.id, 1);
    assert.equal(
      tasks.edit(two.id, 1, edited.version, { due: "" }).record.due,
      "",
    );
    assert.throws(
      () => tasks.edit(two.id, 1, edited.version + 1, { due: "2026-13-40" }),
      /마감일은 2026-11-04처럼/,
    );
    assert.deepEqual(
      tasks.due().map((t) => t.number),
      [2, 1],
    );
  } finally {
    repo.close();
    removeTemp(dir);
  }
});
test("recent Tasks across Works are the cards and Stories changed since a time, newest first, each card with its Story, without cancelled cards or paused Works; favourites are the starred documents of every Work at their latest version", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-task-recent-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const app = new Workspace(repo);
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work;
    const one = await create("One"),
      two = await create("Two"),
      held = await create("Held");
    const tasks = new WorkTasks(repo);
    tasks.add(one.id, { title: "story", criteria: "c", kind: "story" });
    tasks.add(one.id, { title: "old", criteria: "c" });
    tasks.add(one.id, { title: "dropped", criteria: "c" });
    tasks.add(one.id, { title: "inside", criteria: "c", story: 1 });
    tasks.add(two.id, { title: "kept", criteria: "c", why: "이유" });
    tasks.add(held.id, { title: "held", criteria: "c" });
    tasks.move(one.id, 3, "cancelled", "안 함", "user");
    await app.dispatch("work_status", {
      work_id: held.id,
      status: "paused",
      version: 1,
    });
    repo.update("work_tasks", { work_id: one.id, number: 2 }, { updated: 100 });
    tasks.move(two.id, 1, "doing", "시작", "cli");
    repo.update(
      "work_tasks",
      { work_id: two.id, number: 1 },
      { updated: Date.now() / 1000 + 60 },
    );
    const recent = tasks.recent(0);
    assert.deepEqual(
      [recent[0].work_id, recent[0].title, recent[0].why, recent.at(-1)!.title],
      [two.id, "kept", "이유", "old"],
    );
    assert.deepEqual(
      recent
        .map((t) => [t.title, t.kind, t.status, t.story, t.story_title])
        .sort(),
      [
        ["dropped", "task", "cancelled", null, null],
        ["inside", "task", "todo", 1, "story"],
        ["kept", "task", "doing", null, null],
        ["old", "task", "todo", null, null],
      ],
    );
    assert.deepEqual(
      tasks
        .recent(1000)
        .map((t) => t.title)
        .sort(),
      ["dropped", "inside", "kept"],
    );
    assert.deepEqual(
      tasks
        .recent(1000, undefined, true)
        .map((t) => t.title)
        .sort(),
      ["dropped", "inside", "kept", "old"],
    );
    assert.deepEqual(tasks.recent(1000, 1001, true), []);
    assert.throws(() => tasks.recent("어제"), /시작 시각/);
    const inside = tasks.recent(0).find((t) => t.title === "inside")!;
    assert.equal(inside.memo, false);
    assert.ok(inside.created > 0);
    await app.dispatch("memo_save", {
      content: "붙인 메모",
      work_id: one.id,
      task: inside.number,
    });
    assert.equal(tasks.recent(0).find((t) => t.title === "inside")!.memo, true);
    assert.deepEqual(
      tasks.recent(0, 1000).map((t) => t.title),
      ["old"],
    );
    assert.throws(() => tasks.recent(0, "내일"), /끝 시각/);
    tasks.move(one.id, 4, "backlog", "나중에", "user");
    assert.deepEqual(
      tasks.backlog().map((t) => [t.title, t.story, t.story_title]),
      [["inside", 1, "story"]],
    );

    const docs = new WorkDocuments(repo);
    const file = join(dir, "plan.md");
    writeFileSync(file, "# v1");
    const plan = docs.register(one.id, "plan", file);
    docs.register(one.id, "spec", file);
    const other = docs.register(two.id, "plan", file);
    docs.favorite(one.id, plan.document_id, true);
    docs.favorite(two.id, other.document_id, true);
    docs.moveToFolder(one.id, plan.document_id, "설계");
    writeFileSync(file, "# v2");
    docs.register(one.id, "plan", file);
    assert.deepEqual(
      new DocumentList(repo)
        .favorites()
        .map((d) => [d.work_id, d.document_id, d.version, d.folder]),
      [
        [one.id, plan.document_id, 2, "설계"],
        [two.id, other.document_id, 1, null],
      ],
    );
    tasks.move(one.id, 1, "cancelled", "안 함", "user");
    assert.deepEqual(
      [tasks.recent(0).find((t) => t.title === "inside")!.story],
      [null],
      "a card whose story is cancelled shows no story in recent changes",
    );
    repo.delete("work_tasks", { work_id: one.id, number: 1 });
    assert.deepEqual(
      tasks.find("inside").tasks.map((t) => [t.story, t.story_title]),
      [[null, null]],
      "a card whose story is gone shows no story in search",
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the AI takes back what it put on a card: a PR link with its state, a reference and a related card, and is told when it is not there", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-task-remove-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const app = new Workspace(repo);
    const work = (
      await app.dispatch("create_work", {
        title: "One",
        brief: "b",
        references: [],
      })
    ).work.id;
    const tasks = new WorkTasks(repo),
      a = "https://github.com/x/y/pull/1",
      b = "https://github.com/x/y/pull/2",
      link = "https://example.com/spec";
    tasks.add(work, { title: "하나", criteria: "c" });
    tasks.add(work, { title: "둘", criteria: "c" });
    tasks.note(work, 1, {
      prs: [a, b],
      pr_states: [[a, "merged"]],
      links: [{ url: link, title: "명세" }],
      related: [2],
    });
    tasks.note(work, 1, {
      prs_remove: [a],
      refs_remove: [link],
      related_remove: [2],
    });
    const { record } = tasks.read(work, 1);
    assert.deepEqual(
      [record.prs, record.pr_states, record.refs, record.related],
      [[b], {}, [], []],
    );
    assert.throws(
      () => tasks.note(work, 1, { prs_remove: [a] }),
      /카드에 없는 PR/,
    );
    assert.throws(
      () => tasks.note(work, 1, { related_remove: [2] }),
      /관련 Task에 없는 번호/,
    );
    assert.throws(
      () => tasks.note(work, 1, { related_remove: ["둘"] }),
      /관련 Task에 없는 번호입니다: 둘$/,
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a CLI started while another process holds the database waits for it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-busy-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "Work",
      brief: "b",
      references: [],
    });
    repo.close();
    const holder = new DatabaseSync(db);
    holder.exec("PRAGMA locking_mode=EXCLUSIVE; BEGIN IMMEDIATE");
    setTimeout(() => holder.close(), 500);
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [join(__dirname, "../../apps/cli/index.js"), db, work.id, "board"],
      { encoding: "utf8", timeout: 30000 },
    );
    assert.equal(JSON.parse(stdout).work, "Work");
  } finally {
    removeTemp(dir);
  }
});

test("the Work CLI tells the AI to close a card once its record is complete, and to finish the Work after the last card", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-close-hint-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "Work",
      brief: "b",
      references: [],
    });
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) =>
      JSON.parse(
        spawnSync(process.execPath, [cli, db, work.id, ...args], {
          encoding: "utf8",
        }).stdout,
      );
    const record = (n: string, ...more: string[]) =>
      run(
        "task",
        "note",
        n,
        "--did",
        "한 일",
        "--met",
        "1",
        "확인함",
        "--see",
        "보드",
        ...more,
      );
    run("task", "add", "보통 일", "--criteria", "c", "--why", "w");
    run("task", "add", "중요한 일", "--criteria", "c", "--why", "w");
    run("task", "add", "단계 남은 일", "--criteria", "c", "--why", "w");
    run("task", "add", "PR 일", "--criteria", "c", "--why", "w");
    run("task", "add", "조건 없는 일", "--why", "w");
    run("task", "move", "1", "doing");

    assert.match(record("1").next ?? "", /task move 1 done/);
    assert.doesNotMatch(
      record("2", "--important", "yes").next ?? "",
      /task move 2 done/,
    );
    assert.doesNotMatch(
      record("3", "--subtask", "남은 단계").next ?? "",
      /task move 3 done/,
    );

    const withPr = record("4", "--pr", "https://github.com/o/r/pull/1").next;
    assert.doesNotMatch(
      withPr,
      /task move 4 done/,
      "a card whose PR is still open is not closed before the merge",
    );
    assert.match(withPr, /pr-state/);
    assert.match(
      run(
        "task",
        "note",
        "4",
        "--pr-state",
        "https://github.com/o/r/pull/1",
        "merged",
      ).next ?? "",
      /task move 4 done/,
      "once the PR is merged the AI is told to close the card",
    );
    run("task", "move", "4", "cancelled", "--evidence", "중복");
    run("task", "add", "답을 기다리는 일", "--criteria", "c", "--why", "w");
    run("task", "flag", "6", "어느 쪽으로 갈까요?");
    const flagged = record("6");
    assert.ok(!flagged.error, JSON.stringify(flagged.error));
    assert.doesNotMatch(
      flagged.next ?? "",
      /task move 6 done/,
      "a card waiting on the person's answer is not closed without asking",
    );
    run("task", "move", "6", "cancelled", "--evidence", "중복");
    const noCriteria = run(
      "task",
      "note",
      "5",
      "--did",
      "한 일",
      "--see",
      "보드",
    );
    assert.ok(!noCriteria.error, JSON.stringify(noCriteria.error));
    assert.doesNotMatch(
      noCriteria.next ?? "",
      /task move 5 done/,
      "a card without acceptance criteria cannot be closed, so the AI is not told to close it",
    );
    run("task", "move", "5", "cancelled", "--evidence", "중복");

    assert.doesNotMatch(
      run("task", "move", "1", "done", "--evidence", "확인함").next ?? "",
      /work status done/,
    );
    run(
      "task",
      "move",
      "2",
      "cancelled",
      "--evidence",
      "중복",
      "--confirmed",
      "사람이 12-14에 취소하라고 함",
    );
    assert.match(
      run("task", "move", "3", "cancelled", "--evidence", "중복").next ?? "",
      /work status done/,
    );
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("reading an open card of another Work tells the AI to copy it into its own Work before working on or deploying it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-copy-hint-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const app = new Workspace(repo);
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work;
    const mine = await create("Mine"),
      other = await create("Other");
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (work: string, ...args: string[]) =>
      JSON.parse(
        spawnSync(process.execPath, [cli, db, work, ...args], {
          encoding: "utf8",
        }).stdout,
      );
    run(other.id, "task", "add", "열린 일", "--criteria", "c");
    run(other.id, "task", "add", "닫힌 일", "--criteria", "c");
    run(other.id, "task", "move", "2", "cancelled", "--evidence", "중복");

    assert.match(
      run(mine.id, "task", "1", "--work", "Other").next ?? "",
      /task copy 1 "Other"/,
    );
    assert.equal(run(mine.id, "task", "2", "--work", "Other").next, undefined);
  } finally {
    repo.close();
    removeTemp(dir);
  }
});
