import { test } from "node:test";
import { reportRow } from "../../packages/contracts";
import { loadRendererModule } from "./renderer-module";
import * as memoRules from "../../packages/memos/shared";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { Workspace, WorkTasks, memoImages } from "../../packages/application";
import { SqliteRepository, schemaVersion } from "../../packages/persistence";
import { migrations } from "../../packages/persistence/migrations";
import { downgradeSql } from "./database";
import { removeTemp } from "./temp";

test("memos persist independently and stale edits cannot overwrite saved content", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-memos-"));
  const path = join(dir, "db");
  let repo = new SqliteRepository(path);
  try {
    let app = new Workspace(repo);
    assert.deepEqual(await app.dispatch("memo_list", {}), { notes: [] });
    const { note } = await app.dispatch("memo_save", {
      content: "  첫 메모\n두 번째 줄  ",
    });
    assert.equal(note.content, "첫 메모\n두 번째 줄");
    assert.equal(note.version, 1);
    assert.equal(typeof note.id, "string");
    assert.equal(note.created, note.updated_at);
    assert.ok(note.created > 0);
    assert.deepEqual(repo.rows("works"), []);
    assert.deepEqual(repo.rows("sessions"), []);
    repo.close();
    repo = new SqliteRepository(path);
    app = new Workspace(repo);
    assert.deepEqual(await app.dispatch("memo_list", {}), {
      notes: [note],
    });

    const other = new SqliteRepository(path);
    try {
      const otherApp = new Workspace(other);
      const { notes: stale } = await otherApp.dispatch("memo_list", {});
      const { note: updated } = await app.dispatch("memo_save", {
        id: note.id,
        version: note.version,
        content: "수정된 메모",
      });
      assert.equal(updated.version, 2);
      assert.equal(updated.created, note.created);
      assert.ok(updated.updated_at >= note.updated_at);
      await assert.rejects(
        otherApp.dispatch("memo_save", {
          id: stale[0].id,
          version: stale[0].version,
          content: "오래된 수정",
        }),
        { code: "CONFLICT" },
      );
      assert.deepEqual(await otherApp.dispatch("memo_list", {}), {
        notes: [updated],
      });
      for (const input of [
        { content: "x".repeat(20001) },
        { content: 1 },
        { id: note.id, content: "x" },
        { id: note.id, version: 0, content: "x" },
        { id: note.id, version: 1.5, content: "x" },
        { id: note.id, version: "2", content: "x" },
        { id: "", version: 2, content: "x" },
        { content: "x", version: 2 },
      ])
        await assert.rejects(app.dispatch("memo_save", input), {
          code: "INVALID_INPUT",
        });
      await assert.rejects(
        app.dispatch("memo_save", {
          id: "missing",
          version: 1,
          content: "x",
        }),
        { code: "NOT_FOUND" },
      );
      assert.deepEqual(await app.dispatch("memo_list", {}), {
        notes: [updated],
      });
      const { note: second } = await app.dispatch("memo_save", {
        content: "x".repeat(20000),
      });
      assert.notEqual(second.id, note.id);
      assert.equal(second.content.length, 20000);
      const expected = [updated, second].sort(
        (a, b) => b.updated_at - a.updated_at || a.id.localeCompare(b.id),
      );
      repo.close();
      repo = new SqliteRepository(path);
      assert.deepEqual(await new Workspace(repo).dispatch("memo_list", {}), {
        notes: expected,
      });
    } finally {
      other.close();
    }
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("v6 migration backs up v5 and preserves sessions and works while retiring workflow data across reopening", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-memos-v6-migration-"));
  const path = join(dir, "db");
  try {
    const db = new DatabaseSync(path);
    db.exec(`CREATE TABLE works (id TEXT PRIMARY KEY, title TEXT, brief TEXT, references_json TEXT, created REAL);
      CREATE TABLE sessions (id TEXT PRIMARY KEY, version INTEGER, agent TEXT, cwd TEXT, created REAL, updated_at REAL, title TEXT, provider_session_id TEXT, launched_at REAL, work_id TEXT REFERENCES works(id), initial_prompt TEXT, model TEXT, effort TEXT);
      CREATE TABLE workflow_runs (work_id TEXT PRIMARY KEY REFERENCES works(id), template_version TEXT, version INTEGER, current_task TEXT, state_json TEXT);
      INSERT INTO works VALUES ('w','Work','Background','[]',1);
      INSERT INTO sessions VALUES ('s',3,'codex','/tmp',1,2,'Session','provider',1,'w','Original prompt','model','high');
      INSERT INTO workflow_runs VALUES ('w','v1',4,'planning','{"saved":true}');
      PRAGMA user_version=5;`);
    const tables = ["sessions", "works"] as const;
    const before = tables.map((table) =>
      db
        .prepare(`SELECT * FROM ${table}`)
        .all()
        .map((row) => ({ ...row })),
    );
    db.close();
    for (let i = 0; i < 2; i++) {
      const repo = new SqliteRepository(path);
      try {
        tables.forEach((table, index) =>
          assert.deepEqual(
            repo.rows(table),
            table === "sessions"
              ? before[index].map((row) => ({
                  ...row,
                  hidden: 0,
                  mark: "normal",
                  last_used_at: null,
                }))
              : before[index].map((row) => ({
                  ...row,
                  status: "active",
                  version: 1,
                  show_deploy_tag: 1,
                })),
          ),
        );
        assert.deepEqual(repo.rows("memos"), []);
      } finally {
        repo.close();
      }
    }
    const backups = readdirSync(dir).filter((name) =>
      name.includes(`before-v${schemaVersion}`),
    );
    assert.equal(backups.length, 1);
    const backupPath = join(dir, backups[0]);
    if (process.platform !== "win32")
      assert.equal(statSync(backupPath).mode & 0o777, 0o600);
    const backup = new DatabaseSync(backupPath, { readOnly: true });
    const migrated = new DatabaseSync(path, { readOnly: true });
    try {
      assert.equal(
        backup.prepare("PRAGMA user_version").get()?.user_version,
        5,
      );
      assert.equal(
        migrated.prepare("PRAGMA user_version").get()?.user_version,
        schemaVersion,
      );
      assert.equal(
        backup
          .prepare("SELECT name FROM sqlite_master WHERE name='improvements'")
          .get(),
        undefined,
      );
      tables.forEach((table, index) =>
        assert.deepEqual(
          backup
            .prepare(`SELECT * FROM ${table}`)
            .all()
            .map((row) => ({ ...row })),
          before[index],
        ),
      );
    } finally {
      backup.close();
      migrated.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a note keeps its name, colour, place, size and tilt, sticks only to a Work, Story or card that exists, and keeps the order it is put in", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-note-paper-"));
  const repo = new SqliteRepository(join(dir, "db"));
  try {
    const app = new Workspace(repo);
    const work = (
      await app.dispatch("create_work", {
        title: "업무",
        brief: "b",
        references: [],
      })
    ).work;
    const card = new WorkTasks(repo).add(work.id, { title: "카드" }).number;
    const first = (
      await app.dispatch("memo_save", {
        content: "표본은 따로",
        name: " 명절 표본 ",
        color: "sky",
        work_id: work.id,
        task: card,
      })
    ).note;
    assert.deepEqual(
      [first.name, first.color, first.work_id, first.task, first.rotation],
      ["명절 표본", "sky", work.id, card, 0],
    );
    const second = (await app.dispatch("memo_save", { content: "둘째" })).note;
    assert.deepEqual(
      (await app.dispatch("memo_list", {})).notes.map(
        (n: { id: string }) => n.id,
      ),
      [second.id, first.id],
    );
    const sized = (
      await app.dispatch("memo_save", {
        id: first.id,
        version: first.version,
        content: first.content,
        width: 330,
        height: 190,
        rotation: -4,
      })
    ).note;
    assert.deepEqual(
      [sized.width, sized.height, sized.rotation, sized.name, sized.task],
      [330, 190, -4, "명절 표본", card],
    );
    const loose = (
      await app.dispatch("memo_save", {
        id: sized.id,
        version: sized.version,
        content: sized.content,
        work_id: null,
      })
    ).note;
    assert.deepEqual([loose.work_id, loose.task], [null, null]);
    for (const bad of [
      { content: "x", color: "red" },
      { content: "x", work_id: "missing" },
      { content: "x", work_id: work.id, task: 99 },
      { content: "x", task: card },
      { content: "x", rotation: "기울기" },
    ])
      await assert.rejects(app.dispatch("memo_save", bad));
    assert.deepEqual(
      (
        await app.dispatch("memo_order", { ids: [first.id, second.id] })
      ).notes.map((n: { id: string }) => n.id),
      [first.id, second.id],
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a note dragged to a spot on a card goes back to the stack when it is put on another card, the Work or nowhere, and keeps its spot otherwise", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-note-spot-"));
  const repo = new SqliteRepository(join(dir, "db"));
  try {
    const app = new Workspace(repo);
    const work = (
      await app.dispatch("create_work", {
        title: "업무",
        brief: "b",
        references: [],
      })
    ).work;
    const tasks = new WorkTasks(repo),
      one = tasks.add(work.id, { title: "하나" }).number,
      two = tasks.add(work.id, { title: "둘" }).number;
    let note = (
      await app.dispatch("memo_save", {
        content: "옮길 메모",
        work_id: work.id,
        task: one,
      })
    ).note;
    const save = async (fields: object) =>
      (note = (
        await app.dispatch("memo_save", {
          id: note.id,
          version: note.version,
          content: note.content,
          ...fields,
        })
      ).note);
    const spot = { card_x: 0.4, card_y: 0.6 };
    await save(spot);
    await save({ work_id: work.id, task: one, name: "그대로" });
    assert.deepEqual([note.card_x, note.card_y], [0.4, 0.6]);
    for (const place of [
      { work_id: work.id, task: two },
      { work_id: work.id, task: null },
      { work_id: null },
    ]) {
      await save(spot);
      await save(place);
      assert.deepEqual(
        [note.card_x, note.card_y],
        [null, null],
        JSON.stringify(place),
      );
    }
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the AI adds, lists, attaches and finishes memos through the Work CLI, also in a conversation without a Work, and reads another Work's memos with --work", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-memo-cli-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const app = new Workspace(repo);
    const { work } = await app.dispatch("create_work", {
      title: "Work",
      brief: "b",
      references: [],
    });
    const { work: other } = await app.dispatch("create_work", {
      title: "Other",
      brief: "b",
      references: [],
    });
    new WorkTasks(repo).add(work.id, { title: "카드", criteria: "c" });
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (given: string, ...args: string[]) =>
      JSON.parse(
        spawnSync(process.execPath, [cli, db, given, "memo", ...args], {
          encoding: "utf8",
        }).stdout,
      );
    const loose = run(work.id, "add", "어디에도 안 붙음");
    const onWork = run(
      work.id,
      "add",
      "업무 메모",
      "--name",
      "이름",
      "--to",
      "work",
    );
    const onCard = run(work.id, "add", "카드 메모", "--to", "1");
    assert.deepEqual(
      [loose.work_id, onWork.work_id, onWork.name, onCard.work_id, onCard.task],
      [null, work.id, "이름", work.id, 1],
    );
    const { note: elsewhere } = await app.dispatch("memo_save", {
      content: "다른 업무 메모",
      work_id: other.id,
    });
    assert.deepEqual(
      run(work.id, "list")
        .map((memo: { content: string }) => memo.content)
        .sort(),
      ["어디에도 안 붙음", "업무 메모", "카드 메모"].sort(),
    );
    assert.deepEqual(
      [
        run(work.id, "attach", onCard.id, "none").task,
        run(work.id, "attach", loose.id, "1").task,
      ],
      [null, 1],
    );
    assert.equal(run(work.id, "done", onWork.id).status, "done");
    assert.ok(
      !run(work.id, "list").some(
        (memo: { id: string }) => memo.id === onWork.id,
      ),
    );
    assert.equal(run(work.id, "done", elsewhere.id).error.code, "NOT_FOUND");
    assert.deepEqual(
      run(work.id, "list", "--work", "Other").map(
        (memo: { content: string }) => memo.content,
      ),
      ["다른 업무 메모"],
    );
    assert.deepEqual(
      run("", "list", "--work", other.id).map(
        (memo: { id: string }) => memo.id,
      ),
      [elsewhere.id],
    );
    const workless = run("", "add", "업무 없는 대화의 메모");
    assert.equal(workless.work_id, null);
    assert.ok(
      run("", "list").some((memo: { id: string }) => memo.id === workless.id),
    );
    assert.match(
      run("", "add", "x", "--to", "work").error.message,
      /A conversation without a Work/,
    );
    assert.equal(
      run(work.id, "add", "x", "--to", "카드").error.message,
      "--to must be work, a card number of this Work, or conversation",
    );
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("v36 migration renames the notes table to memos, backs up once and keeps every note across reopening, and an upgrade that fails in a later step leaves the database at the version it had", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-memos-migration-")),
    path = join(dir, "work.db");
  try {
    const seed = new SqliteRepository(path),
      app = new Workspace(seed);
    const { work } = await app.dispatch("create_work", {
      title: "업무",
      brief: "b",
      references: [],
    });
    const card = new WorkTasks(seed).add(work.id, { title: "카드" }).number;
    const { note } = await app.dispatch("memo_save", {
      content: "카드에 붙인 메모",
      name: "이름",
      color: "pink",
      work_id: work.id,
      task: card,
    });
    await app.dispatch("memo_save", {
      id: note.id,
      version: note.version,
      content: note.content,
      width: 300,
      height: 180,
      rotation: 3,
    });
    const { note: done } = await app.dispatch("memo_save", {
      content: "끝난 메모",
    });
    await app.dispatch("memo_state", {
      id: done.id,
      version: done.version,
      status: "done",
      archived: true,
    });
    seed.close();
    const old = new DatabaseSync(path);
    old.exec(downgradeSql(35));
    const before = old
      .prepare("SELECT * FROM improvements ORDER BY id")
      .all()
      .map((row) => ({ ...row }));
    old.close();
    assert.equal(before.length, 2);
    const failed = join(dir, "failed", "work.db"),
      later = migrations.find(([version]) => version === 48)!,
      run = later[1];
    mkdirSync(join(dir, "failed"));
    copyFileSync(path, failed);
    later[1] = (db) => {
      run(db);
      throw Error("disk full");
    };
    try {
      assert.throws(() => new SqliteRepository(failed), /disk full/);
    } finally {
      later[1] = run;
    }
    const untouched = new DatabaseSync(failed, { readOnly: true });
    try {
      assert.equal(
        untouched.prepare("PRAGMA user_version").get()?.user_version,
        35,
      );
      assert.deepEqual(
        untouched
          .prepare("SELECT * FROM improvements ORDER BY id")
          .all()
          .map((row) => ({ ...row })),
        before,
      );
      assert.deepEqual(
        untouched
          .prepare(
            "SELECT name FROM sqlite_master WHERE name IN ('memos','notices','daily_notes')",
          )
          .all(),
        [],
      );
    } finally {
      untouched.close();
    }
    new SqliteRepository(failed).close();
    for (let n = 0; n < 2; n++) {
      const repo = new SqliteRepository(path);
      repo.close();
      const current = new DatabaseSync(path, { readOnly: true });
      try {
        assert.equal(
          current.prepare("PRAGMA user_version").get()?.user_version,
          schemaVersion,
        );
        assert.deepEqual(
          current
            .prepare("SELECT * FROM memos ORDER BY id")
            .all()
            .map((row) => ({ ...row })),
          before.map((row: Record<string, unknown>) => ({
            ...row,
            author: "user",
            card_x: null,
            card_y: null,
            session_id: null,
            opacity: null,
            remind_on: null,
            board: null,
            step: null,
            place: null,
            list_json: null,
          })),
        );
        assert.equal(
          current
            .prepare("SELECT name FROM sqlite_master WHERE name='improvements'")
            .get(),
          undefined,
        );
        assert.equal(
          current.prepare("PRAGMA integrity_check").get()?.integrity_check,
          "ok",
        );
      } finally {
        current.close();
      }
    }
    const backups = readdirSync(dir).filter((name) =>
      name.includes(`before-v${schemaVersion}`),
    );
    assert.equal(backups.length, 1);
    const backup = new DatabaseSync(join(dir, backups[0]), { readOnly: true });
    try {
      assert.equal(
        backup.prepare("PRAGMA user_version").get()?.user_version,
        35,
      );
      assert.deepEqual(
        backup
          .prepare("SELECT * FROM improvements ORDER BY id")
          .all()
          .map((row) => ({ ...row })),
        before,
      );
    } finally {
      backup.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the AI edits and deletes only memos it wrote and cannot leave one without text, a person's memo can only be finished, and a card note keeps where it was dragged", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-memo-author-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const app = new Workspace(repo);
    const { work } = await app.dispatch("create_work", {
      title: "Work",
      brief: "b",
      references: [],
    });
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) =>
      JSON.parse(
        spawnSync(process.execPath, [cli, db, work.id, "memo", ...args], {
          encoding: "utf8",
        }).stdout,
      );
    const mine = run("add", "AI 메모");
    assert.equal(mine.author, "ai");
    const person = (await app.dispatch("memo_save", { content: "사람 메모" }))
      .note;
    assert.equal(person.author, "user");
    assert.deepEqual(
      [run("edit", mine.id, "고친 메모", "--name", "이름")].map((m) => [
        m.content,
        m.name,
      ]),
      [["고친 메모", "이름"]],
    );
    for (const args of [
      ["add", ""],
      ["add", "   ", "--name", "이름"],
      ["edit", mine.id, " "],
    ])
      assert.match(run(...args).error.message, /Write the memo content/);
    assert.deepEqual(
      app.notes().map((n) => n.content),
      ["사람 메모", "고친 메모"],
    );
    for (const args of [
      ["edit", person.id, "바꿈"],
      ["delete", person.id],
    ])
      assert.match(run(...args).error.message, /Memos written by the person/);
    assert.equal(run("done", person.id).status, "done");
    const blank = (await app.dispatch("memo_save", { content: "" })).note;
    assert.equal(run("remind", blank.id, "2026-12-11").error, undefined);
    assert.equal(
      app.saveMemo(
        {
          id: blank.id,
          version: app.notes().find((n) => n.id === blank.id)!.version,
          content: "",
          work_id: work.id,
        },
        "ai",
      ).note.content,
      "",
      "the AI can place a person's memo that has no text without writing any",
    );
    app.deleteMemo(blank.id, dir);
    const pictures = memoImages(dir),
      png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]),
      kept = pictures.add(person.id, png),
      other = run("add", "그림 붙은 AI 메모");
    pictures.add(mine.id, png);
    pictures.add(other.id, png);
    assert.deepEqual(run("delete", mine.id), { id: mine.id, deleted: true });
    app.deleteMemo(other.id, dir);
    assert.deepEqual(pictures.byMemo(), { [person.id]: [kept] });
    assert.deepEqual(
      app.notes().map((n) => n.id),
      [person.id],
    );
    repo.update("memos", { id: person.id }, { card_x: 120, card_y: 48.5 });
    const placed = (
      await app.dispatch("memo_save", {
        id: person.id,
        version: app.notes()[0].version,
        content: "사람 메모",
      })
    ).note;
    assert.deepEqual([placed.card_x, placed.card_y], [120, 48.5]);
    const { placeMemo } = loadRendererModule("memos/position.js", {
      "../packages/memos/shared.js": memoRules,
    });
    const paper = { style: {}, classList: { add() {} } };
    placeMemo(paper, placed);
    assert.deepEqual(paper.style, { left: "120px", top: "48.5px" });
    for (const point of [
      { card_x: 12, card_y: 0.5 },
      { card_x: 0, card_y: -1 },
      { card_x: 0.5 },
    ])
      await assert.rejects(
        app.dispatch("memo_save", {
          id: person.id,
          version: placed.version,
          content: "사람 메모",
          ...point,
        }),
        /메모 위치/,
      );
    await assert.rejects(
      app.dispatch("memo_save", {
        id: person.id,
        version: placed.version,
        content: "사람 메모",
        card_x: "왼쪽",
      }),
      /위치는 숫자로/,
    );
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("a memo stuck on a conversation stays with that conversation: it keeps its spot and opacity, cannot be attached elsewhere, and the AI adds and sees it only from that conversation", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-memos-"));
  const db = join(dir, "db");
  const repo = new SqliteRepository(db);
  try {
    const app = new Workspace(repo);
    const { work } = await app.dispatch("create_work", {
      title: "대화 메모",
      brief: "b",
      references: [],
    });
    const open = async (work_id?: string) =>
      (await app.dispatch("session", { agent: "claude", cwd: dir, work_id }))
        .session.id as string;
    const here = await open(work.id),
      there = await open();
    const { note } = await app.dispatch("memo_save", {
      content: "봐야 하는 PR",
      session_id: here,
      work_id: work.id,
      card_x: 0.25,
      card_y: 0.5,
      opacity: 0.4,
    });
    assert.deepEqual(
      [note.session_id, note.work_id, note.card_x, note.card_y, note.opacity],
      [here, null, 0.25, 0.5, 0.4],
    );
    await assert.rejects(
      app.dispatch("memo_save", { content: "없는 대화", session_id: "none" }),
      /대화를 찾을 수 없습니다/,
    );
    await assert.rejects(
      app.dispatch("memo_save", {
        id: note.id,
        version: note.version,
        content: note.content,
        opacity: 0.1,
      }),
      /투명도는 0.2에서 1 사이/,
    );
    for (const place of [{ work_id: work.id }, { work_id: null, task: null }])
      await assert.rejects(
        app.dispatch("memo_save", {
          id: note.id,
          version: note.version,
          content: note.content,
          ...place,
        }),
        "a note stuck on a conversation is neither moved nor detached",
      );
    const moved = (
      await app.dispatch("memo_save", {
        id: note.id,
        version: note.version,
        content: note.content,
        session_id: there,
      })
    ).note;
    assert.equal(moved.session_id, here);

    const stuck = (
      await app.dispatch("memo_save", {
        content: "여기서 테스트가 실패함",
        session_id: here,
        board: 1795954481.9,
        step: "step-4",
        place: "2판 · 목록 정리 · 4. 테스트 돌리기",
      })
    ).note;
    assert.deepEqual(
      [stuck.session_id, stuck.board, stuck.step, stuck.place],
      [here, 1795954481.9, "step-4", "2판 · 목록 정리 · 4. 테스트 돌리기"],
      "a step board note is a conversation memo that keeps its board, step and a readable place",
    );
    await assert.rejects(
      app.dispatch("memo_save", { content: "대화 없이", board: 1 }),
      /기보 메모는 대화와 판을 함께/,
    );
    const rewritten = (
      await app.dispatch("memo_save", {
        id: stuck.id,
        version: stuck.version,
        content: "고친 글",
        color: "sky",
      })
    ).note;
    assert.deepEqual(
      [rewritten.content, rewritten.color, rewritten.board, rewritten.step],
      ["고친 글", "sky", 1795954481.9, "step-4"],
      "editing the text or colour leaves the note where it was stuck",
    );

    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (session: string, ...args: string[]) =>
      JSON.parse(
        spawnSync(process.execPath, [cli, db, "", "memo", ...args], {
          encoding: "utf8",
          env: { ...process.env, JIPSA_SESSION: session },
        }).stdout,
      );
    const added = run(there, "add", "AI가 붙임", "--to", "conversation");
    assert.deepEqual(
      [added.conversation, added.work_id, added.author],
      [true, null, "ai"],
    );
    assert.equal(
      app.notes().find((item) => item.id === added.id)?.session_id,
      there,
    );
    assert.deepEqual(
      run(there, "list").map((memo: { content: string }) => memo.content),
      ["AI가 붙임"],
    );
    assert.deepEqual(
      run(here, "list").map((memo: { content: string }) => memo.content),
      ["고친 글", "봐야 하는 PR"],
    );
    assert.equal(run(here, "done", added.id).error.code, "NOT_FOUND");
    for (const place of ["conversation", "none", "work"])
      assert.ok(run(there, "attach", added.id, place).error);
    assert.equal(
      app.notes().find((item) => item.id === added.id)?.session_id,
      there,
    );
    assert.equal(run(there, "edit", added.id, "고침").content, "고침");
    assert.match(
      run("", "add", "대화 밖", "--to", "conversation").error.message,
      /inside a Jipsa conversation/,
    );
    const dated = run(
      there,
      "add",
      "금요일에 다시 보기",
      "--remind",
      "2026-11-21",
    );
    assert.equal(dated.remind_on, "2026-11-21");
    assert.equal(
      app.notes().find((item) => item.id === dated.id)?.session_id,
      there,
      "a memo added without --to sticks on the conversation's screen",
    );
    const unknown = run("0000-not-here", "add", "다른 DB의 대화에서");
    assert.equal(
      unknown.conversation,
      false,
      "a conversation this database does not know leaves the memo unattached",
    );
    run("0000-not-here", "done", unknown.id);
    for (const result of [
      dated,
      run(there, "edit", dated.id, "금요일에 꼭 보기"),
      run(there, "remind", dated.id, "2026-11-21"),
    ])
      assert.ok(
        result.link === "jipsa://memo/" + dated.id &&
          result.next.includes(result.link),
        "the AI is told to give the person the memo link",
      );
    assert.deepEqual(
      run(there, "list").map((memo: { remind_on: string }) => memo.remind_on),
      ["2026-11-21", null],
    );
    assert.match(
      run(there, "add", "언제", "--remind", "금요일").error.message,
      /Write the reminder date like 2026-11-04/,
    );
    assert.match(
      run(there, "add", "너무 옛날", "--remind", "0002-01-01").error.message,
      /Write the reminder date like 2026-11-04/,
    );
    assert.equal(
      run(there, "remind", added.id, "2026-12-01").remind_on,
      "2026-12-01",
    );
    assert.equal(run(there, "remind", added.id, "none").remind_on, null);
    assert.deepEqual(
      [
        run(here, "read", added.id).content,
        run("", "read", "jipsa://memo/" + added.id).conversation,
        run(here, "read", "없는-메모").error.code,
      ],
      ["고침", true, "NOT_FOUND"],
    );
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("the AI puts a table on a conversation memo for the person to check and type into, reads it with memo list, and rewriting the table keeps what the person typed on unchanged rows", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-memo-table-"));
  const db = join(dir, "db");
  const repo = new SqliteRepository(db);
  try {
    const app = new Workspace(repo);
    const here = (await app.dispatch("session", { agent: "claude", cwd: dir }))
      .session.id as string;
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) => {
      const out = spawnSync(process.execPath, [cli, db, "", "memo", ...args], {
        encoding: "utf8",
        env: { ...process.env, JIPSA_SESSION: here },
      });
      return JSON.parse(out.stdout || out.stderr);
    };
    const columns = ["--column", "Ticket:text", "--column", "Hours:input"];
    const added = run(
      "add",
      "Hours per row",
      ...columns,
      "--row",
      "PROJ-1|h",
      "--row",
      "PROJ-2|h",
    );
    assert.deepEqual(added.list.rows, [
      ["PROJ-1", "h"],
      ["PROJ-2", "h"],
    ]);
    const typed = (
      await app.dispatch("memo_enter", {
        id: added.id,
        row: reportRow(added.list, 2),
        value: "1.5",
      })
    ).notes.find((note: { id: string }) => note.id === added.id).list
      .entered[2];
    assert.equal(typed.value, "1.5");
    await app.dispatch("memo_check", {
      id: added.id,
      row: reportRow(added.list, 1),
      done: true,
    });
    const listed = run("list").find(
      (memo: { id: string }) => memo.id === added.id,
    );
    assert.deepEqual(
      [listed.list.entered[2], Object.keys(listed.list.done)],
      [typed, ["1"]],
      "memo list shows the AI what the person typed and checked",
    );
    const edited = run(
      "edit",
      added.id,
      "Hours per row",
      ...columns,
      "--row",
      "PROJ-2|h",
      "--row",
      "PROJ-3|h",
    );
    assert.deepEqual(
      edited.list.entered,
      { 1: typed },
      "rewriting the table keeps the typed value on the row whose text stayed",
    );
    assert.match(
      run("add", "Elsewhere", "--to", "work", ...columns, "--row", "PROJ-1|h")
        .error.message,
      /conversation/,
      "a table goes only where the person can type into it",
    );
    const { note: mine } = await app.dispatch("memo_save", {
      content: "Mine",
      session_id: here,
    });
    assert.match(
      run("edit", mine.id, "Mine", ...columns, "--row", "PROJ-1|h").error
        .message,
      /written by the person/,
      "the AI cannot put a table on a memo the person wrote",
    );
    assert.match(
      run(
        "add",
        "Two inputs",
        ...columns,
        "--column",
        "Note:input",
        "--row",
        "PROJ-1|h|n",
      ).error.message,
      /one input column/,
      "a list has one input column, since each row keeps one typed value",
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
