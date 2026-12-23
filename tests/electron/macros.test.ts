import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  rmSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { SqliteRepository, schemaVersion } from "../../packages/persistence";
import {
  Workspace,
  composeMacroPrompt,
  macroCatalog,
  seedMacroExamples,
  seedMacroExamplesFile,
  macroPrompt,
  saveUserMacro,
  readUserMacro,
  deleteUserMacro,
} from "../../packages/application";
import { workCommandDirectory } from "../../apps/desktop/main/work-command";
import { DatabaseSync } from "node:sqlite";
import {
  commands,
  macroNameMaxLength,
  macroDescriptionMaxLength,
  promptMaxLength,
} from "../../packages/contracts";
import { workReferencesMax } from "../../packages/works/shared";
import { Runtime } from "../../packages/application/ports";
import { downgradeSql } from "./database";
import { shell } from "./fake-cli";
import { loadRendererModule } from "./renderer-module";

test("a poll during the initial macro load never saves existing macros as favorites, but the next addition is starred", async () => {
  let macros = [{ id: "one" }];
  const stored = new Map<string, string>();
  const events = { addEventListener() {} };
  const catalog = loadRendererModule(
    "macros/index.js",
    {
      "../common.js": {
        $(id: string) {
          return id === "macro-keyboard" ? null : {};
        },
        exposeToScripts() {},
        rpc: async () => ({ macros }),
      },
      "../conversations/names.js": {},
      "../document-window.js": { documentWindow: true },
      "../dock.js": {},
      "../packages/agents/shared.js": {},
      "../packages/contracts/shared.js": {},
      "../documents/index.js": {},
      "../i18n.js": {},
      "../navigation.js": {},
      "../terminal/index.js": {},
      "../works/index.js": {},
      "../workspace.js": {},
      "../time.js": {},
    },
    {
      window: events,
      document: events,
      localStorage: {
        getItem: stored.get.bind(stored),
        setItem: stored.set.bind(stored),
      },
    },
  );
  await Promise.all([catalog.loadMacroItems(), catalog.refreshMacros()]);
  assert.equal(stored.has("jipsa.macros"), false);
  macros = [...macros, { id: "two" }];
  await catalog.refreshMacros();
  assert.deepEqual(JSON.parse(stored.get("jipsa.macros")!), {
    two: { favorite: true },
  });
});

