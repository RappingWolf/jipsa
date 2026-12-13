import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, delimiter, resolve } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { workCommandDirectory } from "../../apps/desktop/main/work-command";
import { SqliteRepository } from "../../packages/persistence";
import {
  Workspace,
  guideDue,
  guideDelivery,
  withFirstGuide,
  workGuide,
  macroCatalog,
  seedMacroExamples,
  macroPrompt,
} from "../../packages/application";
import {
  taskClosesOnPersonWord,
  taskStatuses,
  taskTypes,
} from "../../packages/tasks";
import { loadRendererModule } from "./renderer-module";
import { commands, groups, withoutGuide } from "../../packages/contracts";
import {
  documentKinds,
  documentStateRules,
  documentStates,
} from "../../packages/documents";
import { ActivityRecords, TranscriptActivity } from "../../packages/activity";
import { defaultTerminalSize } from "../../packages/terminal/shared";
import { shell } from "./fake-cli";
import { removeTemp } from "./temp";

test("stable jipsa executable isolates terminals, tells the CLI which conversation runs it, and blocks changed Work contexts without redirecting background tasks", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-command-' "));
  try {
    const database = join(dir, "work.db"),
      cli = join(dir, "arguments.cjs");
    writeFileSync(cli, "console.log(JSON.stringify(process.argv.slice(2)))");
    const make = (terminal: string, work: string | null) =>
      workCommandDirectory(terminal, work, database, cli, process.execPath);
    const first = make("one", "work-a"),
      second = make("two", "work-b");
    const run = (path: string) =>
      JSON.parse(
        execFileSync(shell, ["-c", "jipsa list"], {
          encoding: "utf8",
          env: { ...process.env, PATH: path + delimiter + process.env.PATH },
        }),
      );
    assert.deepEqual(run(first), [database, "work-a", "list"]);
    assert.deepEqual(run(second), [database, "work-b", "list"]);
    const session = join(dir, "session.cjs");
    writeFileSync(
      session,
      "console.log(JSON.stringify(process.env.JIPSA_SESSION))",
    );
    assert.equal(
      run(
        workCommandDirectory(
          "three",
          "work-a",
          database,
          session,
          process.execPath,
          false,
          "conversation-1",
        ),
      ),
      "conversation-1",
    );
    workCommandDirectory(
      "one",
      "work-a",
      database,
      cli,
      process.execPath,
      true,
    );
    const changed = spawnSync(shell, ["-c", "jipsa list"], {
      encoding: "utf8",
      env: { ...process.env, PATH: first + delimiter + process.env.PATH },
    });
    assert.equal(changed.status, 2);
    assert.match(changed.stderr, /another Work/);
    assert.deepEqual(run(second), [database, "work-b", "list"]);
    make("one", null);
    assert.deepEqual(run(first), [database, "", "list"]);
  } finally {
    removeTemp(dir);
  }
});

