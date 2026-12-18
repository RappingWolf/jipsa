import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import {
  ChildProcess,
  execFileSync,
  spawn,
  spawnSync,
} from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { SqliteRepository } from "../../packages/persistence";
import { Workspace, WorkTasks } from "../../packages/application";
import { launchArguments } from "../../packages/agents";
import { workReferences } from "../../packages/works";
import { removeTemp } from "./temp";
import { within } from "./deadline";

test("a Work with Tasks on its board starts a new conversation on the board, not on setting up the goal", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-work-next-"));
  const repo = new SqliteRepository(join(dir, "db"));
  try {
    const app = new Workspace(repo);
    const { work } = await app.dispatch("create_work", {
      title: "이어서",
      brief: "보드가 있는 업무",
      references: [],
    });
    new WorkTasks(repo).add(work.id, { title: "첫 일", criteria: "c" });
    const { prompt } = await app.dispatch("work_prompt", {
      work_id: work.id,
      language: "en",
    });
    assert.match(prompt, /jipsa board/);
    assert.doesNotMatch(prompt, /jipsa save goal/);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("saved work launches no AI; preview equals immutable prompt for both providers and survives reopening", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-work-"));
  let repo = new SqliteRepository(join(dir, "db"));
  try {
    let launches = 0;
    const app = new Workspace(repo, {
      launch: async () => {
        launches++;
      },
      input() {},
      resize() {},
      stop: async () => {},
      status: () => "not_running",
    });
    const { work } = await app.dispatch("create_work", {
      title: "요청",
      brief: "전체 윤곽부터 논의",
      references: [
        { kind: "link", value: "https://example.slack.com/archives/C/p123" },
      ],
    });
    assert.equal(launches, 0);
    assert.equal(repo.rows("sessions").length, 0);
    const { prompt } = await app.dispatch("work_prompt", {
      work_id: work.id,
      language: "en",
    });
    assert.match(prompt, /entire thread including replies/);
    assert.match(prompt, /Do not start implementation yet/);
    assert.match(prompt, /at most three questions at a time/);
    for (const agent of ["claude", "codex"]) {
      const { session } = await app.dispatch("session", {
        agent,
        cwd: dir,
        work_id: work.id,
        language: "en",
        model: agent === "claude" ? "opus" : "test-model",
        effort: "high",
      });
      assert.equal(session.initial_prompt, prompt);
      assert.equal(session.work_id, work.id);
      assert.equal(session.model, agent === "claude" ? "opus" : "test-model");
      assert.equal(session.effort, "high");
      const known = { ...session, provider_session_id: "test-provider" };
      assert.ok(
        launchArguments(known, false).some((arg) => arg.includes(prompt)),
      );
      assert.ok(
        !launchArguments(known, true).some((arg) => arg.includes(prompt)),
      );
      const args = launchArguments(known, false);
      assert.equal(args[args.indexOf("--model") + 1], session.model);
      assert.ok(
        args.includes(
          agent === "claude" ? "high" : 'model_reasoning_effort="high"',
        ),
      );
      assert.ok(!launchArguments(known, true).includes("--model"));
      assert.ok(!launchArguments(known, true).includes("--effort"));
      assert.ok(!launchArguments(known, true).includes("-c"));
    }
    const before = repo.rows("sessions");
    for (let i = 0; i < 2; i++) {
      repo.close();
      repo = new SqliteRepository(join(dir, "db"));
      assert.deepEqual(repo.rows("sessions"), before);
      assert.deepEqual(repo.rows("works"), [{ ...work, show_deploy_tag: 1 }]);
    }
    await assert.rejects(
      new Workspace(repo).dispatch("session", {
        agent: "codex",
        cwd: dir,
        work_id: "missing",
      }),
    );
    assert.equal(repo.rows("sessions").length, 2);
    await assert.rejects(
      new Workspace(repo).dispatch("create_work", {
        title: "x",
        brief: "y",
        references: [{ kind: "link", value: "javascript:alert(1)" }],
      }),
    );
    assert.equal(repo.rows("works").length, 1);
    const { session: free } = await new Workspace(repo).dispatch("session", {
      agent: "codex",
      cwd: dir,
    });
    assert.equal(free.work_id, null);
    assert.equal(free.initial_prompt, null);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("edited first message is exact, optional and immutable without weakening Work and handoff validation", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-first-message-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const workspace = new Workspace(repo);
    const { work } = await workspace.dispatch("create_work", {
      title: "업무",
      brief: "원래 요청",
      references: [],
    });
    const { session: source } = await workspace.dispatch("session", {
      agent: "codex",
      cwd: dir,
      work_id: work.id,
    });
    const original = repo.rows("sessions", { id: source.id })[0];
    const edited =
      "  내가 고친 첫 메시지\n기본 안내를 제거해도 다시 붙이지 않습니다.\n";
    for (const agent of ["claude", "codex"]) {
      for (const handoff of [
        undefined,
        { source_session_id: source.id, content: "인계 원문" },
      ]) {
        const data = {
          agent,
          cwd: dir,
          work_id: work.id,
          handoff,
          first_message: edited,
        };
        const { session } = await workspace.dispatch("session", data);
        assert.equal(session.initial_prompt, edited);
        assert.equal(
          (await workspace.dispatch("work_prompt", data)).prompt,
          edited,
        );
        assert.ok(
          launchArguments(
            { ...session, provider_session_id: "provider" },
            false,
          ).includes(edited),
        );
        assert.ok(
          !launchArguments(
            { ...session, provider_session_id: "provider" },
            true,
          ).includes(edited),
        );
      }
    }
    const { session: empty } = await workspace.dispatch("session", {
      agent: "codex",
      cwd: dir,
      work_id: work.id,
      first_message: "",
    });
    assert.equal(empty.initial_prompt, null);
    const before = repo.rows("sessions");
    for (const first_message of [
      null,
      42,
      "x".repeat(64001),
      "a\0b",
      "a\x1b[31m",
    ]) {
      await assert.rejects(
        workspace.dispatch("session", {
          agent: "codex",
          cwd: dir,
          work_id: work.id,
          first_message,
        }),
      );
    }
    await assert.rejects(
      workspace.dispatch("session", {
        agent: "codex",
        cwd: dir,
        work_id: "missing",
        first_message: edited,
      }),
    );
    await assert.rejects(
      workspace.dispatch("session", {
        agent: "codex",
        cwd: dir,
        handoff: { source_session_id: source.id, content: "인계" },
        first_message: edited,
      }),
    );
    assert.deepEqual(repo.rows("sessions"), before);
    assert.deepEqual(repo.rows("sessions", { id: source.id })[0], original);
    assert.equal(workspace.work(work.id).brief, "원래 요청");
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a Jira ticket links to its Work once, Jira links show their keys, and other text is rejected", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-work-ticket-"));
  const repo = new SqliteRepository(join(dir, "db"));
  try {
    const app = new Workspace(repo);
    const { work } = await app.dispatch("create_work", {
      title: "가입 흐름",
      brief: "b",
      references: [
        {
          kind: "link",
          value: "https://example.atlassian.net/browse/PROJ-1001",
        },
      ],
    });
    const both = { tickets: ["PROJ-1001", "PROJ-1002"] };
    assert.deepEqual(app.linkTicket(work.id, "PROJ-1002"), both);
    assert.deepEqual(app.linkTicket(work.id, "PROJ-1002"), both);
    assert.equal(app.work(work.id).version, 2);
    assert.throws(() => app.linkTicket(work.id, "proj 1002"), /PROJ-1234/);
    const { works } = await app.dispatch("list", {});
    assert.deepEqual(
      works.find((w: { id: string }) => w.id === work.id).tickets,
      both.tickets,
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a Work's references can be added and removed after it is created, and the AI adds links and files with ref", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-work-references-"));
  const database = join(dir, "work.db");
  const repo = new SqliteRepository(database);
  try {
    const app = new Workspace(repo);
    const { work } = await app.dispatch("create_work", {
      title: "자료",
      brief: "b",
      references: [{ kind: "link", value: "https://example.com/spec" }],
    });
    const ref = (value: string) =>
      JSON.parse(
        execFileSync(
          process.execPath,
          [resolve("dist/apps/cli/index.js"), database, work.id, "ref", value],
          {
            encoding: "utf8",
            env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
          },
        ),
      );
    ref("https://example.com/thread");
    ref("/tmp/design.pdf");
    assert.deepEqual(ref("https://example.com/thread").references, [
      { kind: "link", value: "https://example.com/spec" },
      { kind: "link", value: "https://example.com/thread" },
      { kind: "file", value: "/tmp/design.pdf" },
    ]);
    assert.equal(app.work(work.id).version, 3);
    assert.deepEqual(
      app
        .removeReference(work.id, {
          kind: "link",
          value: "https://example.com/spec",
        })
        .references.map((r) => r.value),
      ["https://example.com/thread", "/tmp/design.pdf"],
    );
    assert.throws(
      () => app.addReference(work.id, { kind: "link", value: "design.pdf" }),
      /링크/,
    );
    assert.equal(app.work(work.id).version, 4);
    const remove = (value: string) =>
      JSON.parse(
        spawnSync(
          process.execPath,
          [
            resolve("dist/apps/cli/index.js"),
            database,
            work.id,
            "ref",
            "remove",
            value,
          ],
          {
            encoding: "utf8",
            env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
          },
        ).stdout,
      );
    assert.deepEqual(
      remove("/tmp/design.pdf").references.map(
        (r: { value: string }) => r.value,
      ),
      ["https://example.com/thread"],
    );
    assert.equal(remove("/tmp/design.pdf").error.code, "NOT_FOUND");
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("a ticket linked while another writer is saving the Work waits for it and keeps both tickets", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-ticket-race-"));
  const database = join(dir, "work.db");
  const repo = new SqliteRepository(database);
  let cli: ChildProcess | undefined;
  try {
    const app = new Workspace(repo);
    const { work } = await app.dispatch("create_work", {
      title: "티켓",
      brief: "b",
      references: [],
    });
    const writer = new DatabaseSync(database);
    writer.exec("BEGIN IMMEDIATE");
    cli = spawn(
      process.execPath,
      [
        resolve("dist/apps/cli/index.js"),
        database,
        work.id,
        "ticket",
        "PROJ-1",
      ],
      { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } },
    );
    const exit = new Promise((done) => cli!.on("exit", done));
    await new Promise((done) => setTimeout(done, 1500));
    writer
      .prepare("UPDATE works SET references_json = ? WHERE id = ?")
      .run(JSON.stringify([{ kind: "ticket", value: "PROJ-2" }]), work.id);
    writer.exec("COMMIT");
    writer.close();
    assert.equal(await within(exit, 30000, "jipsa ticket exit"), 0);
    const { works } = await app.dispatch("list", {});
    assert.deepEqual(
      works.find((w: { id: string }) => w.id === work.id).tickets.sort(),
      ["PROJ-1", "PROJ-2"],
    );
  } finally {
    cli?.kill();
    repo.close();
    removeTemp(dir);
  }
});
test("the AI creates a Work with jipsa new, a conversation without a Work joins it, and the AI sets the Work's status", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-work-new-"));
  const database = join(dir, "work.db");
  const repo = new SqliteRepository(database);
  try {
    const app = new Workspace(repo);
    const { session: loose } = await app.dispatch("session", {
      agent: "claude",
      cwd: dir,
    });
    const { work: other } = await app.dispatch("create_work", {
      title: "기존 업무",
      brief: "b",
      references: [],
    });
    const { session: bound } = await app.dispatch("session", {
      agent: "claude",
      cwd: dir,
      work_id: other.id,
    });
    const jipsa = (work: string, session: string, ...args: string[]) =>
      JSON.parse(
        spawnSync(
          process.execPath,
          [resolve("dist/apps/cli/index.js"), database, work, ...args],
          {
            encoding: "utf8",
            env: {
              ...process.env,
              ELECTRON_RUN_AS_NODE: "1",
              JIPSA_SESSION: session,
            },
          },
        ).stdout,
      );
    assert.match(jipsa("", loose.id, "board").error.message, /work new/);
    const made = jipsa(
      "",
      loose.id,
      "work",
      "new",
      "새 업무",
      "--brief",
      "배경",
    );
    assert.equal(made.linked, true);
    assert.equal(app.session(loose.id).work_id, made.work_id);
    assert.equal(app.work(made.work_id).title, "새 업무");
    assert.equal(jipsa("", loose.id, "board").error, undefined);
    const kept = jipsa(
      other.id,
      bound.id,
      "work",
      "new",
      "다른 업무",
      "--brief",
      "b",
    );
    assert.equal(kept.linked, false);
    assert.match(kept.next, /so it was not moved/);
    assert.equal(app.session(bound.id).work_id, other.id);
    assert.match(
      jipsa("", loose.id, "work", "new", "이름만").error.message,
      /--brief/,
    );
    assert.deepEqual(jipsa(other.id, bound.id, "work", "status", "paused"), {
      status: "paused",
    });
    assert.equal(app.work(other.id).status, "paused");
    assert.match(
      jipsa(other.id, bound.id, "work", "status", "closed").error.message,
      /active/,
    );
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("the AI renames its own Work with jipsa work rename, and an empty name is refused", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-work-rename-"));
  const database = join(dir, "work.db");
  const repo = new SqliteRepository(database);
  try {
    const app = new Workspace(repo);
    const { work } = await app.dispatch("create_work", {
      title: "처음 이름",
      brief: "b",
      references: [],
    });
    const rename = (title: string) =>
      JSON.parse(
        spawnSync(
          process.execPath,
          [
            resolve("dist/apps/cli/index.js"),
            database,
            work.id,
            "work",
            "rename",
            title,
          ],
          {
            encoding: "utf8",
            env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
          },
        ).stdout,
      );
    assert.equal(rename("새 이름").title, "새 이름");
    assert.equal(app.work(work.id).title, "새 이름");
    assert.ok(rename("  ").error);
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("an absolute path given as a link reference is kept as a file, from Mac and Windows alike", () => {
  assert.deepEqual(
    workReferences([
      { kind: "link", value: "C:\\Users\\me\\plan.md" },
      { kind: "file", value: "D:/work/spec.md" },
      { kind: "link", value: "/Users/me/spec.md" },
    ]),
    [
      { kind: "file", value: "C:\\Users\\me\\plan.md" },
      { kind: "file", value: "D:/work/spec.md" },
      { kind: "file", value: "/Users/me/spec.md" },
    ],
  );
  assert.throws(() => workReferences([{ kind: "link", value: "C:plan.md" }]));
});

test("jipsa work list shows active Works by title, ID and status, adds paused and done ones with --all, works in a conversation without a Work, and jipsa work brief rewrites the request", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-work-list-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const app = new Workspace(repo);
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work.id;
    const active = await create("진행"),
      paused = await create("보류"),
      done = await create("완료");
    app.setWorkStatus(paused, "paused");
    app.setWorkStatus(done, "done");
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (work: string, ...args: string[]) =>
      JSON.parse(
        execFileSync(process.execPath, [cli, db, work, ...args], {
          encoding: "utf8",
          env: { ...process.env, JIPSA_SESSION: "" },
        }),
      );
    assert.deepEqual(run("", "work", "list").works, [
      { title: "진행", id: active, status: "active" },
    ]);
    assert.deepEqual(
      run("", "work", "list", "--all").works.map(
        (w: { id: string; status: string }) => [w.id, w.status],
      ),
      [
        [active, "active"],
        [paused, "paused"],
        [done, "done"],
      ],
    );
    assert.deepEqual(run(active, "work", "brief", "새 요청\n둘째 줄"), {
      brief: "새 요청\n둘째 줄",
    });
    assert.equal(run(active, "work").brief, "새 요청\n둘째 줄");
  } finally {
    repo.close();
    removeTemp(dir);
  }
});