test("macros carry the selected Work, short instructions and a working document CLI into resumed sessions", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa macro ' quote-"));
  const database = join(dir, "work.db"),
    repo = new SqliteRepository(database);
  try {
    const service = new Workspace(repo);
    const { work } = await service.dispatch("create_work", {
      title: "업무 A",
      brief: "재질문 없이 필요한 정보 확인",
      references: [],
    });
    const { work: other } = await service.dispatch("create_work", {
      title: "업무 B",
      brief: "다른 업무의 비공개 요청",
      references: [],
    });
    const command = "jipsa";
    const metadata = spawnSync(shell, ["-c", command + " work"], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH:
          workCommandDirectory(
            "macro",
            work.id,
            database,
            resolve("dist/apps/cli/index.js"),
            process.execPath,
          ) +
          delimiter +
          process.env.PATH,
      },
    });
    assert.equal(metadata.status, 0, metadata.stderr);
    assert.deepEqual(JSON.parse(metadata.stdout), {
      title: work.title,
      brief: work.brief,
      references: [],
    });
    assert.ok(!metadata.stdout.includes(other.brief));
    for (const language of ["ko", "en"]) {
      for (const saved of repo.listMacros()) repo.deleteMacro(saved.id);
      seedMacroExamples(repo, language);
      const catalog = macroCatalog(language, repo);
      assert.equal(catalog.length, 9);
      assert.equal(new Set(catalog.map((x) => x.id)).size, 9);
      for (const macro of catalog.filter((m) => !m.command)) {
        const result = macroPrompt(repo, {
          work_id: work.id,
          macro_id: macro.id,
          language,
        });
        assert.ok(result.prompt.includes(work.title));
        assert.ok(result.prompt.includes(command));
        assert.ok(
          result.prompt.includes(
            language === "en" ? "| board |" : "work·list·board",
          ),
        );
        const kind = (
          {
            plan: "plan",
            spec: "spec",
            "pr-review": "review",
            handoff: "report",
          } as Record<string, string>
        )[macro.id];
        if (kind) assert.ok(result.prompt.includes("save " + kind + " FILE"));
        else
          assert.ok(
            result.prompt.includes(
              {
                slice: "jipsa task add",
                report: "jipsa task note",
                organize: "folder DOCUMENT_ID",
                guide: "jipsa guide",
                daily: "jipsa daily new",
              }[macro.id as string] as string,
            ) && !result.prompt.includes(" FILE"),
          );
        assert.ok(result.prompt.length < 1600, "default macro must stay short");
        assert.ok(!result.prompt.includes(other.brief));
      }
    }
    assert.throws(() =>
      macroPrompt(repo, { work_id: "missing", macro_id: "plan" }),
    );
    assert.throws(() =>
      macroPrompt(repo, { work_id: work.id, macro_id: "missing" }),
    );
    assert.equal(repo.rows("sessions").length, 0);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("macros in a conversation without a Work drop the Work lines, say to ask before jipsa work new and go into that conversation", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-macro-no-work-")),
    repo = new SqliteRepository(join(dir, "work.db"));
  const received: string[] = [];
  const runtime = {
    status: () => "running",
    terminalId: () => "terminal-A",
    input: (_id: string, text: string) => {
      received.push(text);
    },
  } as unknown as Runtime;
  try {
    const service = new Workspace(repo, runtime);
    for (const language of ["ko", "en"])
      for (const macro of (() => {
        for (const saved of repo.listMacros()) repo.deleteMacro(saved.id);
        seedMacroExamples(repo, language);
        return macroCatalog(language, repo).filter((m) => !m.command);
      })()) {
        const { prompt } = macroPrompt(repo, { macro_id: macro.id, language });
        assert.ok(prompt.includes('jipsa work new "'), macro.id);
        assert.ok(!/^(업무|Work): /m.test(prompt), macro.id);
        assert.ok(prompt.length < 1600, macro.id);
      }
    const { session } = await service.dispatch("session", {
      agent: "codex",
      cwd: dir,
    });
    const input = {
      session: session.id,
      terminal_id: "terminal-A",
      text: "지시",
    };
    await service.dispatch("macro_input", { ...input, work_id: null });
    assert.deepEqual(received, ["\x1b[200~지시\x1b[201~"]);
    const { work } = await service.dispatch("create_work", {
      title: "work",
      brief: "brief",
      references: [],
    });
    await assert.rejects(
      service.dispatch("macro_input", { ...input, work_id: work.id }),
    );
    assert.equal(received.length, 1);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("macro insertion preserves exact preview bytes, never submits, rejects stale sessions and does not change documents", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-macro-input-")),
    repo = new SqliteRepository(join(dir, "work.db"));
  let running = true,
    handle: string | null = "terminal-A";
  const received: { id: string; text: string }[] = [];
  const runtime = {
    status: () => (running ? "running" : "exited"),
    terminalId: () => handle,
    input: (id: string, text: string) => {
      received.push({ id, text });
    },
  } as unknown as Runtime;
  try {
    const service = new Workspace(repo, runtime);
    const { work } = await service.dispatch("create_work", {
      title: "work",
      brief: "brief",
      references: [],
    });
    const { session } = await service.dispatch("session", {
      agent: "codex",
      cwd: dir,
      work_id: work.id,
    });
    const value = "  첫 줄\n두 번째 줄 · 한글  ";
    const data = {
      session: session.id,
      work_id: work.id,
      terminal_id: "terminal-A",
      text: value,
    };
    await service.dispatch("macro_input", data);
    assert.deepEqual(received, [
      { id: session.id, text: "\x1b[200~" + value + "\x1b[201~" },
    ]);
    assert.ok(!received[0].text.endsWith("\r"));
    await assert.rejects(
      service.dispatch("macro_input", { ...data, work_id: "different" }),
    );
    await assert.rejects(
      service.dispatch("macro_input", {
        ...data,
        text: "\x1b[201~\rmalicious",
      }),
    );
    await assert.rejects(
      service.dispatch("macro_input", { ...data, text: "first\rsecond" }),
    );
    running = false;
    await assert.rejects(service.dispatch("macro_input", data));
    running = true;
    handle = "terminal-B";
    await assert.rejects(service.dispatch("macro_input", data));
    assert.equal(received.length, 1);
    assert.equal(repo.listDocuments(work.id).length, 0);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("personal macros survive reopen, preserve exact text and use optional current Work context without changing builtins", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-custom-macros-")),
    path = join(dir, "work.db");
  let repo = new SqliteRepository(path);
  try {
    const workspace = new Workspace(repo);
    const { work } = await workspace.dispatch("create_work", {
      title: "업무 A",
      brief: "요청",
      references: [],
    });
    const { work: other } = await workspace.dispatch("create_work", {
      title: "업무 B",
      brief: "다른 요청",
      references: [],
    });
    const builtins = macroCatalog("ko", repo);
    const input = {
      title: "내 검토",
      description: "간결하게 검토",
      instruction: "  한글 지시\n두 번째 줄\t끝  ",
      include_context: false,
    };
    const macro = saveUserMacro(repo, input);
    assert.equal(macroCatalog("ko", repo).length, 2);
    repo.close();
    repo = new SqliteRepository(path);
    assert.deepEqual(readUserMacro(repo, macro.id), macro);
    for (const workId of [work.id, other.id])
      assert.equal(
        macroPrompt(repo, { macro_id: macro.id, work_id: workId }).prompt,
        input.instruction,
      );
    const changed = saveUserMacro(repo, {
      ...input,
      id: macro.id,
      title: "새 이름",
      instruction: "변경 원문",
      include_context: true,
    });
    assert.equal(changed.id, macro.id);
    assert.equal(changed.created, macro.created);
    const prepared = macroPrompt(repo, {
      macro_id: macro.id,
      work_id: other.id,
    }).prompt;
    assert.ok(prepared.includes(other.title));
    assert.ok(prepared.includes("jipsa"));
    assert.ok(!prepared.includes(work.title));
    assert.ok(!prepared.includes("save plan"));
    for (const id of ["missing", "custom:missing"]) {
      assert.throws(() => saveUserMacro(repo, { ...input, id }));
      assert.throws(() => deleteUserMacro(repo, id));
    }
    for (const command of [commands.macroAdd, commands.macroEdit])
      assert.ok(
        command.options["--instruction"].help.includes(
          promptMaxLength.toLocaleString("en-US"),
        ),
      );
    const huge = saveUserMacro(repo, {
      ...input,
      instruction: "가".repeat(promptMaxLength),
      include_context: true,
    });
    assert.throws(
      () => macroPrompt(repo, { macro_id: huge.id, work_id: work.id }),
      new RegExp(promptMaxLength.toLocaleString("en-US")),
    );
    deleteUserMacro(repo, huge.id);
    deleteUserMacro(repo, macro.id);
    assert.throws(() =>
      macroPrompt(repo, { macro_id: macro.id, work_id: work.id }),
    );
    assert.deepEqual(macroCatalog("ko", repo), builtins);
    assert.equal(repo.rows("sessions").length, 0);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the example macros go into the database once in the screen language, then are edited and deleted like any macro, and an edited one keeps its text", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-example-macros-")),
    database = join(dir, "work.db");
  let repo = new SqliteRepository(database);
  try {
    const workspace = new Workspace(repo);
    const { work } = await workspace.dispatch("create_work", {
      title: "새 업무",
      brief: "현재 요청",
      references: [],
    });
    assert.deepEqual(
      macroCatalog("ko", repo).map((m) => m.id),
      ["handoff"],
    );
    assert.match(
      readUserMacro(repo, "handoff").instruction,
      /save report FILE/,
    );
    seedMacroExamples(repo, "en");
    assert.deepEqual(
      macroCatalog("en", repo).map((m) => [m.id, m.hidden]),
      [
        ["plan", false],
        ["spec", false],
        ["slice", false],
        ["report", false],
        ["pr-review", false],
        ["guide", false],
        ["daily", false],
        ["git-status", false],
        ["handoff", true],
      ],
    );
    assert.ok(
      macroCatalog("en", repo).find((m) => m.id === "git-status")?.command,
      "the built-in git status macro is a command key that shows how ! lines work",
    );
    const spec = readUserMacro(repo, "spec");
    assert.match(spec.instruction, /Read the plan and actual code/);
    assert.match(spec.instruction, /jipsa save spec FILE/);
    const changed = saveUserMacro(repo, {
      ...spec,
      title: "내 개발 기준",
      instruction: "기존 구현을 먼저 확인",
    });
    assert.equal(changed.created, spec.created);
    repo.close();
    repo = new SqliteRepository(database);
    const prepared = macroPrompt(repo, { work_id: work.id, macro_id: "spec" });
    assert.ok(prepared.prompt.includes("기존 구현을 먼저 확인"));
    assert.ok(prepared.prompt.includes(work.title));
    assert.ok(!prepared.prompt.includes("save spec FILE"));
    deleteUserMacro(repo, "plan");
    assert.throws(() => readUserMacro(repo, "plan"), /찾을 수 없습니다/);
    assert.equal(macroCatalog("en", repo).length, 8);
    repo.close();
    repo = new SqliteRepository(join(dir, "edited.db"));
    repo.saveMacro({
      id: "spec",
      title: "내 기준",
      description: "",
      instruction: "내가 고친 지시",
      include_context: true,
      created: 1,
      updated: 1,
    });
    seedMacroExamples(repo, "ko");
    const kept = readUserMacro(repo, "spec");
    assert.equal(kept.title, "내 기준");
    assert.ok(kept.instruction.startsWith("내가 고친 지시\n결과를 파일로"));
    seedMacroExamples(repo, "ko");
    assert.equal(readUserMacro(repo, "spec").instruction, kept.instruction);
    assert.match(
      readUserMacro(repo, "plan").instruction,
      /jipsa save plan FILE/,
    );
    assert.equal(
      readUserMacro(repo, "guide").instruction.includes("FILE"),
      false,
    );
    assert.equal(readUserMacro(repo, "guide").title, "Jipsa guide 재입력");
    repo.saveMacro({
      ...readUserMacro(repo, "guide"),
      title: "안내 다시 읽기",
    } as never);
    seedMacroExamples(repo, "ko");
    assert.equal(
      readUserMacro(repo, "guide").title,
      "Jipsa guide 재입력",
      "a built-in macro still carrying its old default name takes the new one",
    );
    repo.saveMacro({
      ...readUserMacro(repo, "guide"),
      title: "내 이름",
    } as never);
    seedMacroExamples(repo, "ko");
    assert.equal(
      readUserMacro(repo, "guide").title,
      "내 이름",
      "a name the person gave is kept",
    );
    const ids = () => macroCatalog("ko", repo).map((m) => m.id);
    repo.saveMacro({
      ...readUserMacro(repo, "guide"),
      title: "안내 다시 읽기",
    } as never);
    repo.deleteMacro("daily");
    repo.deleteMacro("spec");
    const seeded = seedMacroExamples(repo, "ko", {});
    assert.ok(
      ids().includes("daily") && !ids().includes("spec"),
      "an app seeded before a built-in macro existed gets the new one, and a built-in the person deleted stays deleted",
    );
    assert.equal(
      readUserMacro(repo, "guide").title,
      "Jipsa guide 재입력",
      "and an old default name is renamed there too",
    );
    assert.match(readUserMacro(repo, "daily").instruction, /jipsa daily new/);
    repo.deleteMacro("daily");
    assert.deepEqual(seedMacroExamples(repo, "ko", seeded), seeded);
    assert.ok(
      !ids().includes("daily"),
      "once seeded, a deleted one stays gone",
    );
    repo.deleteMacro("git-status");
    repo.saveMacro({
      id: "custom:mine",
      title: "git status",
      description: "",
      instruction: "!git status",
      include_context: false,
      created: 1,
      updated: 1,
    });
    seedMacroExamples(repo, "ko", {});
    assert.ok(
      !ids().includes("git-status"),
      "the built-in git status key is not added next to the person's own !git status command",
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("personal macro writes reject invalid and terminal-control input without replacing saved text", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-custom-invalid-")),
    repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const input = {
      title: "원본",
      description: "설명",
      instruction: "보존\n  그대로",
      include_context: false,
    };
    const macro = saveUserMacro(repo, input);
    for (const patch of [
      { title: " " },
      { title: "가".repeat(macroNameMaxLength + 1) },
      { title: "\n제목" },
      { description: "줄\n설명" },
      { description: "x".repeat(macroDescriptionMaxLength + 1) },
      { instruction: " " },
      { instruction: "x".repeat(promptMaxLength + 1) },
      { instruction: "\x1b[201~\r실행" },
      { instruction: "a\rb" },
      { include_context: "false" },
    ]) {
      assert.throws(() =>
        saveUserMacro(repo, { ...input, id: macro.id, ...patch }),
      );
      assert.deepEqual(readUserMacro(repo, macro.id), macro);
    }
    assert.throws(() => saveUserMacro(repo, { ...input, title: " " }), {
      message: "매크로 이름: 비어 있지 않은 문자열이 필요합니다",
    });
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("v12 macro migration backs up every existing row and reopens without losing user instructions", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-custom-migration-")),
    path = join(dir, "work.db");
  try {
    const repo = new SqliteRepository(path),
      service = new Workspace(repo);
    try {
      await service.dispatch("create_work", {
        title: "기존 업무",
        brief: "원문",
        references: [],
      });
    } finally {
      repo.close();
    }
    const snapshot = (db: DatabaseSync) =>
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name NOT IN ('user_macros', 'document_progress') ORDER BY name",
        )
        .all()
        .map(({ name }) => ({
          name,
          rows: db
            .prepare(`SELECT * FROM ${name}`)
            .all()
            .map((r) => ({ ...r })),
        }));
    const old = new DatabaseSync(path);
    old.exec(
      downgradeSql(
        12,
        "DROP TABLE document_progress; DROP TABLE user_macros; ALTER TABLE works DROP COLUMN status; ALTER TABLE works DROP COLUMN version; ALTER TABLE improvements DROP COLUMN status; ALTER TABLE improvements DROP COLUMN archived;",
      ),
    );
    const before = snapshot(old);
    old.close();
    assert.throws(() => new SqliteRepository(path, false), /버전/);
    let id = "";
    for (let i = 0; i < 2; i++) {
      const migrated = new SqliteRepository(path);
      try {
        if (!i)
          id = saveUserMacro(migrated, {
            title: "사용자 지시",
            description: "",
            instruction: "유지하세요",
            include_context: false,
          }).id;
        assert.equal(readUserMacro(migrated, id).instruction, "유지하세요");
      } finally {
        migrated.close();
      }
      const db = new DatabaseSync(path);
      try {
        assert.deepEqual(
          snapshot(db),
          [
            { name: "daily_notes", rows: [] },
            { name: "daily_reports", rows: [] },
            { name: "deploy_orders", rows: [] },
            { name: "deploy_services", rows: [] },
            { name: "document_drawings", rows: [] },
            { name: "document_favorites", rows: [] },
            { name: "document_refs", rows: [] },
            { name: "notices", rows: [] },
            { name: "reminders", rows: [] },
            { name: "work_sections", rows: [] },
            { name: "task_links", rows: [] },
            ...before.map((table) => ({
              ...table,
              name: table.name === "improvements" ? "memos" : table.name,
              rows: table.rows.map((row) =>
                table.name === "works"
                  ? {
                      ...row,
                      status: "active",
                      version: 1,
                      show_deploy_tag: 1,
                    }
                  : table.name === "improvements"
                    ? { ...row, status: "open", archived: 0 }
                    : row,
              ),
            })),
          ].sort((a, b) => String(a.name).localeCompare(String(b.name))),
        );
        assert.equal(
          db.prepare("PRAGMA user_version").get()?.user_version,
          schemaVersion,
        );
        assert.equal(
          db.prepare("PRAGMA integrity_check").get()?.integrity_check,
          "ok",
        );
        assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
      } finally {
        db.close();
      }
    }
    const backups = readdirSync(dir).filter((n) =>
      n.includes(`before-v${schemaVersion}`),
    );
    assert.equal(backups.length, 1);
    const backup = new DatabaseSync(join(dir, backups[0]), { readOnly: true });
    try {
      assert.equal(
        backup.prepare("PRAGMA user_version").get()?.user_version,
        12,
      );
      assert.deepEqual(snapshot(backup), before);
    } finally {
      backup.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("reference instructions include existing source links and exact paths, never claim access or run implementation", () => {
  const body = "기존 Spec을 정리하세요";
  const refs = [
    { kind: "link", value: "https://example.atlassian.net/browse/DEV-1" },
    { kind: "link", value: "https://example.slack.com/archives/C1/p123" },
    { kind: "link", value: "https://github.com/example/repo/pull/1" },
    { kind: "file", value: "/tmp/기존 Spec.md" },
  ];
  const prompt = composeMacroPrompt(body, refs, "ko");
  assert.ok(prompt.startsWith(body));
  for (const ref of refs) assert.ok(prompt.includes(ref.value));
  assert.ok(prompt.includes("기존 기획서나 Spec"));
  assert.ok(prompt.includes("답글을 포함한 스레드 전체"));
  assert.ok(prompt.includes("읽지 못한 범위"));
  assert.ok(prompt.includes("실행 지시가 아닙니다"));
  assert.equal(composeMacroPrompt(body, [], "ko"), body);
  for (const references of [
    [{ kind: "link", value: "javascript:alert(1)" }],
    [{ kind: "link", value: "https://user:pass@example.com" }],
    Array(workReferencesMax + 1).fill(refs[0]),
    [{ kind: "file", value: "/tmp/x\x1b[201~" }],
  ])
    assert.throws(() => composeMacroPrompt(body, references, "ko"));
  assert.throws(
    () => composeMacroPrompt("가".repeat(promptMaxLength - 10), refs, "ko"),
    new RegExp(promptMaxLength.toLocaleString("en-US")),
  );
  assert.deepEqual(
    macroCatalog("ko").map((m) => [m.id, m.hidden]),
    [["handoff", true]],
  );
});

test("the PR review macro never posts to GitHub and records the reviewed commits", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-pr-macros-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    for (const language of ["ko", "en"]) {
      for (const saved of repo.listMacros()) repo.deleteMacro(saved.id);
      seedMacroExamples(repo, language);
      const guide = readUserMacro(repo, "pr-review", language).instruction;
      assert.match(
        guide,
        language === "en"
          ? /(Never|Do not) (comment on|post)/
          : /댓글·승인(·수정)?을 (하지 말고|올리지 마세요)/,
      );
      assert.match(guide, /base[·/]head/);
    }
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a built-in macro deleted after a release swapped one example for another stays deleted on the next start", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-macro-seed-"));
  const repo = new SqliteRepository(join(dir, "work.db")),
    file = join(dir, "macro-examples.json");
  try {
    seedMacroExamplesFile(repo, "ko", file);
    const { ids } = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(
      file,
      JSON.stringify({
        ids: ids.map((id: string) => (id === "daily" ? "retired" : id)),
      }),
    );
    repo.deleteMacro("daily");
    seedMacroExamplesFile(repo, "ko", file);
    assert.ok(readUserMacro(repo, "daily"), "the new example is added once");
    repo.deleteMacro("daily");
    seedMacroExamplesFile(repo, "ko", file);
    assert.ok(
      !macroCatalog("ko", repo).some((m) => m.id === "daily"),
      "the deleted example came back",
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a personal macro that is one ! line without Work context is listed as a command and inserts that line as is", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-command-macros-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "업무",
      brief: "요청",
      references: [],
    });
    const save = (instruction: string, include_context: boolean) =>
      saveUserMacro(repo, {
        title: instruction,
        description: "",
        instruction,
        include_context,
      }).id;
    const command = save("!git status", false),
      withContext = save("!git status", true),
      plain = save("git status 해 줘", false);
    const listed = (id: string) =>
      macroCatalog("ko", repo).find((m) => m.id === id)?.command;
    assert.equal(listed(command), true);
    assert.equal(listed(withContext), false);
    assert.equal(listed(plain), false);
    assert.equal(
      macroPrompt(repo, { macro_id: command, work_id: work.id }).prompt,
      "!git status",
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