test("the command examples in the guide and macros work on the first try", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-examples-"));
  const database = join(dir, "work.db");
  const repo = new SqliteRepository(database);
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "예시",
      brief: "b",
      references: [],
    });
    const { session } = await new Workspace(repo).dispatch("session", {
      agent: "claude",
      cwd: dir,
      work_id: work.id,
    });
    const path = workCommandDirectory(
      "examples",
      work.id,
      database,
      resolve("dist/apps/cli/index.js"),
      process.execPath,
      false,
      session.id,
    );
    const run = (command: string) => {
      const result = spawnSync(shell, ["-c", command], {
        cwd: dir,
        encoding: "utf8",
        env: {
          ...process.env,
          TMPDIR: dir,
          PATH: path + delimiter + process.env.PATH,
        },
      });
      assert.equal(result.status, 0, command + "\n" + result.stdout);
      return result.stdout;
    };
    const guide = workGuide();
    assert.equal(
      /Statuses: (.*?)\./
        .exec(run("jipsa task --help"))?.[1]
        .split(", ")
        .map((pair) => pair.split("=")[0])
        .join(),
      taskStatuses.join(),
    );
    assert.equal(
      /States: (.*?)\. /
        .exec(run("jipsa status --help"))?.[1]
        .split(", ")
        .map((pair) => pair.split("=")[0])
        .join(),
      Object.keys(documentStates).join(),
    );
    assert.equal(
      /Kinds: (.*?)\. /
        .exec(run("jipsa save --help"))?.[1]
        .split(", ")
        .map((pair) => pair.split("=")[0])
        .join(),
      Object.keys(documentKinds).join(),
    );
    const prompts = [guide];
    for (const language of ["ko", "en"])
      for (const macro of (() => {
        for (const saved of repo.listMacros()) repo.deleteMacro(saved.id);
        seedMacroExamples(repo, language);
        return macroCatalog(language, repo);
      })())
        prompts.push(
          macroPrompt(repo, { work_id: work.id, macro_id: macro.id, language })
            .prompt,
        );
    const adds = new Set(
      prompts.flatMap((text) =>
        [
          ...text.matchAll(
            /jipsa (?:task|story) add "[^"]*"(?: --\w+ "[^"]*")*(?: --status [a-z]+)?/g,
          ),
        ].map((match) => match[0]),
      ),
    );
    assert.ok(adds.size >= 4);
    for (const command of adds) run(command);
    for (const [file, text, save] of [
      ["spec.md", "# Spec 1", 'spec spec.md --purpose "무엇을 만들지"'],
      ["spec.md", "# Spec 2", "spec spec.md"],
      ["goal.md", "# 목표", "goal goal.md"],
      [
        "report.md",
        "# 보고",
        'report report.md --purpose "무엇을 확인했는지" --basis spec:2',
      ],
    ]) {
      writeFileSync(join(dir, file), text);
      run("jipsa save " + save);
    }
    const known = new Set([
      "--help",
      ...Object.values(commands).flatMap((command) =>
        Object.keys(command.options),
      ),
    ]);
    for (const text of prompts)
      for (const [option] of text.matchAll(/(?<![\w-])--[a-z][a-z-]*/g))
        assert.ok(known.has(option), option + " is not a Work CLI option");
    const lines = guide.split("\n"),
      first = lines.findIndex((line) => line.startsWith("Commands ")),
      core = lines.slice(0, first).join("\n");
    assert.ok(first > 0, "the guide ends with its command lines");
    assert.ok(
      core.length <= 3100,
      `the core rules are ${core.length} characters`,
    );
    for (const line of lines.slice(first))
      assert.ok(line.length <= 320, `${line} is ${line.length} characters`);
    assert.ok(guide.length <= 4700, `the guide is ${guide.length} characters`);
    assert.ok(guide.includes("jipsa <command> --help"));
    for (const command of Object.values(commands)) {
      const words = command.words.join(" "),
        help = run(`jipsa ${words} --help`);
      assert.ok(
        help.includes(command.about),
        `${words} --help lacks its about`,
      );
      for (const option of Object.keys(command.options))
        assert.ok(
          help.includes(option),
          `${option} is missing from ${words} --help`,
        );
    }
    const notes = new Set(
      prompts.flatMap((text) =>
        [...text.matchAll(/jipsa task note N --subtask "[^"]*"/g)].map(
          (match) => match[0],
        ),
      ),
    );
    assert.ok(notes.size >= 2);
    const board = JSON.parse(run("jipsa board")).tasks,
      task = String(board[0].number),
      sibling = String(
        board.find(
          (t: { number: number; status: string; story: number | null }) =>
            t.number !== board[0].number &&
            t.status === board[0].status &&
            t.story === board[0].story,
        ).number,
      );
    for (const command of notes) run(command.replace(" N ", ` ${task} `));
    const spec = JSON.parse(run("jipsa list")).find(
      (doc: { kind: string }) => doc.kind === "spec",
    ).document_id;
    const change = JSON.parse(run(`jipsa diff ${spec}`));
    assert.deepEqual(
      [change.base_version, change.version, change.added, change.removed],
      [1, 2, 1, 1],
    );
    assert.match(change.diff, /^- # Spec 1$/m);
    assert.match(change.diff, /^\+ # Spec 2$/m);
    const memo = JSON.parse(run('jipsa memo add "예시 메모"')).id;
    const firstOption = (line: string) => {
      let depth = 0,
        group = "",
        out = "",
        kept = false;
      for (const ch of line) {
        if (ch === "[" && ++depth === 1) continue;
        if (ch === "]" && depth-- === 1) {
          if (!kept) out += group.replace(/\s*\[[^\]]*\]/g, "");
          kept = true;
          group = "";
          continue;
        }
        if (depth) group += ch;
        else out += ch;
      }
      return out;
    };
    for (const [, line] of guide.matchAll(
      /^jipsa ((?!save |task add |story add |task link |agent done |continue ).+?) : /gm,
    ))
      run(
        "jipsa " +
          firstOption(line)
            .replace(/(\S+?)\|\S+/g, "$1")
            .replace(/\bDOCUMENT_ID\b/g, spec)
            .replace(/\bN\b/g, task)
            .replace(/\bMEMO\b/g, memo)
            .replace(/\bM\b/g, sibling)
            .replace(/\b(VERSION|K)\b/g, "1")
            .replace(/\bSTATUS\b/g, "doing")
            .replace("https://…", "https://example.com/a")
            .replace(/\s+/g, " ")
            .trim(),
      );
    const footer = /save (\w+) FILE (--purpose "[^"]*")/.exec(
      macroPrompt(repo, { work_id: work.id, macro_id: "plan" }).prompt,
    );
    writeFileSync(join(dir, "plan.md"), "# 계획");
    run(`jipsa save ${footer?.[1]} plan.md ${footer?.[2]}`);
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("every command belongs to exactly one command group, the guide's command lines name every group and only real commands, and every command says when and how to use it", () => {
  const guide = workGuide();
  for (const [id, command] of Object.entries(commands)) {
    assert.equal(
      Object.values(groups).filter(({ first }) =>
        (first as string[]).includes(command.words[0]),
      ).length,
      1,
      id,
    );
    assert.match(command.about, /^[^\n]+$/, id);
  }
  const listed = guide.slice(guide.indexOf("\nCommands "));
  for (const { first } of Object.values(groups))
    assert.ok(
      new RegExp(`(^|[ (·:])${first[0]}( |\\(|$)`, "m").test(listed),
      first[0],
    );
  for (const [, words] of listed.matchAll(/(?:jipsa |· )([a-z]+(?: [a-z]+)?)/g))
    assert.ok(
      Object.values(commands).some(
        (command) =>
          words.startsWith(command.words.join(" ")) ||
          command.words.join(" ").startsWith(words),
      ),
      words,
    );
});

