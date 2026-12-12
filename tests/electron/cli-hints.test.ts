import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { SqliteRepository } from "../../packages/persistence";
import { Workspace, workGuide } from "../../packages/application";
import {
  commands,
  dailyWidths,
  groups,
  reportCells,
  reportKinds,
  reportStates,
  resultOptions,
  translations,
} from "../../packages/contracts";
import {
  resultStates,
  taskPlanHeadings,
  taskStartStatuses,
  taskStatusNames,
  taskStatusRules,
  taskStatuses,
  taskTypeNames,
  taskTypes,
  prLinkStateNames,
} from "../../packages/tasks/shared";
import {
  documentKinds,
  documentStateRules,
  documentStates,
} from "../../packages/documents/shared";
import { workStatuses } from "../../packages/works/shared";
import { sessionMarks } from "../../packages/conversations/shared";
import { agents } from "../../packages/agents/shared";

test("command results carry a next hint only when its condition holds, and finishing a Work with open Tasks is refused with the fix", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-hints-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const work = (
      await new Workspace(repo)
        .dispatch("create_work", {
          title: "W",
          brief: "b",
          references: [],
        })
        .finally(() => repo.close())
    ).work.id;
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) => {
      const r = spawnSync(process.execPath, [cli, db, work, ...args], {
        encoding: "utf8",
      });
      return JSON.parse(r.stdout || r.stderr);
    };
    const story = run(
      "story",
      "add",
      "결과",
      "--why",
      "w",
      "--criteria",
      "c",
    ).number;
    const child = run(
      "task",
      "add",
      "할 일",
      "--criteria",
      "c",
      "--story",
      String(story),
    ).number;
    assert.match(run("task", String(child)).next, /Why is empty/);
    run("task", "note", String(child), "--why", "이유");
    assert.equal(run("task", String(child)).next, undefined);
    assert.match(
      run("task", "move", String(child), "doing").next,
      new RegExp(`Move Story #${story} to doing`),
    );
    run(
      "task",
      "note",
      String(child),
      "--did",
      "함",
      "--met",
      "1",
      "확인",
      "--see",
      "화면",
    );
    assert.match(
      run("task", "move", String(child), "done", "--evidence", "테스트").next,
      new RegExp(`All Tasks of Story #${story} are closed`),
    );
    const qa = run(
      "task",
      "add",
      "확인",
      "--criteria",
      "c",
      "--why",
      "w",
      "--type",
      "qa",
    ).number;
    assert.match(run("task", "move", String(qa), "doing").next, /checks/);
    const refused = run("work", "status", "done");
    assert.equal(refused.error.code, "OPEN_TASKS");
    assert.match(refused.error.message, new RegExp(`#${story}.*task move`));
    const file = join(dir, "plan.md");
    writeFileSync(file, "# a");
    const first = run("save", "plan", file, "--purpose", "첫 기획");
    assert.match(first.next, /jipsa folder .* "folder name"/);
    assert.doesNotMatch(first.next, /Documents of the same kind/);
    const other = join(dir, "other.md");
    writeFileSync(other, "# b");
    assert.match(
      run("save", "plan", other, "--purpose", "둘째").next,
      /Documents of the same kind: plan\.md\(첫 기획\)/,
    );
    writeFileSync(file, "# a2");
    assert.equal(run("save", "plan", file).next, undefined);
    run(
      "deploy",
      "add",
      "11-07 배포",
      String(child),
      "--service",
      "api@a1b2c3d",
      "--why",
      "api 먼저",
    );
    const card = run(
      "task",
      "add",
      "따로",
      "--criteria",
      "c",
      "--why",
      "w",
    ).number;
    const second = run(
      "deploy",
      "add",
      "11-08 배포",
      String(card),
      "--service",
      "web@a1b2c3d",
    );
    assert.equal(
      run("daily", "list", "점검", "--column", "이름:text", "--doc", "nope")
        .error.code,
      "DOCUMENT_NOT_FOUND",
    );
    assert.match(
      run("task", "note", String(card), "--link", "jipsa://doc/abc", "기획서")
        .error.message,
      /--doc abc/,
    );
    assert.match(
      run("task", "note", String(card), "--link", "jipsa://task/1", "같은 일")
        .error.message,
      /jipsa task link N WORK M/,
    );
    run("daily", "list", "prs", "--column", "이름:text", "--row", "PR 하나");
    for (const [command, options] of [
      ["note", "--text, --big"],
      ["move", "--after, --first, --width, --color"],
      ["row", "--add, --set, --remove"],
    ]) {
      const [reason, usage] = run("daily", command, "prs").error.message.split(
        "\n",
      );
      assert.ok(
        options.split(", ").every((option) => reason.includes(option)) &&
          usage.startsWith(`Usage: jipsa daily ${command} ID `),
        reason,
      );
    }
    assert.deepEqual(
      run("daily").notes.map((note: any) => [note.id, note.kind]),
      [["prs", "list"]],
    );
    assert.equal(run("daily", "note", "prs", "--big", "3").kind, "note");
    assert.equal(run("daily", "move", "prs", "--first", "yes").moved, true);
    for (const written of [
      ["--merged", "api@a1b2c3d"],
      ["--deploy-note", "18시 이후"],
    ]) {
      const onStory = run("task", "note", String(story), ...written).error;
      assert.equal(onStory.code, "STORY_ITEM");
      assert.match(
        onStory.message,
        new RegExp(
          `Story #${story} takes no merge commits.*on the card that merged`,
        ),
      );
    }
    assert.deepEqual(
      run("deploy", "list").candidates.map((c: any) => c.kind),
      [],
    );
    const storyPr = "https://github.com/acme/api/pull/7";
    assert.equal(
      run(
        "task",
        "note",
        String(story),
        "--pr",
        storyPr,
        "--pr-state",
        storyPr,
        "merged",
        "--merged",
        "none",
      ).record.pr_states[storyPr],
      "merged",
    );
    assert.match(second.next, /Created a new deploy "11-08 배포".*11-07 배포/);
    assert.doesNotMatch(second.next, /Deploy order/);
    assert.equal(
      run(
        "deploy",
        "add",
        "11-07 배포",
        String(child),
        "--service",
        "api@a1b2c3d",
      ).next,
      undefined,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a blank value is refused with a message naming what is missing", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-blank-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const work = (
      await new Workspace(repo)
        .dispatch("create_work", {
          title: "W",
          brief: "b",
          references: [],
        })
        .finally(() => repo.close())
    ).work.id;
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) =>
      JSON.parse(
        spawnSync(process.execPath, [cli, db, work, ...args], {
          encoding: "utf8",
        }).stdout,
      );
    const card = String(run("task", "add", "카드", "--criteria", "c").number);
    run("deploy", "add", "11-07 배포", card, "--service", "api@a1b2c3d");
    const file = join(dir, "plan.md");
    writeFileSync(file, "# a");
    const saved = run(
      "save",
      "plan",
      file,
      "--purpose",
      "첫 기획",
      "--folder",
      "   ",
    );
    assert.equal(saved.folder, null);
    for (const [args, message] of [
      [["task", "add", "   "], "Write a summary"],
      [["task", "note", card, "--subtask", "   "], "Write the checklist item"],
      [["deploy", "add", "", card, "--service", "api"], "Write a deploy name"],
      [["deploy", "rename", "11-07 배포", " "], "Write a deploy name"],
      [["work", "rename", "   "], "Work title: a non-empty string is required"],
      [["work", "brief", "   "], "Request: a non-empty string is required"],
      [["ref", "   "], "References: a non-empty string is required"],
      [["ticket", "   "], "Issue key: a non-empty string is required"],
      [["purpose", saved.document_id, "   "], "Write a purpose"],
      [["daily", "board", "b", "--column", ""], "Give each --column a name"],
    ] as [string[], string][])
      assert.equal(run(...args).error?.message, message, args.join(" "));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("help and errors that spell out a definition's members name every member", async () => {
  const has = (text: string, part: string) =>
    assert.ok(text.includes(part), `${part} is missing from: ${text}`);
  assert.equal(commands.workStatus.args[0], workStatuses.join("|"));
  for (const status of workStatuses) has(commands.workStatus.about, status);
  assert.deepEqual(
    commands.conversationMark.args[0].split("|").sort(),
    [...sessionMarks].sort(),
  );
  for (const mark of sessionMarks) has(commands.conversationMark.about, mark);
  for (const [state, name] of Object.entries(documentStates))
    has(commands.record.about, `${state}=`);
  const ruled = (rule: "needsReason" | "needsPerson") =>
    Object.entries(documentStateRules)
      .filter(([, rules]) => rules[rule])
      .map(([state]) => state)
      .join("/");
  has(commands.record.about, `for ${ruled("needsReason")}, write the evidence`);
  has(commands.record.about, `change to ${ruled("needsPerson")} or`);
  has(
    commands.taskMove.about,
    `For ${taskStatuses.filter((s) => taskStatusRules[s].finished).join("/")}, write`,
  );
  assert.deepEqual(
    resultOptions,
    resultStates.map((state) => `--${state}`),
  );
  for (const state of Object.keys(prLinkStateNames))
    has(commands.taskNote.options["--pr-state"].help, state);
  const type = commands.taskAdd.options["--type"];
  assert.equal(type.value, taskTypes.join("|"));
  for (const kind of taskTypes) {
    has(type.help, `${kind}=${taskTypeNames[kind][1]}`);
    has(groups.task.intro.split("Kinds:")[1], `${kind}=`);
  }
  for (const status of taskStatuses)
    has(
      groups.task.intro.split("Kinds:")[0],
      `${status}=${taskStatusNames[status][1]}`,
    );
  for (const add of [
    commands.dailyNote,
    commands.dailyList,
    commands.dailyBoard,
    commands.dailyTimes,
    commands.dailyCalendar,
    commands.dailyMove,
  ]) {
    assert.equal(add.options["--width"].value, dailyWidths.join("|"));
    for (const width of dailyWidths)
      has(add.options["--width"].help, `${width}=`);
  }
  const column = commands.dailyList.options["--column"].help;
  for (const cell of reportCells) has(column.split("Kinds:")[1], `${cell}=`);
  for (const state of reportStates) has(column, `${state}:=`);
  for (const kind of reportKinds) has(groups.daily.intro, `(${kind})`);
  for (const kind of taskTypes)
    has(
      commands.taskNote.options["--plan"].help,
      `${taskTypeNames[kind][1]}: ${taskPlanHeadings[kind].join("·")}`,
    );
  for (const add of [commands.storyAdd, commands.taskAdd])
    assert.equal(add.options["--status"].value, taskStartStatuses.join("|"));
  for (const kind of Object.keys(documentKinds))
    has(groups.documents.intro, `${kind}=`);
  const reasonStates = Object.entries(documentStateRules)
    .filter(([, rule]) => rule.needsReason)
    .map(([state]) => documentStates[state as keyof typeof documentStates]);
  const reasonNames = readFileSync(
    join(__dirname, "../../../packages/application/document-status.ts"),
    "utf8",
  )
    .match(/fail\("([^"]*) 상태의 근거를 적으세요"\)/)?.[1]
    .split("·");
  assert.equal(reasonNames?.length, reasonStates.length);
  reasonNames?.forEach((short, i) => has(reasonStates[i], short));
  const refused = await new Workspace({
    transaction: (run: () => unknown) => run(),
  } as any)
    .dispatch("session", { agent: "none" })
    .then(
      () => "",
      (e: Error) => e.message,
    );
  for (const [agent, { cli }] of Object.entries(agents))
    if (cli) has(refused, agent);
});

test("every screen name quoted in help and the guide is a name the screen shows", () => {
  const shown = new Set([
      ...Object.keys(translations),
      ...Object.values(translations),
    ]),
    texts = [
      workGuide(),
      ...Object.values(groups).map((group) => group.intro),
      ...Object.values(commands).flatMap((command) => [
        command.about,
        ...Object.values(
          command.options as Record<string, { help: string }>,
        ).map((option) => option.help),
      ]),
    ],
    quoted = texts.flatMap((text) =>
      [
        ...(text ?? "").matchAll(
          /(?<!\p{L})'([\p{Lu}\p{Script=Hangul}][^']*)'(?!\p{L})/gu,
        ),
      ].map((match) => match[1]),
    );
  assert.ok(quoted.length > 0);
  assert.deepEqual(
    quoted.filter((name) => !shown.has(name)),
    [],
  );
});
