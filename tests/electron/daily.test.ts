import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { SqliteRepository } from "../../packages/persistence";
import { DailyReport, WorkTasks, Workspace } from "../../packages/application";
import { removeTemp } from "./temp";
import {
  reportCells,
  reportCellRules,
  reportRow,
} from "../../packages/contracts";

const rowOf = (daily: DailyReport, number: number) => {
  const { written, notes } = daily.read();
  return { ...reportRow(notes[0], number), written };
};

test("the daily report holds post-its of three kinds in the order written, the AI changes rows and places by ID, the person orders the page and the side panel separately, and a new report keeps the places of reused IDs", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-daily-")),
    repo = new SqliteRepository(join(dir, "work.db")),
    daily = new DailyReport(repo),
    tasks = new WorkTasks(repo),
    app = new Workspace(repo);
  try {
    const make = async (title: string) =>
        (
          await app.dispatch("create_work", {
            title,
            brief: "b",
            references: [],
          })
        ).work.id,
      here = await make("결제"),
      there = await make("정산"),
      mine = tasks.add(here, { title: "재시도 설정", criteria: "c" }).number,
      other = tasks.add(there, { title: "정산 파일", criteria: "c" }).number;
    tasks.note(there, other, { due: "2026-12-01" });
    const ids = () => daily.read().notes.map((note) => note.id),
      side = () =>
        [...daily.read().notes]
          .sort((a, b) => a.side_position - b.side_position)
          .map((note) => note.id),
      note = (id: string, input = {}, place = {}) =>
        daily.put(
          "claude",
          "note",
          id,
          { title: id, body: { text: id, big: "" }, ...input },
          place,
        );
    assert.deepEqual(daily.read(), {
      written: null,
      agent: null,
      writer: null,
      notes: [],
    });
    assert.deepEqual(daily.start("codex", "conversation-1"), {
      started: true,
      previous: [],
    });
    note("summary", { width: "wide" });
    note("count", { color: "sky", width: "narrow" });
    daily.put(
      "codex",
      "list",
      "prs",
      {
        title: "오늘 리뷰할 PR",
        body: daily.list(
          ["PR:text", "상태:state", "링크:link"],
          ["api #1|warn:리뷰 대기|https://example.com/1", "web #2|ok:승인|"],
          1,
          "doc-1",
        ),
      },
      {},
    );
    daily.put(
      "codex",
      "board",
      "cards",
      {
        title: "카드",
        body: daily.board(
          here,
          ["할 일", "검토"],
          [
            ["할 일", String(mine)],
            ["검토", "정산#" + other],
          ],
          [["검토", "PROJ-1 쿠폰"]],
        ),
      },
      {},
    );
    const report = daily.read();
    assert.deepEqual(
      [report.agent, report.writer],
      ["codex", "conversation-1"],
      "the report remembers which AI and which conversation wrote it",
    );
    assert.deepEqual(ids(), ["summary", "count", "prs", "cards"]);
    assert.deepEqual(
      report.notes.map(({ kind, color, width }) => [kind, color, width]),
      [
        ["note", "yellow", "wide"],
        ["note", "sky", "narrow"],
        ["list", "yellow", "normal"],
        ["board", "yellow", "normal"],
      ],
    );
    assert.deepEqual(
      [
        report.notes[2].columns,
        report.notes[2].rows,
        report.notes[2].show,
        report.notes[2].doc,
      ],
      [
        [
          { name: "PR", type: "text" },
          { name: "상태", type: "state" },
          { name: "링크", type: "link" },
        ],
        [
          ["api #1", "warn:리뷰 대기", "https://example.com/1"],
          ["web #2", "ok:승인", ""],
        ],
        1,
        "doc-1",
      ],
    );
    assert.deepEqual(report.notes[3].items, [
      {
        column: "할 일",
        work_id: here,
        number: mine,
        title: "재시도 설정",
        status: "todo",
        sent: false,
        due: "",
        work: "결제",
      },
      {
        column: "검토",
        work_id: there,
        number: other,
        title: "정산 파일",
        status: "todo",
        sent: false,
        due: "2026-12-01",
        work: "정산",
      },
      { column: "검토", text: "PROJ-1 쿠폰" },
    ]);
    tasks.send(there, other, here);
    assert.deepEqual(
      (({ status, sent }) => [status, sent])(daily.read().notes[3].items[1]),
      ["cancelled", true],
      "a card sent to another Work shows as closed and sent on a board post-it",
    );

    daily.row("prs", {
      add: ["cli #3||"],
      set: ["1", "api #1|ok:승인|"],
      remove: ["2"],
    });
    assert.deepEqual(daily.read().notes[2].rows, [
      ["api #1", "ok:승인", ""],
      ["cli #3", "", ""],
    ]);
    daily.move(
      "cards",
      { after: "summary" },
      { width: "wide", color: "green" },
    );
    assert.deepEqual(ids(), ["summary", "cards", "count", "prs"]);
    daily.move("prs", { first: true }, {});
    assert.deepEqual(ids(), ["prs", "summary", "cards", "count"]);
    assert.deepEqual(side(), ["summary", "count", "prs", "cards"]);

    daily.order(["count", "prs", "summary", "cards"], true);
    assert.deepEqual(side(), ["count", "prs", "summary", "cards"]);
    assert.deepEqual(
      ids(),
      ["prs", "summary", "cards", "count"],
      "ordering the side panel leaves the page as it was",
    );
    daily.order(["count", "prs", "summary", "cards"], false);
    daily.order(["cards", "summary", "prs", "count"], true);
    assert.deepEqual(ids(), ["count", "prs", "summary", "cards"]);
    assert.deepEqual(side(), ["cards", "summary", "prs", "count"]);

    daily.remove("summary");
    assert.deepEqual(ids(), ["count", "prs", "cards"]);
    assert.deepEqual(
      daily.start("claude").previous.map(({ id }) => id),
      ["count", "prs", "cards"],
    );
    assert.deepEqual(daily.read().notes, []);
    assert.equal(daily.read().agent, "claude");
    note("cards");
    note("fresh");
    note("count");
    assert.deepEqual(
      ids(),
      ["count", "cards", "fresh"],
      "reused IDs take the place the person left them at, a new one goes last",
    );
    assert.deepEqual(side(), ["cards", "count", "fresh"]);
    assert.deepEqual(
      daily.read().notes.map(({ width, color }) => [width, color]),
      [
        ["narrow", "sky"],
        ["wide", "green"],
        ["normal", "yellow"],
      ],
      "width and colour stay too unless the AI gives new ones",
    );
    tasks.move(here, mine, "cancelled", "안 함", "cli");
    repo.delete("work_tasks", { work_id: there, number: other });
    daily.put(
      "claude",
      "board",
      "cards",
      {
        title: "카드",
        body: {
          columns: ["검토"],
          items: [{ column: "검토", work_id: there, number: other }],
        },
      },
      {},
    );
    assert.deepEqual(
      daily.read().notes[1].items,
      [],
      "a card that no longer exists drops out of the board",
    );

    daily.put(
      "claude",
      "times",
      "schedule",
      {
        title: "오늘 일정",
        body: daily.times([
          "23:58-23:59|마지막 일정",
          "16:00-17:00|파트너 회의",
          "09:30-09:45| 스탠드업 ",
        ]),
      },
      {},
    );
    assert.deepEqual(
      daily.read().notes.find((note) => note.id === "schedule").slots,
      [
        { from: "09:30", to: "09:45", text: "스탠드업" },
        { from: "16:00", to: "17:00", text: "파트너 회의" },
        { from: "23:58", to: "23:59", text: "마지막 일정" },
      ],
      "a timetable keeps its slots in time order, whatever order they were written in",
    );

    daily.put(
      "claude",
      "calendar",
      "month",
      {
        title: "12월 일정",
        body: daily.calendar(
          [
            "2026-12-15~2026-12-17|팀 워크숍|green",
            "2026-12-10| !계약 마감 |pink",
            "2026-11-28~2026-12-02|이사",
          ],
          "2026-12",
        ),
      },
      {},
    );
    const month = daily.read().notes.find((note) => note.id === "month");
    assert.deepEqual(
      [month.month, month.days],
      [
        "2026-12",
        [
          {
            from: "2026-11-28",
            to: "2026-12-02",
            text: "이사",
            color: "",
            key: false,
          },
          {
            from: "2026-12-10",
            to: "2026-12-10",
            text: "계약 마감",
            color: "pink",
            key: true,
          },
          {
            from: "2026-12-15",
            to: "2026-12-17",
            text: "팀 워크숍",
            color: "green",
            key: false,
          },
        ],
      ],
      "a calendar keeps its days in date order, each with its colour and whether it must be kept",
    );
    assert.equal(
      daily.calendar(["2026-12-10|마감"], undefined).month,
      "2026-12",
      "without --month a calendar shows the month of its first day",
    );
    for (const [days, shown, message] of [
      [["2026-02-30|없는 날"], undefined, /YYYY-MM-DD/],
      [["2026-12-17~2026-12-15|거꾸로"], undefined, /YYYY-MM-DD/],
      [["2026-12-15~2026-12-17~2026-12-29|날짜 셋"], undefined, /YYYY-MM-DD/],
      [["2026-12-10|마감|red"], undefined, /yellow/],
      [[], undefined, /하나 이상/],
      [["2026-12-10|마감"], "2026-13", /YYYY-MM으로/],
      [["2026-12-10|마감", "2027-01-05|다음 달"], undefined, /한 달/],
    ] as [string[], string | undefined, RegExp][])
      assert.throws(() => daily.calendar(days, shown), message);

    for (const [run, message] of [
      [() => note("Bad ID"), /영문 소문자/],
      [() => note("x", { color: "red" }), /yellow/],
      [() => note("x", { width: "huge" }), /narrow/],
      [() => note("x", {}, { after: "nope" }), /포스트잇이 없습니다/],
      [() => daily.list(["PR"], [], undefined, undefined), /이름:종류/],
      [() => daily.list(["PR:text"], ["a|b"], undefined, undefined), /칸 수/],
      [() => daily.list(["PR:text"], [], 0, undefined), /--show/],
      [() => daily.board(here, ["칸"], [["없는 칸", "1"]], []), /없는 칸/],
      [() => daily.board(here, ["칸"], [["칸", "99"]], []), /카드를 찾을 수/],
      [() => daily.row("count", { add: ["a"] }), /리스트 포스트잇에만/],
      [() => daily.times([]), /하나 이상/],
      [() => daily.times(["9:00-10:00|회의"]), /HH:MM/],
      [() => daily.times(["23:00-24:00|회의"]), /HH:MM/],
      [() => daily.times(["12:60-13:30|회의"]), /HH:MM/],
      [() => daily.times(["10:00-11:00|"]), /HH:MM/],
      [() => daily.times(["10:00-09:00|회의"]), /끝은 시작보다/],
      [() => daily.times(["10:00-11:00|가", "10:30-11:30|나"]), /겹치는/],
      [() => daily.remove("summary"), /포스트잇이 없습니다/],
    ] as const)
      assert.throws(run, message);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a title marker can follow its paper or keep its own colour across edits and a new daily report", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-daily-markers-")),
    repo = new SqliteRepository(join(dir, "work.db")),
    daily = new DailyReport(repo),
    read = () => daily.read().notes[0],
    write = (look = {}) =>
      daily.put(
        "codex",
        "list",
        "todo",
        {
          title: "오늘 할 일",
          ...look,
          body: daily.list(["Task:text"], ["Review"], undefined, undefined),
        },
        {},
      );
  try {
    write({ color: "sky" });
    assert.equal(read().marker, undefined);
    daily.move("todo", {}, { marker: "pink" });
    const checked = daily.check("todo", rowOf(daily, 1), true).notes[0].done;
    daily.row("todo", { add: ["Deploy"] });
    assert.equal(read().marker, "pink");
    write({ color: "green" });
    assert.deepEqual(
      [read().color, read().marker, read().done],
      ["green", "pink", checked],
    );
    assert.throws(() => write({ marker: "red" }), /사인펜/);
    assert.throws(() => daily.move("todo", {}, { marker: "red" }), /사인펜/);
    daily.start("claude");
    write();
    assert.deepEqual(
      [read().color, read().marker, read().done],
      ["green", "pink", {}],
    );
    write({ marker: "purple" });
    assert.equal(read().marker, "purple");
    daily.move("todo", {}, { marker: "auto", color: "yellow" });
    assert.deepEqual([read().color, read().marker], ["yellow", undefined]);
    assert.deepEqual(read().rows, [["Review"]]);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a list check belongs to one row: identical rows check apart, removing a row moves the checks below it up, and checks saved by row text still read", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-daily-rows-")),
    repo = new SqliteRepository(join(dir, "work.db")),
    daily = new DailyReport(repo),
    done = () => daily.read().notes[0].done;
  try {
    daily.put(
      "claude",
      "list",
      "todo",
      {
        title: "Today",
        body: daily.list(
          ["Task:text"],
          ["Call back", "Call back", "Deploy"],
          undefined,
          null,
        ),
      },
      {},
    );
    const at = daily.check("todo", rowOf(daily, 2), true).notes[0].done[2];
    assert.deepEqual(done(), { 2: at }, "only the checked copy is checked");
    daily.check("todo", rowOf(daily, 3), true);
    daily.row("todo", { remove: ["1"] });
    assert.deepEqual(Object.keys(done()), ["1", "2"]);
    assert.equal(done()[1], at);
    repo.update(
      "daily_notes",
      { id: "todo" },
      {
        body_json: JSON.stringify({
          columns: [{ name: "Task", type: "text" }],
          rows: [["Call back"], ["Deploy"]],
          show: null,
          doc: null,
          done: { Deploy: at },
        }),
      },
    );
    assert.deepEqual(
      done(),
      { 2: at },
      "a check saved by row text still shows",
    );
    daily.check("todo", rowOf(daily, 1), true);
    assert.equal(done()[2], at, "and survives the next check");
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the person checks a list row off with its time, the check survives reading again and rewriting the same row, shows in jipsa daily, and undo clears it", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-daily-check-")),
    db = join(dir, "work.db"),
    repo = new SqliteRepository(db),
    daily = new DailyReport(repo),
    list = (rows: string[]) =>
      daily.put(
        "claude",
        "list",
        "todo",
        {
          title: "Today",
          body: daily.list(["Task:text", "From:text"], rows, undefined, null),
        },
        {},
      ),
    done = () => daily.read().notes[0].done;
  try {
    list(["PR #41 review|GitHub", "PROJ-12 deploy|Jira"]);
    assert.deepEqual(done(), {});
    const before = Date.now() / 1000,
      at = daily.check("todo", rowOf(daily, 2), true).notes[0].done[2];
    assert.ok(at >= before && at <= Date.now() / 1000);
    assert.deepEqual(new DailyReport(repo).read().notes[0].done, { 2: at });
    assert.deepEqual(
      JSON.parse(
        execFileSync(
          process.execPath,
          [join(__dirname, "../../apps/cli/index.js"), db, "", "daily"],
          { encoding: "utf8", env: { ...process.env, JIPSA_SESSION: "" } },
        ),
      ).notes[0].done,
      { 2: at },
      "jipsa daily shows the AI which rows the person finished",
    );
    list(["PROJ-12 deploy|Jira", "Payment alert|Slack"]);
    assert.deepEqual(
      done(),
      { 1: at },
      "rewriting the list keeps the check on the row whose text stayed",
    );
    daily.row("todo", { set: ["1", "PROJ-12 deploy|Jira, approved"] });
    assert.deepEqual(done(), { 1: at }, "editing a row keeps its check");
    daily.check("todo", rowOf(daily, 2), true);
    daily.check("todo", rowOf(daily, 1), false);
    assert.deepEqual(Object.keys(done()), ["2"], "undo clears only that row");
    daily.start("claude");
    list(["PROJ-12 deploy|Jira", "Payment alert|Slack"]);
    assert.deepEqual(done(), {}, "a new report starts unchecked");
    assert.throws(
      () => daily.check("todo", rowOf(daily, 3), true),
      /그 번호의 줄이 없습니다/,
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the person types a value into a list row's input column, the value keeps its row across rewrites and row removal, shows in jipsa daily, and an empty entry clears it", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-daily-enter-")),
    db = join(dir, "work.db"),
    repo = new SqliteRepository(db),
    daily = new DailyReport(repo),
    list = (rows: string[], columns = ["Ticket:text", "Hours:input"]) =>
      daily.put(
        "claude",
        "list",
        "hours",
        {
          title: "Hours",
          body: daily.list(columns, rows, undefined, null),
        },
        {},
      ),
    entered = () => daily.read().notes[0].entered;
  try {
    list(["PROJ-1 12-10|h", "PROJ-2 12-10|h", "PROJ-3 12-11|h"]);
    assert.deepEqual(entered(), {});
    const before = Date.now() / 1000,
      typed = daily.enter("hours", rowOf(daily, 2), " 1.5 ").notes[0]
        .entered[2];
    assert.equal(typed.value, "1.5");
    assert.ok(typed.at >= before && typed.at <= Date.now() / 1000);
    assert.deepEqual(
      JSON.parse(
        execFileSync(
          process.execPath,
          [join(__dirname, "../../apps/cli/index.js"), db, "", "daily"],
          { encoding: "utf8", env: { ...process.env, JIPSA_SESSION: "" } },
        ),
      ).notes[0].entered,
      { 2: typed },
      "jipsa daily shows the AI what the person typed in which row",
    );
    list(["PROJ-2 12-10|h", "PROJ-4 12-11|h"]);
    assert.deepEqual(
      entered(),
      { 1: typed },
      "rewriting the list keeps the value on the row whose text stayed",
    );
    daily.enter("hours", rowOf(daily, 2), "2");
    daily.row("hours", { remove: ["1"] });
    assert.equal(
      entered()[1].value,
      "2",
      "removing a row takes its value with it and moves the rest up",
    );
    assert.deepEqual(Object.keys(entered()), ["1"]);
    daily.enter("hours", rowOf(daily, 1), "");
    assert.deepEqual(entered(), {}, "an empty entry clears the value");
    daily.enter("hours", rowOf(daily, 1), "3");
    list(["PROJ-4 12-11|h"], ["Ticket:text", "Cost:input"]);
    assert.deepEqual(
      entered(),
      {},
      "the same hint in a different input column is a new question",
    );
    daily.enter("hours", rowOf(daily, 1), "5");
    list(["PROJ-4 12-11|h"], ["Ticket:text", "Cost:text"]);
    assert.deepEqual(entered(), {}, "a list with no input has no answers");
    list(["PROJ-4 12-11|h"], ["Ticket:text", "Cost:input"]);
    assert.deepEqual(
      entered(),
      {},
      "adding the input back does not restore the old answer",
    );
    list(["PROJ-1|done"], ["Ticket:text", "State:text"]);
    assert.throws(
      () => daily.enter("hours", rowOf(daily, 1), "1"),
      /입력 칸이 있는 그 번호의 줄이 없습니다/,
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("daily new rejects edits and checks from the previous report even when its writer, list and clock are reused", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-new-report-")),
    repo = new SqliteRepository(join(dir, "work.db")),
    daily = new DailyReport(repo);
  const now = Date.now();
  t.mock.method(Date, "now", () => now);
  const start = (writer: string) => {
    daily.start("codex", writer);
    daily.put(
      "codex",
      "list",
      "time",
      {
        title: "Time",
        body: daily.list(
          ["Task:text", "Hours:input"],
          ["A|h"],
          undefined,
          null,
        ),
      },
      {},
      writer,
    );
  };
  try {
    start("first");
    for (const writer of ["first", "second"]) {
      const old = rowOf(daily, 1);
      start(writer);
      assert.throws(() => daily.enter("time", old, "2"), { code: "CONFLICT" });
      assert.throws(() => daily.check("time", old, true), { code: "CONFLICT" });
      const note = daily.read().notes[0];
      assert.deepEqual(note.entered, {});
      assert.deepEqual(note.done, {});
      daily.enter("time", rowOf(daily, 1), "1");
      assert.equal(daily.read().notes[0].entered[1].value, "1");
    }
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("a delayed list action follows a unique row, but cannot pick between duplicates or answer a renamed question", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-row-change-")),
    repo = new SqliteRepository(join(dir, "work.db")),
    daily = new DailyReport(repo);
  const list = (rows: string[], input = "Hours") =>
    daily.put(
      "codex",
      "list",
      "time",
      {
        title: "Time",
        body: daily.list(
          ["Task:text", input + ":input"],
          rows,
          undefined,
          null,
        ),
      },
      {},
    );
  try {
    list(["A|h", "B|h"]);
    const old = rowOf(daily, 2);
    list(["B|h", "A|h"]);
    daily.check("time", old, true);
    assert.deepEqual(Object.keys(daily.read().notes[0].done), ["1"]);
    list(["B|h", "B|h"]);
    assert.throws(() => daily.enter("time", old, "2"), { code: "CONFLICT" });
    const second = rowOf(daily, 2);
    daily.enter("time", second, "3");
    assert.deepEqual(Object.keys(daily.read().notes[0].entered), ["2"]);
    list(["B|h"]);
    assert.throws(() => daily.check("time", second, false), {
      code: "CONFLICT",
    });
    list(["B|h"], "Fee");
    assert.throws(() => daily.enter("time", old, "1"), { code: "CONFLICT" });
    assert.deepEqual(daily.read().notes[0].entered, {});
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("the prompt check requires an editable table still visible on the requested screen", async () => {
  const { observe } = require("../../../scripts/prompt-eval/run.cjs");
  const scenarios = require("../../../scripts/prompt-eval/scenarios.cjs");
  const args =
    "daily list time --column Title:text --row A:input --row B --row C".split(
      " ",
    );
  const dir = mkdtempSync(join(tmpdir(), "jipsa-input-eval-")),
    db = join(dir, "work.db"),
    repo = new SqliteRepository(db),
    app = new Workspace(repo),
    daily = new DailyReport(repo);
  try {
    const { work } = await app.dispatch("create_work", {
      title: "One",
      brief: "b",
      references: [],
    });
    const { session } = await app.dispatch("session", {
      agent: "codex",
      cwd: dir,
      work_id: work.id,
    });
    const world = { db, work: work.id, other: "other", session: session.id };
    const passes = (name: string) => {
      const results: boolean[] = [];
      scenarios[name].checks(
        observe(world),
        [{ args, code: 0 }],
        (_: string, ok: boolean) => results.push(ok),
      );
      return results.length > 0 && results.every(Boolean);
    };
    const put = (type: string) => {
      const body = daily.list(
        ["Title:text", "Answer:" + type],
        ["A:input|h", "B|h", "C|h"],
        undefined,
        null,
      );
      daily.put("codex", "list", "time", { title: "Time", body }, {});
      return body;
    };
    put("text");
    assert.equal(passes("dailyHours"), false);
    for (const type of reportCells) {
      if (reportCellRules[type].display !== "input") continue;
      const list = put(type);
      assert.ok(passes("dailyHours") && passes("memoAsk"), type);
      assert.equal(passes("memoAskHere"), false);
      daily.start("codex");
      assert.equal(passes("dailyHours"), false);
      const { note } = app.saveMemo({
        session_id: session.id,
        content: "Time",
        list,
      });
      assert.ok(passes("memoAskHere") && passes("memoAsk"), type);
      assert.equal(passes("memoAskRows"), false);
      const { note: updated } = app.saveMemo({
        id: note.id,
        version: note.version,
        content: note.content,
        list: {
          ...list,
          rows: Array.from({ length: 20 }, (_, i) => [String(i + 1), "h"]),
        },
      });
      assert.ok(passes("memoAskRows"), type);
      app.memoState({ id: note.id, version: updated.version, archived: true });
      assert.equal(passes("memoAskRows"), false);
    }
  } finally {
    repo.close();
    removeTemp(dir);
  }
});