test("the guide's rule on what needs a person's answer names every command that takes --confirmed", () => {
  const rule = workGuide()
    .split("\n")
    .find((line) => line.includes("--confirmed"))!;
  const confirmed = Object.values(commands).filter(
    (command) => "--confirmed" in command.options,
  );
  assert.equal(confirmed.length, 7);
  for (const command of confirmed)
    assert.ok(rule.includes(command.words.join(" ")), command.words.join(" "));
});

test("the guide group's help names exactly the conversation events after which Claude gets the guide again", () => {
  for (const [source, when] of Object.entries(guideDelivery)) {
    const delivered = guideDue(source, true, "first message");
    assert.equal(delivered, when === "again", source);
    assert.equal(groups.guide.intro.includes(source), delivered, source);
    assert.equal(guideDue(source, false, null), when !== "skip", source);
  }
  assert.equal(guideDue("unknown", true, null), false);
});

test("the first question survives changes to the opening sentence of the attached guide", () => {
  const prompt = "본문\n\n두 번째 문단";
  const { initial_prompt } = withFirstGuide(
    { work_id: "w", agent: "claude", initial_prompt: prompt },
    false,
  );
  assert.ok(initial_prompt.endsWith(workGuide()));
  assert.equal(
    withoutGuide(initial_prompt.replace(/\n1\. .+/, "\n1. Edited opening")),
    prompt,
  );
  assert.equal(withoutGuide(prompt), prompt);
});

test("the guide's rule and the --confirmed help name exactly the card types and document states that need a person's answer", () => {
  const rule = workGuide()
    .split("\n")
    .find((line) => line.includes("--confirmed"))!;
  const kinds = commands.taskAdd.options["--type"].help.split(/, (?=\w+=)/);
  for (const type of taskTypes) {
    assert.equal(
      rule.includes(`--type ${type}`),
      taskClosesOnPersonWord({ type }),
      type,
    );
    assert.equal(
      kinds
        .find((kind) => kind.includes(`${type}=`))!
        .includes("close the card only when the person tells you to"),
      taskClosesOnPersonWord({ type }),
      `--type help for ${type}`,
    );
  }
  const asked = Object.entries(documentStateRules)
    .filter(([, rules]) => rules.needsPerson)
    .map(([state]) => state.replace(/ed$/, ""));
  assert.ok(asked.length);
  for (const stem of asked)
    for (const text of [rule, commands.record.options["--confirmed"].help])
      assert.ok(text.includes(stem), `${stem} is missing from: ${text}`);
});

