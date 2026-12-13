import { test } from "node:test";
import assert from "node:assert/strict";
import {
  WorkTask,
  approvalQuestion,
  boardOrder,
  checkReport,
  criteriaLines,
  moveTask,
  needsPerson,
  taskCount,
  taskDue,
  taskLinksOf,
  taskText,
  taskTitle,
  taskTypes,
  taskReviewsPr,
  taskClosesOnPersonWord,
} from ".";

const open = {
  number: 1,
  kind: "task" as const,
  status: "doing" as const,
  important: false,
  evidence: "",
  done_by: null,
  done_at: null,
};

test("titles are one trimmed line of at most 120 characters and texts reject control characters", () => {
  assert.equal(taskTitle("  요약  "), "요약");
  assert.equal(taskTitle("가".repeat(120)).length, 120);
  for (const title of ["", "  "])
    assert.throws(() => taskTitle(title), /요약을 적으세요/);
  for (const title of ["가".repeat(121), "a\nb", "a\tb", 3])
    assert.throws(() => taskTitle(title), /요약은 120자/);
  assert.throws(
    () => taskTitle(" ", "체크리스트 항목"),
    /체크리스트 항목을 적으세요/,
  );
  assert.equal(taskText(" 줄1\n\t줄2 ", "근거"), "줄1\n\t줄2");
  assert.equal(taskText("", "근거"), "");
  for (const text of ["x".repeat(4001), "a\rb", "a\u0000b", undefined])
    assert.throws(() => taskText(text, "근거"), /근거: 제어문자 없이/);
});

test("closure instructions mention PR approval only for PR review tasks", () => {
  for (const type of taskTypes) {
    const record = { type };
    const close = () =>
      moveTask({ ...open, record }, "done", "checked", "cli", 1);
    if (taskClosesOnPersonWord(record))
      assert.throws(
        close,
        (error: Error) =>
          error.message.includes("--confirmed") &&
          error.message.includes("--pr-state") === taskReviewsPr(record),
        type,
      );
    else assert.equal(close().status, "done", type);
  }
});

test("the CLI closes a review card only with the person's word; the person closes it freely", () => {
  const review = { ...open, record: { type: "review" as const } };
  for (const [status, evidence] of [
    ["done", "approve를 줌"],
    ["cancelled", "작성자가 PR을 닫음"],
  ]) {
    assert.throws(
      () => moveTask(review, status, evidence, "cli", 1),
      (e: any) => e.code === "REVIEW_TASK" && e.message.includes("--pr-state"),
    );
    assert.equal(
      moveTask(
        review,
        status,
        evidence,
        "cli",
        1,
        "사람이 대화에서 닫으라고 함",
      ).status,
      status,
    );
    assert.equal(moveTask(review, status, evidence, "user", 1).status, status);
  }
  assert.equal(
    moveTask(
      { ...open, record: { type: "dev" as const } },
      "done",
      "커밋 abc",
      "cli",
      1,
    ).status,
    "done",
  );
});

test("the CLI needs evidence for review and done, sends only important Tasks to review and cannot complete them", () => {
  const important = { ...open, important: true };
  assert.throws(() => moveTask(open, "closed", undefined, "cli", 1), /상태:/);
  for (const status of ["review", "done"])
    for (const evidence of [undefined, "  "])
      assert.throws(
        () => moveTask(important, status, evidence, "cli", 1),
        /근거가 필요합니다/,
      );
  assert.throws(
    () => moveTask(open, "review", "커밋 abc", "cli", 1),
    (e: any) => e.code === "NOT_IMPORTANT",
  );
  assert.equal(moveTask(open, "review", "", "user", 1).status, "review");
  assert.deepEqual(moveTask(important, "review", " 커밋 abc ", "cli", 1), {
    status: "review",
    evidence: "커밋 abc",
    done_by: null,
    done_at: null,
  });
  assert.throws(
    () => moveTask(important, "done", "커밋 abc", "cli", 1),
    (e: any) => e.code === "IMPORTANT_TASK",
  );
  assert.equal(
    moveTask({ ...important, kind: "story" }, "done", "커밋 abc", "cli", 1)
      .status,
    "done",
  );
  assert.equal(
    moveTask(
      { ...important, kind: "story" },
      "cancelled",
      "방향이 바뀜",
      "cli",
      1,
    ).status,
    "cancelled",
  );
  assert.equal(
    moveTask(important, "review", "커밋 abc", "cli", 1).status,
    "review",
  );
  assert.deepEqual(moveTask(important, "done", undefined, "user", 5), {
    status: "done",
    evidence: "",
    done_by: "user",
    done_at: 5,
  });
});