test("jipsa deploy --help prints the deploy group's rules and every deploy command's help, not the whole command list", () => {
  const help = execFileSync(
    process.execPath,
    [
      resolve("dist/apps/cli/index.js"),
      "/nonexistent.db",
      "x",
      "deploy",
      "--help",
    ],
    { encoding: "utf8" },
  );
  assert.ok(help.startsWith(groups.deploy.intro + "\n\n"));
  const deploys = Object.values(commands).filter(
    (command) => command.words[0] === "deploy",
  );
  assert.equal(
    help.split("\n").filter((line) => line.startsWith("Usage: ")).length,
    deploys.length,
  );
  for (const command of deploys)
    assert.ok(help.includes(command.about), command.words.join(" "));
  assert.ok(!help.includes("task note"));
});

test("jipsa agent list shows the subagents the app shows as running in this conversation, agent done ends them in the app by id or name, and a subagent that hands back its result counts as done", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-agents-"));
  const database = join(dir, "work.db"),
    repo = new SqliteRepository(database),
    provider = "6f1c2a9e-0d4b-4c41-9a51-3f5a7d2b8c10";
  try {
    const { session } = await new Workspace(repo).dispatch("session", {
      agent: "claude",
      cwd: dir,
    });
    repo.update(
      "sessions",
      { id: session.id },
      { provider_session_id: provider },
    );
    const records = new ActivityRecords(
        join(dir, "activity"),
        join(dir, "activity-settings.json"),
      ),
      hook = (event: object) =>
        records.claude({ session_id: provider, ...event });
    hook({ hook_event_name: "UserPromptSubmit", prompt: "나눠서 해 주세요" });
    for (const [use, agent, text] of [
      ["t1", "a1", "조사"],
      ["t2", "a2", "확인"],
    ]) {
      hook({
        hook_event_name: "PreToolUse",
        tool_use_id: use,
        tool_name: "Agent",
        tool_input: { description: text },
      });
      hook({ hook_event_name: "SubagentStart", agent_id: agent });
      hook({
        hook_event_name: "PreToolUse",
        agent_id: agent,
        tool_use_id: use + "r",
        tool_name: "Read",
        tool_input: { file_path: "/a.ts" },
      });
    }
    hook({
      hook_event_name: "PreToolUse",
      tool_use_id: "t3",
      tool_name: "Agent",
      tool_input: { description: "넘김" },
    });
    hook({ hook_event_name: "SubagentStart", agent_id: "a3" });
    hook({
      hook_event_name: "PreToolUse",
      agent_id: "a3",
      tool_use_id: "t3r",
      tool_name: "SubagentHandback",
      tool_input: { message: "다 했습니다" },
    });
    hook({
      hook_event_name: "PreToolUse",
      tool_use_id: "t4",
      tool_name: "Agent",
      tool_input: { description: "바로 받음" },
    });
    hook({ hook_event_name: "SubagentStart", agent_id: "a4" });
    hook({
      hook_event_name: "PostToolUse",
      tool_use_id: "t4",
      tool_name: "Agent",
      tool_response: { agentId: "a4", status: "completed" },
    });
    hook({
      hook_event_name: "PostToolUse",
      tool_use_id: "t2",
      tool_name: "Agent",
      tool_response: { agentId: "a2", status: "async_launched" },
    });
    records.flush();
    const started = Date.now() / 1000 - 60,
      app: Workspace = new Workspace(
        repo,
        { status: () => "running", startedAt: () => started } as any,
        new TranscriptActivity(
          { claude: join(dir, "projects"), codex: join(dir, "none") },
          records,
          null,
          (s) => app.agentEnds(s.id),
        ),
      ),
      shown = async () =>
        (await app.dispatch("list", {})).sessions[0].activity.agents.map(
          (a: { id: string; state: string }) => [a.id, a.state],
        ),
      path = workCommandDirectory(
        "agents",
        null,
        database,
        resolve("dist/apps/cli/index.js"),
        process.execPath,
        false,
        session.id,
      ),
      run = (command: string) =>
        spawnSync(shell, ["-c", "jipsa " + command], {
          encoding: "utf8",
          env: { ...process.env, PATH: path + delimiter + process.env.PATH },
        }),
      listed = () =>
        JSON.parse(run("agent list").stdout).agents.map(
          (a: { id: string; name: string; last: number }) => [
            a.id,
            a.name,
            a.last >= started,
          ],
        );
    assert.deepEqual(listed(), []);
    assert.deepEqual(
      await shown(),
      [
        ["a1", "working"],
        ["a2", "working"],
        ["a3", "done"],
        ["a4", "done"],
      ],
      "a subagent whose report came straight back as the tool's result is done; one launched in the background is still working",
    );
    assert.deepEqual(listed(), [
      ["a1", "조사", true],
      ["a2", "확인", true],
    ]);
    assert.equal(JSON.parse(run("agent done 조사").stdout).ended, "a1");
    assert.deepEqual(listed(), [["a2", "확인", true]]);
    assert.deepEqual(await shown(), [
      ["a1", "stopped"],
      ["a2", "working"],
      ["a3", "done"],
      ["a4", "done"],
    ]);
    assert.equal(run("agent done a1").status, 2);
    assert.equal(JSON.parse(run("agent done a2").stdout).ended, "a2");
    assert.deepEqual(listed(), []);
    assert.deepEqual(await shown(), [
      ["a1", "stopped"],
      ["a2", "stopped"],
      ["a3", "done"],
      ["a4", "done"],
    ]);
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("jipsa continue opens a conversation in another Work with the summary and links, copies the documents, sends the Tasks and leaves a record", async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "jipsa-continue-")));
  const database = join(dir, "work.db"),
    repo = new SqliteRepository(database);
  try {
    const space = new Workspace(repo),
      { work: from } = await space.dispatch("create_work", {
        title: "리서치",
        brief: "b",
        references: [],
      }),
      { work: to } = await space.dispatch("create_work", {
        title: "받을 업무",
        brief: "b",
        references: [],
      }),
      { session } = await space.dispatch("session", {
        agent: "claude",
        cwd: dir,
        work_id: from.id,
      }),
      path = workCommandDirectory(
        "continue",
        from.id,
        database,
        resolve("dist/apps/cli/index.js"),
        process.execPath,
        false,
        session.id,
      ),
      run = (command: string) =>
        spawnSync(shell, ["-c", "jipsa " + command], {
          cwd: dir,
          encoding: "utf8",
          env: { ...process.env, PATH: path + delimiter + process.env.PATH },
        });
    writeFileSync(join(dir, "report.md"), "# 리서치");
    writeFileSync(join(dir, "summary.md"), "정한 것: 가입은 SMS 코드로");
    run('save report report.md --purpose "가입 방식 조사"');
    run('task add "가입 흐름 만들기"');
    const doc = JSON.parse(run("list").stdout)[0].document_id,
      task = JSON.parse(run("board").stdout).tasks[0].number,
      done = run(
        `continue "받을 업무" --summary summary.md --doc ${doc} --task ${task}`,
      );
    assert.equal(done.status, 0, done.stderr);
    const [started] = repo.rows("sessions", { work_id: to.id }),
      [received] = repo.rows("work_tasks", { work_id: to.id }),
      copy = /jipsa:\/\/doc\/(\S+)/.exec(started.initial_prompt)![1];
    assert.equal(JSON.parse(done.stdout).session, started.id);
    assert.deepEqual(
      [started.agent, started.cwd, started.launched_at],
      ["claude", dir, null],
    );
    assert.equal(
      [
        repo.readDocument(to.id, copy)?.content,
        repo.readDocument(from.id, doc)?.content,
      ].join(),
      "# 리서치,# 리서치",
    );
    assert.equal(
      started.initial_prompt,
      `정한 것: 가입은 SMS 코드로\n\njipsa://doc/${copy}\njipsa://task/${received.number}`,
    );
    assert.equal(received.title, "가입 흐름 만들기");
    assert.equal(
      repo.rows("work_tasks", { work_id: from.id, number: task })[0].status,
      "cancelled",
    );
    assert.deepEqual(
      repo
        .rows("session_moves")
        .map((m) => [
          m.session_id,
          m.from_work_id,
          m.to_work_id,
          m.continued_as,
        ]),
      [[session.id, from.id, to.id, started.id]],
    );
    assert.equal(space.session(session.id).work_id, from.id);
    assert.equal(run('continue "리서치" --summary summary.md').status, 2);
    for (const bad of ["정한 것\x1b[2J", "x".repeat(16001), " "]) {
      writeFileSync(join(dir, "bad.md"), bad);
      assert.match(
        JSON.parse(run('continue "받을 업무" --summary bad.md').stdout).error
          .message,
        /1 to 16,000 characters/,
      );
    }
    assert.equal(
      JSON.parse(run('continue "받을 업무" --summary none.md').stdout).error
        .code,
      "FILE_NOT_FOUND",
    );
    assert.equal(repo.rows("sessions", { work_id: to.id }).length, 1);
    for (const childFirst of [false, true]) {
      const add = (flags: string) =>
          JSON.parse(run("task add card " + flags).stdout).number,
        parent = add(""),
        child = add("--parent " + parent + " --important yes"),
        numbers = childFirst ? [child, parent] : [parent, child],
        command =
          'continue "받을 업무" --summary summary.md --task ' +
          numbers.join(" --task ");
      const before = [
        repo.listDocuments(to.id).length,
        repo.rows("sessions", { work_id: to.id }).length,
      ];
      for (const attempt of [command, command + " --doc " + doc])
        assert.equal(
          JSON.parse(run(attempt).stdout).error.code,
          "IMPORTANT_TASK",
        );
      assert.deepEqual(
        [
          repo.listDocuments(to.id).length,
          repo.rows("sessions", { work_id: to.id }).length,
        ],
        before,
        "a rejected handover creates neither a copy nor a conversation",
      );
      const sent = run(command + " --confirmed yes");
      assert.equal(sent.status, 0, sent.stdout);
      const moved = repo
        .rows("work_tasks", { work_id: to.id })
        .sort((a, b) => a.number - b.number)
        .slice(-2);
      assert.equal(moved[1].parent, moved[0].number);
      assert.deepEqual(
        JSON.parse(sent.stdout).links,
        (childFirst ? moved.reverse() : moved).map(
          (row) => "jipsa://task/" + row.number,
        ),
      );
    }
    const docsOnly = run(
      'continue "받을 업무" --summary summary.md --doc ' + doc,
    );
    assert.equal(docsOnly.status, 0, docsOnly.stdout);
    const { session: continued, links } = JSON.parse(docsOnly.stdout);
    assert.equal(links.length, 1);
    assert.ok(space.session(continued).initial_prompt.endsWith(links[0]));
    assert.equal(
      repo.readDocument(to.id, links[0].slice("jipsa://doc/".length))?.content,
      "# 리서치",
    );
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("a continued conversation that fails to start is tried once and its error shown once, also after the app restarts", async () => {
  const store = new Map<string, string>(),
    launches: string[] = [],
    errors: unknown[] = [];
  const start = () =>
    loadRendererModule(
      "workspace.js",
      {
        "./common.js": {
          $: () => new Proxy({}, { get: () => () => {} }),
          exposeToScripts: () => {},
          error: (e: unknown) => errors.push(e),
          rpc: async (action: string, data: { session: string }) => {
            if (action === "list")
              return {
                moves: [{ continued_as: "s1" }],
                sessions: [{ id: "s1", work_id: "w" }],
                works: [{ id: "w", title: "받을 업무" }],
              };
            launches.push(data.session);
            throw Error("launch failed");
          },
          setListing: () => {},
          setSelected: () => {},
          listing: { sessions: [], works: [] },
        },
        "./dock.js": {},
        "./documents/index.js": {},
        "./glance.js": {},
        "./handoff.js": {},
        "./i18n.js": { t: (s: string) => s, uiLanguage: "ko" },
        "./macros/index.js": {},
        "./step-board/model.js": {},
        "./navigation.js": { navigationBusy: () => true },
        "./packages/agents/shared.js": {},
        "./packages/contracts/shared.js": {},
        "./packages/conversations/shared.js": {},
        "./packages/terminal/shared.js": { defaultTerminalSize },
        "./time.js": {},
        "./step-board/index.js": {},
        "./step-board/pane.js": {},
        "./terminal/teammates.js": { openTeammate: async () => false },
        "./terminal/index.js": {
          reconcileTerminals: () => {},
          terminalSessions: new Map(),
        },
        "./terminal/appearance.js": { terminalColors: () => ({}) },
        "./terminal/permission.js": {
          fillPermissions: () => {},
          permissionDefault: () => "",
          permissionKept: () => "",
        },
        "./works/index.js": {},
        "./conversations/first-message.js": {},
        "./conversations/names.js": { agentOptions: () => [] },
        "./conversations/stop/index.mjs": require(
          join(
            __dirname,
            "../../apps/desktop/renderer/conversations/stop/index.mjs",
          ),
        ),
      },
      {
        setInterval: () => 0,
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => store.set(k, v),
          removeItem: (k: string) => store.delete(k),
        },
      },
    );
  for (let run = 0; run < 2; run++) {
    const workspace = start();
    await workspace.refreshNow();
    await workspace.refreshNow();
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.deepEqual(launches, ["s1"]);
  assert.equal(errors.length, 1);
});