test("review and done of a Task need what was done, a result for each acceptance line and where to look, and open results keep the AI from completing", () => {
  const task = {
    number: 7,
    kind: "task" as const,
    criteria: " 화면이 보인다\n\n명령이 거절한다 ",
    record: { did: "", results: [], see: [] } as unknown as WorkTask["record"],
  };
  const report = (record: Partial<WorkTask["record"]>) => ({
    ...task,
    record: { ...task.record, ...record },
  });
  assert.deepEqual(criteriaLines(task.criteria), [
    "화면이 보인다",
    "명령이 거절한다",
  ]);
  assert.throws(
    () => checkReport(task, "review"),
    /한 일을 적으세요: task note 7 --did/,
  );
  const met = { line: 1, state: "met" as const, text: "사진으로 확인" },
    decide = { line: 2, state: "decide" as const, text: "사람이 정한다" };
  assert.throws(
    () => checkReport(report({ did: "창을 고침", results: [met] }), "review"),
    /완료 조건 2번의 답이 없습니다/,
  );
  assert.throws(
    () =>
      checkReport(
        report({ did: "창을 고침", results: [met, decide] }),
        "review",
      ),
    /어딜 보면 알 수 있는지/,
  );
  const full = report({
    did: "창을 고침",
    results: [met, decide],
    see: ["업무 보드 › 7번"],
  });
  checkReport(full, "review");
  assert.throws(
    () => checkReport(full, "done"),
    (e: any) => e.code === "OPEN_RESULTS",
  );
  assert.throws(
    () => checkReport(report({ results: [met] }), "done"),
    /한 일을 적으세요/,
  );
  assert.throws(
    () => checkReport(full, "done"),
    /완료 조건 2번의 답이 --met이 아니라 완료할 수 없습니다\. 확인했으면 task note 7 --met 2/,
  );
  checkReport({ ...report({ results: [met] }), kind: "story" }, "done");
  checkReport(
    report({
      did: "창을 고침",
      results: [met, { ...met, line: 2 }],
      see: ["업무 보드 › 7번"],
    }),
    "done",
  );
  checkReport(task, "doing");
});

test("completion keeps who and when until the Task leaves done, and other moves keep the evidence", () => {
  const done = moveTask(open, "done", "테스트 통과", "cli", 10);
  assert.deepEqual(done, {
    status: "done",
    evidence: "테스트 통과",
    done_by: "cli",
    done_at: 10,
  });
  const again = moveTask({ ...open, ...done }, "done", "재확인", "user", 20);
  assert.equal(again.done_at, 10);
  assert.equal(again.evidence, "재확인");
  assert.deepEqual(
    moveTask({ ...open, ...done }, "doing", undefined, "user", 30),
    {
      status: "doing",
      evidence: "테스트 통과",
      done_by: null,
      done_at: null,
    },
  );
});

test("only a person moves a closed Task, whoever closed it", () => {
  for (const closed of [
    { ...open, status: "done" as const, done_by: "cli" as const, done_at: 1 },
    {
      ...open,
      status: "cancelled" as const,
      evidence: "안 하기로 함",
      done_by: "user" as const,
      done_at: 1,
    },
  ])
    for (const status of ["doing", "done", "cancelled"])
      assert.throws(
        () => moveTask(closed, status, "근거", "cli", 2),
        (e: any) => e.code === "TASK_CLOSED",
      );
});

test("the Approvals draft names the supplied cards once and leaves sending to the person in either language", () => {
  for (const language of ["ko", "en"]) {
    const draft = approvalQuestion("cli", [39, 5, 8], language);
    assert.deepEqual(draft.match(/#\d+/g), ["#39", "#5", "#8"]);
    assert.ok(draft.includes("cli task N"));
    assert.doesNotMatch(draft, /[\r\n]/);
    assert.equal(/[가-힣]/.test(draft), language === "ko");
  }
});

test("a person is needed for review and for blocked Tasks that are not done", () => {
  for (const [status, blocked, expected] of [
    ["review", null, true],
    ["todo", "질문", true],
    ["backlog", "질문", true],
    ["doing", null, false],
    ["done", "질문", false],
  ] as const)
    assert.equal(needsPerson({ status, blocked }), expected, status);
});

test("the Work count leaves the backlog and Stories out", () => {
  assert.deepEqual(
    taskCount([
      ...["backlog", "todo", "doing", "review", "done", "done"].map(
        (status) => ({ status, kind: "task" }) as WorkTask,
      ),
      { status: "done", kind: "story" } as WorkTask,
    ]),
    { done: 2, total: 5 },
  );
  assert.deepEqual(taskCount([]), { done: 0, total: 0 });
});

test("the board lists columns in order, then in the order a person set, then by number", () => {
  const task = (
    number: number,
    status: WorkTask["status"],
    position: number | null = null,
  ) => ({ number, status, position }) as WorkTask;
  const sorted = [
    task(4, "review"),
    task(1, "todo"),
    task(3, "todo", 0.5),
    task(2, "backlog"),
    task(5, "doing"),
  ].sort(boardOrder);
  assert.deepEqual(
    sorted.map((t) => t.number),
    [2, 3, 1, 5, 4],
  );
});

test("a due date must be a day that exists", () => {
  assert.equal(taskDue("2024-02-29"), "2024-02-29");
  for (const due of ["2026-02-29", "2026-02-31", "2026-04-31", "2026-13-01"])
    assert.throws(() => taskDue(due), /마감일은 2026-11-04처럼/);
});

test("a short card link gets the Work it is read in, and a link that already names a Work stays", () => {
  const work = "11111111-1111-4111-8111-111111111111";
  assert.equal(
    taskLinksOf("[카드](jipsa://task/7), jipsa://task/12.", work),
    `[카드](jipsa://task/${work}/7), jipsa://task/${work}/12.`,
  );
  assert.equal(
    taskLinksOf(`jipsa://task/${work}/7`, work),
    `jipsa://task/${work}/7`,
  );
  assert.equal(taskLinksOf("jipsa://task/7", null), "jipsa://task/7");
});
