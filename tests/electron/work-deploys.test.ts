import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { SqliteRepository } from "../../packages/persistence";
import { Workspace, WorkDeploys, WorkTasks } from "../../packages/application";
import {
  deployItemsState,
  deployOrderRequest,
} from "../../packages/deploys/shared";
import { cliName, english } from "../../packages/contracts";
import { MergedDeploys, linkMergedPr } from "./merged-pr";
import { removeTemp } from "./temp";

test("cards join the open deploy of the same name, a Story itself is refused, and a deploy closes once its items are marked or the person confirms", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-deploys-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const app = new Workspace(repo);
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work.id;
    const work = await create("Work"),
      other = await create("Other");
    const tasks = new WorkTasks(repo),
      deploys = new MergedDeploys(repo);
    const story = tasks.add(work, {
      title: "스토리",
      criteria: "c",
      kind: "story",
    }).number;
    const child = tasks.add(work, {
      title: "스토리 카드",
      criteria: "c",
      story,
    }).number;
    const card = tasks.add(work, { title: "독립 카드", criteria: "c" }).number;
    const foreign = tasks.add(other, {
      title: "다른 업무",
      criteria: "c",
    }).number;

    assert.throws(
      () =>
        deploys.add(work, story, {
          name: "11-04 배포",
          services: [{ service: "billing", merge_commit: "a1b2c3d" }],
        }),
      (e: any) => e.code === "STORY_ITEM",
    );
    const first = deploys.add(work, child, {
      name: " 11-04 배포 ",
      planned_on: "2026-11-04",
      services: [
        { service: "protocol", step: 1, merge_commit: "a91c0e2" },
        { service: " server ", step: 2, merge_commit: "a1b2c3d" },
      ],
    });
    assert.equal(first.created, true);
    assert.deepEqual(first.services, [
      { service: "protocol", step: 1, merge_commit: "a91c0e2" },
      { service: "server", step: 2, merge_commit: "a1b2c3d" },
    ]);
    const joined = deploys.add(other, foreign, {
      name: "11-04 배포",
      services: [{ service: "billing", merge_commit: "a1b2c3d" }],
    });
    assert.equal(joined.created, false);
    assert.deepEqual(joined.open, ["11-04 배포"]);
    assert.deepEqual(joined.used, ["billing", "protocol", "server"]);
    deploys.add(work, card, {
      name: "11-11 배포",
      services: [{ service: "billing", merge_commit: "a1b2c3d" }],
    });
    for (const input of [
      { name: "", services: [{ service: "a", merge_commit: "a1b2c3d" }] },
      { name: "x", services: [] },
      { name: "x", services: [{ service: " ", merge_commit: "a1b2c3d" }] },
      {
        name: "x",
        services: [
          { service: "a", merge_commit: "a1b2c3d" },
          { service: "a ", merge_commit: "a1b2c3d" },
        ],
      },
      {
        name: "x",
        services: [{ service: "a", step: 0, merge_commit: "a1b2c3d" }],
      },
      { name: "x", services: [{ service: "a", merge_commit: "main" }] },
      {
        name: "x",
        services: [{ service: "a", merge_commit: "a1b2c3d" }],
        planned_on: "11-04",
      },
    ])
      assert.throws(() => deploys.add(work, card, input));
    assert.throws(
      () =>
        deploys.add(work, 99, {
          name: "x",
          services: [{ service: "a", merge_commit: "a1b2c3d" }],
        }),
      (e: any) => e.code === "TASK_NOT_FOUND",
    );

    const november = deploys.named("11-04 배포");
    deploys.mark(november, [{ work_id: work, number: child }], "deployed");
    assert.equal(
      deploys.add(work, child, {
        name: "11-04 배포",
        services: [{ service: "server", step: 1, merge_commit: "a1b2c3d" }],
      }).state,
      "deployed",
    );
    assert.deepEqual(deploys.list(work), {
      deploys: [
        {
          name: "11-04 배포",
          link: "jipsa://deploy/" + deploys.named("11-04 배포"),
          planned_on: "2026-11-04",
          services: ["billing", "server"],
          service_states: { server: "deployed" },
          items: [
            {
              number: child,
              title: "스토리 카드",
              state: "deployed",
              services: [
                { service: "server", step: 1, merge_commit: "a1b2c3d" },
              ],
            },
          ],
        },
        {
          name: "11-11 배포",
          link: "jipsa://deploy/" + deploys.named("11-11 배포"),
          planned_on: null,
          services: ["billing"],
          service_states: {},
          items: [
            {
              number: card,
              title: "독립 카드",
              state: "pending",
              services: [
                { service: "billing", step: null, merge_commit: "a1b2c3d" },
              ],
            },
          ],
        },
      ],
      services: ["billing", "server"],
    });
    assert.throws(() =>
      deploys.mark(november, [{ work_id: work, number: child }], "done"),
    );
    assert.throws(
      () =>
        deploys.mark(november, [{ work_id: work, number: card }], "deployed"),
      (e: any) => e.code === "DEPLOY_ITEM_NOT_FOUND",
    );

    assert.throws(
      () => deploys.close(november),
      (e: any) => e.code === "DEPLOY_PENDING" && e.message.includes("1개"),
    );
    assert.equal(
      deploys.close(november, { confirmed: true, note: "v1.4.0" }).pending,
      1,
    );
    assert.equal(repo.rows("deploys", { id: november })[0].note, "v1.4.0");
    assert.throws(
      () => deploys.named("11-04 배포"),
      (e: any) => e.code === "DEPLOY_NOT_FOUND",
    );
    assert.throws(
      () =>
        deploys.mark(november, [{ work_id: work, number: child }], "pending"),
      (e: any) => e.code === "DEPLOY_CLOSED",
    );
    assert.throws(
      () =>
        deploys.add(work, child, {
          name: "11-04 배포",
          services: [{ service: "server", merge_commit: "a1b2c3d" }],
        }),
      (e: any) =>
        e.code === "DEPLOY_CLOSED" &&
        e.message.includes('jipsa deploy reopen "11-04 배포"'),
    );
    deploys.reopen("11-04 배포");
    assert.throws(
      () => deploys.reopen("11-04 배포"),
      (e: any) => e.code === "DEPLOY_OPEN",
    );
    assert.equal(
      deploys.add(work, child, {
        name: "11-04 배포",
        services: [{ service: "server", merge_commit: "a1b2c3d" }],
      }).created,
      false,
    );
    assert.equal(deploys.named("11-04 배포"), november);
    assert.equal(repo.rows("deploys", { name: "11-04 배포" }).length, 1);

    const eleventh = deploys.named("11-11 배포");
    deploys.mark(eleventh, [{ work_id: work, number: card }], "rolled_back");
    assert.throws(
      () =>
        deploys.mark(eleventh, [{ work_id: work, number: card }], "delayed"),
      (e: any) => e.code === "DEPLOY_USE_REMOVE",
    );
    assert.equal(deploys.close(eleventh).pending, 0);

    const listed = deploys.all();
    assert.deepEqual(
      listed.map((deploy) => deploy.closed_at === null),
      [true, false],
    );
    assert.deepEqual(
      listed[0].items.map(
        ({ number, kind, title }: Record<string, unknown>) => ({
          number,
          kind,
          title,
        }),
      ),
      [
        { number: child, kind: "task", title: "스토리 카드" },
        { number: 1, kind: "task", title: "다른 업무" },
      ],
    );

    assert.deepEqual(deploys.tag(work, false), { show_deploy_tag: false });
    assert.equal(repo.rows("works", { id: work })[0].show_deploy_tag, 0);
    assert.equal(repo.rows("works", { id: other })[0].show_deploy_tag, 1);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a deploy is marked service by service, and each story or card follows its own services: part of them out is partial, all out is deployed, a delayed or rolled back one shows on every item it carries", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-deploys-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const app = new Workspace(repo);
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work.id;
    const work = await create("Work"),
      other = await create("Other");
    const tasks = new WorkTasks(repo),
      deploys = new MergedDeploys(repo);
    const first = tasks.add(work, {
        title: "하나",
        criteria: "c",
        ticket: "PROJ-1",
      }).number,
      second = tasks.add(other, { title: "둘", criteria: "c" }).number;
    deploys.add(work, first, {
      name: "배포",
      services: [
        { service: "account", step: 1, merge_commit: "a1b2c3d" },
        { service: "cli", step: 2, merge_commit: "a1b2c3d" },
      ],
    });
    deploys.add(other, second, {
      name: "배포",
      services: [
        { service: " account ", merge_commit: "a1b2c3d" },
        { service: "member", merge_commit: "a1b2c3d" },
      ],
    });
    const deploy = deploys.named("배포");
    const states = () =>
      Object.fromEntries(
        deploys
          .all()[0]
          .items.map((i: any) => [i.title, [i.state, i.deployed]]),
      );
    assert.deepEqual(states(), { 하나: ["pending", 0], 둘: ["pending", 0] });
    assert.deepEqual(
      deploys.all()[0].items.map((i: any) => i.ticket),
      ["PROJ-1", ""],
    );
    assert.throws(() =>
      tasks.add(work, { title: "x", criteria: "c", ticket: "nope" }),
    );
    assert.deepEqual(
      deploys.markServices(deploy, ["  account  "], "deployed").services,
      ["account"],
    );
    assert.deepEqual(states(), { 하나: ["partial", 1], 둘: ["partial", 1] });
    assert.deepEqual(deploys.all()[0].service_states, { account: "deployed" });
    assert.throws(
      () => deploys.close(deploy),
      (e: any) => e.code === "DEPLOY_PENDING",
    );
    deploys.markServices(deploy, ["cli"], "deployed");
    assert.deepEqual(states(), { 하나: ["deployed", 2], 둘: ["partial", 1] });
    deploys.markServices(deploy, ["member"], "delayed");
    assert.equal(states().둘[0], "delayed");
    deploys.markServices(deploy, ["account"], "rolled_back");
    assert.deepEqual(states(), {
      하나: ["rolled_back", 1],
      둘: ["rolled_back", 0],
    });
    deploys.markServices(deploy, ["account"], "pending");
    assert.deepEqual(deploys.all()[0].service_states, {
      cli: "deployed",
      member: "delayed",
    });
    assert.throws(
      () => deploys.markServices(deploy, ["nope"], "deployed"),
      (e: any) => e.code === "DEPLOY_SERVICE_NOT_FOUND",
    );
    deploys.mark(deploy, [{ work_id: other, number: second }], "deployed");
    assert.deepEqual(states(), { 하나: ["deployed", 2], 둘: ["deployed", 2] });
    deploys.markAll(deploy, "pending");
    assert.deepEqual(deploys.all()[0].service_states, {});
    deploys.markServices(deploy, ["member"], "delayed");
    assert.deepEqual(deploys.leave(deploy, other, second, "머지 안 됨"), {
      deploy: "배포",
      removed: second,
      left: 1,
    });
    assert.deepEqual(states(), { 하나: ["pending", 0] });
    assert.deepEqual(deploys.all()[0].service_states, {});
    assert.deepEqual(
      deploys.all()[0].items[0].services.map((s: any) => s.service),
      ["account", "cli"],
    );
    assert.match(
      tasks.read(other, second).record.note,
      /배포에서 뺌 · 머지 안 됨/,
    );
    deploys.markServices(deploy, ["cli"], "deployed");
    deploys.add(work, first, {
      name: "배포",
      services: [{ service: "account", merge_commit: "a1b2c3d" }],
    });
    assert.equal(
      deploys.add(other, second, {
        name: "배포",
        services: [{ service: "cli", merge_commit: "b2c3d4e" }],
      }).state,
      "pending",
      "a service its only card stopped carrying starts over",
    );
    deploys.markAll(deploy, "deployed");
    assert.equal(deploys.close(deploy).pending, 0);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the Work CLI reads each service as name, the services it comes after and merge commit (a step number is refused), closes a deploy only when no item is pending or the AI gives the confirmation it got, and turns the Work's deploy tag on or off", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-deploy-cli-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "Work",
      brief: "b",
      references: [],
    });
    const card = new WorkTasks(repo).add(work.id, {
      title: "카드",
      criteria: "c",
    }).number;
    linkMergedPr(new WorkTasks(repo), work.id, card);
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) => {
      const r = spawnSync(process.execPath, [cli, db, work.id, ...args], {
        encoding: "utf8",
      });
      return { exit: r.status, out: JSON.parse(r.stdout) };
    };
    const ordered = run(
      "deploy",
      "add",
      "11-04 배포",
      String(card),
      "--service",
      "api@a91c0e2",
      "--service",
      "gateway:api@a1b2c3d",
      "--service",
      "chat:api+bot@b2c3d4e",
    );
    assert.deepEqual(ordered.out.services, [
      { service: "api", step: null, merge_commit: "a91c0e2" },
      {
        service: "gateway",
        step: null,
        after: ["api"],
        merge_commit: "a1b2c3d",
      },
      {
        service: "chat",
        step: null,
        after: ["api", "bot"],
        merge_commit: "b2c3d4e",
      },
    ]);
    assert.match(
      ordered.out.next,
      /bot, written as services that ship first, are not in this deploy yet/,
    );
    const added = run(
      "deploy",
      "add",
      "11-04 배포",
      String(card),
      "--service",
      "protocol@a91c0e2",
      "--service",
      "billing@a1b2c3d",
      "--date",
      "2026-11-04",
    );
    assert.equal(added.exit, 0);
    assert.deepEqual(added.out.services, [
      { service: "protocol", step: null, merge_commit: "a91c0e2" },
      { service: "billing", step: null, merge_commit: "a1b2c3d" },
    ]);
    assert.match(
      run(
        "deploy",
        "add",
        "11-04 배포",
        String(card),
        "--service",
        "ride:2@a91c0e2",
      ).out.error.message,
      /name of the service that goes out first, not a step number/,
    );
    for (const bad of ["ride:ride", "ride:api+", "ride@", "@a91c0e2"])
      assert.equal(
        run("deploy", "add", "11-04 배포", String(card), "--service", bad).exit,
        2,
      );
    assert.equal(run("deploy", "add", "11-04 배포", String(card)).exit, 2);
    for (const outside of ["0002-01-01", "1999-12-31"])
      assert.match(
        run("deploy", "date", "11-04 배포", outside).out.error.message,
        /Write the deploy date like 2026-11-04/,
      );
    assert.equal(
      run("deploy", "close", "11-04 배포").out.error.code,
      "DEPLOY_PENDING",
    );
    assert.equal(
      run("task", "note", String(card), "--ticket", "PROJ-77").out.record
        .ticket,
      "PROJ-77",
    );
    assert.equal(
      run("task", "note", String(card), "--ticket", "none").out.record.ticket,
      "",
    );
    const shot = join(dirname(db), "shot.png"),
      words = join(dirname(db), "words.png");
    writeFileSync(shot, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]));
    writeFileSync(words, "not a picture");
    const pictured = run(
      "task",
      "note",
      String(card),
      "--image",
      shot,
      "바뀐 배포 화면",
    ).out.record.images;
    assert.deepEqual(
      [pictured.length, pictured[0].title],
      [1, "바뀐 배포 화면"],
    );
    assert.ok(existsSync(join(dirname(db), "task-images", pictured[0].file)));
    assert.equal(
      run("task", "note", String(card), "--image", words, "글").exit,
      2,
    );
    assert.equal(
      run("task", "note", String(card), "--image", shot + ".none", "없는 파일")
        .out.error.code,
      "FILE_NOT_FOUND",
    );
    for (const refused of [
      ["--due", "내일"],
      ["--image", shot + ".none", "없는 파일"],
    ])
      assert.equal(
        run(
          "task",
          "note",
          String(card),
          "--image",
          shot,
          "한 번 더",
          ...refused,
        ).exit,
        2,
      );
    assert.deepEqual(readdirSync(join(dirname(db), "task-images")), [
      pictured[0].file,
    ]);
    assert.deepEqual(run("deploy", "remove", "11-04 배포", "카드").out.error, {
      code: "INVALID_INPUT",
      message:
        "Give the item to remove as a card number or the key of an item without a card (such as L1): 카드",
    });
    const partly = run("deploy", "mark", "11-04 배포", "protocol", "deployed");
    assert.deepEqual(partly.out.items, [
      { work_id: work.id, number: card, state: "partial", deployed: 1, of: 2 },
    ]);
    assert.equal(
      run("deploy", "mark", "11-04 배포", "nope", "deployed").out.error.code,
      "DEPLOY_SERVICE_NOT_FOUND",
    );
    assert.equal(
      run("deploy", "mark", "11-04 배포", String(card), "deployed").out.state,
      "deployed",
    );
    assert.equal(
      run("deploy", "list").out.deploys[0].items[0].state,
      "deployed",
    );
    assert.equal(
      run("deploy", "why", "11-04 배포", "protocol 먼저").out.why,
      "protocol 먼저",
    );
    assert.equal(run("deploy", "close", "11-04 배포").exit, 0);
    assert.deepEqual(run("deploy", "list").out.deploys, []);
    assert.equal(
      run("deploy", "delete", "11-04 배포").out.error.code,
      "DEPLOY_CONFIRM",
    );
    assert.deepEqual(
      run(
        "deploy",
        "delete",
        "11-04 배포",
        "--confirmed",
        "사용자 11-12: 지워도 됨",
      ).out,
      {
        deploy: "11-04 배포",
        removed: 1,
        confirmed: "사용자 11-12: 지워도 됨",
      },
      "the answer that allowed the delete comes back with it",
    );
    assert.equal(repo.rows("deploys", { name: "11-04 배포" }).length, 0);
    assert.equal(repo.rows("deploy_services").length, 0);
    assert.equal(
      run(
        "deploy",
        "add",
        "11-05 배포",
        String(card),
        "--service",
        "billing@a1b2c3d",
        "--why",
        "billing 먼저",
      ).exit,
      0,
    );
    assert.equal(run("deploy", "list").out.deploys[0].why, "billing 먼저");
    assert.equal(
      run("deploy", "close", "11-05 배포", "--confirmed", " ").out.error.code,
      "DEPLOY_PENDING",
    );
    const confirmed = run(
      "deploy",
      "close",
      "11-05 배포",
      "--confirmed",
      "사용자 11-03: 이 카드는 다음 배포로",
    );
    assert.deepEqual([confirmed.exit, confirmed.out.pending], [0, 1]);
    assert.match(
      repo.rows("deploys", { name: "11-05 배포" })[0].note,
      /사용자 11-03: 이 카드는 다음 배포로/,
      "the closed deploy keeps the person's answer",
    );
    assert.deepEqual(run("deploy", "list").out.deploys, []);
    assert.equal(run("deploy", "tag", "maybe").exit, 2);
    assert.equal(run("deploy", "tag", "off").out.show_deploy_tag, false);
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("a card goes into a deploy only with a merged PR linked to it, and a QA or review card stays out even with one", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-deploys-pr-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "W",
      brief: "b",
      references: [],
    });
    const tasks = new WorkTasks(repo),
      deploys = new WorkDeploys(repo),
      { number } = tasks.add(work.id, { title: "확인", criteria: "c" }),
      pr = "https://github.com/acme/api/pull/7",
      add = () =>
        deploys.add(work.id, number, {
          name: "11-04 배포",
          services: [{ service: "api", merge_commit: "a1b2c3d" }],
        }),
      refused = () => {
        assert.throws(add, (e: any) => {
          assert.equal(e.code, "DEPLOY_NO_PR");
          return true;
        });
        assert.deepEqual(deploys.list(work.id).deploys, []);
      };
    refused();
    tasks.note(work.id, number, { prs: [pr] });
    refused();
    tasks.note(work.id, number, { pr_states: [[pr, "closed"]] });
    refused();
    tasks.note(work.id, number, { pr_states: [[pr, "merged"]] });
    for (const type of ["qa", "review"]) {
      tasks.note(work.id, number, { type });
      assert.throws(add, (e: any) => e.code === "DEPLOY_CHECK_CARD");
    }
    tasks.note(work.id, number, { type: "dev" });
    assert.equal((add() as any).number, number);
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("a change without my card joins a deploy with a note and link under an L key, from a conversation with or without a Work, and counts until it is marked", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-deploys-loose-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const app = new Workspace(repo);
    const work = (
      await app.dispatch("create_work", {
        title: "W",
        brief: "b",
        references: [],
      })
    ).work.id;
    const card = new WorkTasks(repo).add(work, {
      title: "내 카드",
      criteria: "c",
    }).number;
    linkMergedPr(new WorkTasks(repo), work, card);
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (given: string, ...args: string[]) => {
      const r = spawnSync(process.execPath, [cli, db, given, ...args], {
        encoding: "utf8",
      });
      return { exit: r.status, out: JSON.parse(r.stdout || r.stderr) };
    };
    assert.equal(
      run(
        work,
        "deploy",
        "add",
        "11-04 배포",
        String(card),
        "--service",
        "api@a91c0e2",
      ).exit,
      0,
    );
    const loose = run(
      "",
      "deploy",
      "add",
      "11-04 배포",
      "--service",
      "billing-api@f94d0a47",
      "--note",
      "ABC-123 다른 사람 PR",
      "--link",
      "https://github.com/x/y/pull/89",
    );
    assert.equal(loose.exit, 0);
    assert.equal(loose.out.key, "L1");
    const second = run(
      work,
      "deploy",
      "add",
      "11-04 배포",
      "--service",
      "web@a1b2c3d",
      "--note",
      "두 번째",
    );
    assert.equal(second.out.key, "L2");
    const missing = run(
      "",
      "deploy",
      "add",
      "11-04 배포",
      "--service",
      "web@a1b2c3d",
    );
    assert.notEqual(missing.exit, 0);
    assert.match(missing.out.error.message, /--note/);
    const listed = run("", "deploy", "list").out.deploys[0];
    assert.deepEqual(
      listed.loose.map((item: { key: string; note: string; link: string }) => [
        item.key,
        item.note,
        item.link,
      ]),
      [
        ["L1", "ABC-123 다른 사람 PR", "https://github.com/x/y/pull/89"],
        ["L2", "두 번째", ""],
      ],
    );
    assert.ok(listed.services.includes("billing-api"));
    const deploys = new MergedDeploys(repo);
    const shown = deploys
      .all()[0]
      .items.find((item: { key?: string }) => item.key === "L1");
    assert.equal(shown.kind, "loose");
    assert.equal(shown.title, "ABC-123 다른 사람 PR");
    assert.equal(
      run("", "deploy", "mark", "11-04 배포", "L1", "deployed").exit,
      0,
    );
    assert.equal(
      run(work, "deploy", "mark", "11-04 배포", "L2", "deployed").exit,
      0,
    );
    assert.equal(
      run(work, "deploy", "mark", "11-04 배포", String(card), "deployed").exit,
      0,
    );
    assert.notEqual(
      run("", "deploy", "mark", "11-04 배포", String(card), "delayed").exit,
      0,
    );
    assert.equal(
      run(work, "deploy", "mark", "11-04 배포", String(card), "delayed").out
        .error.code,
      "DEPLOY_USE_REMOVE",
    );
    assert.equal(
      run("", "deploy", "mark", "11-04 배포", "all", "deployed").out.items,
      3,
    );
    assert.deepEqual(
      [
        ...new Set(
          deploys.all()[0].items.map((item: { state: string }) => item.state),
        ),
      ],
      ["deployed"],
    );
    assert.equal(run(work, "deploy", "close", "11-04 배포").exit, 0);
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("each Work keeps one reason for its deploy order in a deploy, set with --why or from the deploy view, and an empty reason removes it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-deploys-why-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const app = new Workspace(repo);
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work.id;
    const work = await create("W"),
      other = await create("O");
    const tasks = new WorkTasks(repo),
      deploys = new MergedDeploys(repo);
    const card = tasks.add(work, { title: "a", criteria: "c" }).number,
      next = tasks.add(work, { title: "b", criteria: "c" }).number,
      foreign = tasks.add(other, { title: "c", criteria: "c" }).number;
    const why = "protocol에 새 RPC가 있어 먼저 나감";
    deploys.add(work, card, {
      name: "11-06 배포",
      services: [{ service: "protocol", step: 1, merge_commit: "a1b2c3d" }],
      why,
    });
    deploys.add(work, next, {
      name: "11-06 배포",
      services: [{ service: "server", step: 2, merge_commit: "a1b2c3d" }],
    });
    deploys.add(other, foreign, {
      name: "11-06 배포",
      services: [{ service: "billing", step: null, merge_commit: "a1b2c3d" }],
    });
    assert.equal(deploys.list(work).deploys[0].why, why);
    assert.equal(deploys.list(other).deploys[0].why, undefined);
    const id = deploys.named("11-06 배포");
    assert.deepEqual(deploys.all()[0].orders, { [work]: why });
    assert.equal(
      deploys.why(id, work, "a → b: 어기면 b가 깨짐\nb → c: 어기면 c가 깨짐")
        .why,
      "a → b: 어기면 b가 깨짐\nb → c: 어기면 c가 깨짐",
    );
    assert.throws(() => deploys.why(id, work, "x".repeat(1001)), /1000자/);
    assert.throws(() => deploys.why(id, work, "사유\x1b[2J"));
    deploys.why(id, work, why);
    assert.throws(
      () => deploys.why(id, "deleted-work", "사유"),
      /업무를 찾을 수 없습니다/,
    );
    assert.deepEqual(deploys.why(id, work, " 바꾼 사유 "), {
      deploy: "11-06 배포",
      why: "바꾼 사유",
    });
    deploys.why(id, work, "");
    assert.deepEqual(deploys.all()[0].orders, {});
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an open deploy is renamed in place for every Work, a name another open deploy uses is refused, and a closed deploy keeps its name", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-deploys-rename-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const app = new Workspace(repo);
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work.id;
    const work = await create("W"),
      other = await create("O");
    const tasks = new WorkTasks(repo),
      deploys = new MergedDeploys(repo);
    const mine = tasks.add(work, { title: "a", criteria: "c" }).number,
      theirs = tasks.add(other, { title: "b", criteria: "c" }).number;
    const api = [{ service: "api", step: null, merge_commit: "a1b2c3d" }];
    deploys.add(work, mine, { name: "11-10 배포", services: api });
    deploys.add(other, theirs, { name: "11-10 배포", services: api });
    deploys.add(work, tasks.add(work, { title: "c", criteria: "c" }).number, {
      name: "11-12 배포",
      services: api,
    });
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) =>
      JSON.parse(
        spawnSync(process.execPath, [cli, db, work, ...args], {
          encoding: "utf8",
        }).stdout,
      );
    assert.deepEqual(run("deploy", "rename", "11-10 배포", "결제 개편 배포"), {
      deploy: "결제 개편 배포",
      before: "11-10 배포",
    });
    assert.equal(
      deploys.list(other).deploys.find((d) => d.items.length)?.name,
      "결제 개편 배포",
    );
    assert.equal(
      run("deploy", "rename", "결제 개편 배포", "11-12 배포").error.code,
      "DEPLOY_EXISTS",
    );
    deploys.close(deploys.named("11-12 배포"), { confirmed: true });
    assert.equal(
      run("deploy", "rename", "11-12 배포", "x").error.code,
      "DEPLOY_NOT_FOUND",
    );
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("a deploy name, date or order reason sent with the value it was read at is refused when that value changed in between, and saved when it did not", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-deploys-stale-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const work = (
      await new Workspace(repo).dispatch("create_work", {
        title: "W",
        brief: "b",
        references: [],
      })
    ).work.id;
    const tasks = new WorkTasks(repo),
      deploys = new MergedDeploys(repo);
    deploys.add(work, tasks.add(work, { title: "a", criteria: "c" }).number, {
      name: "12-10 배포",
      services: [{ service: "api", step: null, merge_commit: "a1b2c3d" }],
    });
    const id = deploys.named("12-10 배포"),
      conflict = (run: () => unknown) =>
        assert.throws(run, (e: { code?: string }) => e.code === "CONFLICT");
    deploys.rename(id, "AI 이름");
    deploys.date(id, "2026-12-11");
    deploys.why(id, work, "AI 사유");
    conflict(() => deploys.rename(id, "사람 이름", "12-10 배포"));
    conflict(() => deploys.date(id, "2026-12-12", null));
    conflict(() => deploys.why(id, work, "사람 사유", ""));
    deploys.rename(id, "사람 이름", "AI 이름");
    deploys.date(id, "2026-12-12", "2026-12-11");
    deploys.why(id, work, "사람 사유", "AI 사유");
    assert.deepEqual(
      [deploys.all()[0].name, deploys.all()[0].planned_on],
      ["사람 이름", "2026-12-12"],
    );
    assert.deepEqual(deploys.all()[0].orders, { [work]: "사람 사유" });
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a deploy order that comes back to where it started is refused before anything is written: inside one card, across cards and Works, against a service without a card, and against old step numbers; a service that waits for one another Work carries is not reported as missing; taking out the item whose services others wait for keeps their written order and tells the AI", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-deploys-loop-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const app = new Workspace(repo);
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work.id;
    const work = await create("W"),
      other = await create("O");
    const tasks = new WorkTasks(repo),
      deploys = new MergedDeploys(repo);
    const card = (of: string) =>
      tasks.add(of, { title: "c", criteria: "c" }).number;
    const first = card(work),
      second = card(work),
      theirs = card(other);
    for (const number of [first, second]) linkMergedPr(tasks, work, number);
    linkMergedPr(tasks, other, theirs);
    const service = (
      name: string,
      after: string[] = [],
      step: number | null = null,
    ) => ({
      service: name,
      step,
      after,
      merge_commit: "a1b2c3d",
    });
    const refused = (run: () => unknown, ...loop: string[]) =>
      assert.throws(
        run,
        (e: any) =>
          e.code === "DEPLOY_ORDER_LOOP" &&
          loop.every((name) => e.message.includes(name + " → ")),
      );
    const add = (of: string, number: number, ...services: string[]) =>
      JSON.parse(
        spawnSync(
          process.execPath,
          [
            join(__dirname, "../../apps/cli/index.js"),
            db,
            of,
            "deploy",
            "add",
            "12-10 배포",
            String(number),
            ...services.flatMap((spec) => ["--service", spec]),
          ],
          { encoding: "utf8" },
        ).stdout,
      );
    assert.equal(
      add(work, first, "a:b@1111111", "b:a@2222222").error.code,
      "DEPLOY_ORDER_LOOP",
    );
    assert.deepEqual(deploys.list(work).deploys, []);

    deploys.add(work, first, {
      name: "12-10 배포",
      services: [service("api"), service("gateway", ["api"])],
    });
    refused(
      () =>
        deploys.add(work, second, {
          name: "12-10 배포",
          services: [service("api", ["web"]), service("web", ["gateway"])],
        }),
      "api",
      "gateway",
      "web",
    );
    refused(
      () =>
        deploys.add(other, theirs, {
          name: "12-10 배포",
          services: [service("api", ["gateway"])],
        }),
      "gateway",
      "api",
    );
    const id = deploys.named("12-10 배포");
    refused(
      () =>
        deploys.addLooseTo(id, {
          services: ["api:gateway@a1b2c3d"],
          note: "카드 없는 변경",
        }),
      "gateway",
      "api",
    );
    refused(
      () =>
        deploys.add(work, first, {
          name: "12-10 배포",
          services: [service("api", ["gateway"]), service("gateway", ["api"])],
        }),
      "gateway",
      "api",
    );
    refused(
      () =>
        deploys.add(work, second, {
          name: "12-10 배포",
          services: [service("gateway", [], 1), service("api", [], 2)],
        }),
      "api",
      "gateway",
    );
    const kept = deploys.list(work).deploys[0];
    assert.deepEqual(
      [kept.items.map((item) => item.number), kept.services, kept.loose],
      [[first], ["api", "gateway"], undefined],
    );
    assert.equal(deploys.list(other).deploys[0].items.length, 0);
    deploys.addLooseTo(id, {
      services: ["ops:gateway@a1b2c3d"],
      note: "카드 없는 변경",
    });
    assert.deepEqual(deploys.list(work).deploys[0].services, [
      "api",
      "gateway",
      "ops",
    ]);
    assert.doesNotMatch(
      add(other, theirs, "web:api@a1b2c3d").next,
      /are not in this deploy yet/,
    );
    const remove = (item: string) =>
      JSON.parse(
        spawnSync(
          process.execPath,
          [
            join(__dirname, "../../apps/cli/index.js"),
            db,
            work,
            "deploy",
            "remove",
            "12-10 배포",
            item,
          ],
          { encoding: "utf8" },
        ).stdout,
      );
    const taken = remove(String(first));
    assert.deepEqual(taken.waited, ["api", "gateway"]);
    assert.match(
      taken.next,
      /api, gateway, written as services that ship first, left this deploy.*free to ship at any time/,
    );
    assert.deepEqual(
      deploys.list(other).deploys[0].items[0].services[0].after,
      ["api"],
    );
    assert.deepEqual(
      deploys.list(null).deploys[0].loose![0].services[0].after,
      ["gateway"],
    );
    const quiet = remove("L1");
    assert.deepEqual([quiet.waited, quiet.next], [undefined, undefined]);
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("step numbers order services only inside their own card, a refused loop names the card and reason behind each arrow, and adding an ordered card shows the Work's arrows with the reason to check", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-deploys-steps-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "W",
      brief: "b",
      references: [],
    });
    const tasks = new WorkTasks(repo),
      deploys = new MergedDeploys(repo),
      card = () => tasks.add(work.id, { title: "c", criteria: "c" }).number,
      [bot, ride, hook] = [card(), card(), card()];
    for (const number of [bot, ride, hook])
      linkMergedPr(tasks, work.id, number);
    const add = (number: number, ...args: string[]) =>
      JSON.parse(
        spawnSync(
          process.execPath,
          [
            join(__dirname, "../../apps/cli/index.js"),
            db,
            work.id,
            "deploy",
            "add",
            "12-10 배포",
            String(number),
            ...args,
          ],
          { encoding: "utf8" },
        ).stdout,
      );
    const stepped = (number: number, first: string, second: string) =>
      deploys.add(work.id, number, {
        name: "12-10 배포",
        services: [
          { service: first, step: 1, merge_commit: "1111111" },
          { service: second, step: 2, merge_commit: "2222222" },
        ],
      });
    stepped(bot, "bot", "chat");
    stepped(ride, "ride", "gate");
    const ordered = add(
      hook,
      "--service",
      "bot:gate@5555555",
      "--why",
      "chat은 bot이 바꾼 알림 형식을 받음",
    );
    assert.equal(ordered.error, undefined);
    assert.ok(
      ordered.next.includes(
        deployOrderRequest(
          cliName,
          "12-10 배포",
          [
            { from: "bot", to: "chat" },
            { from: "ride", to: "gate" },
            { from: "gate", to: "bot" },
          ],
          "chat은 bot이 바꾼 알림 형식을 받음",
          false,
          english,
        ),
      ),
      "the AI is asked about the order in the words the deploy window sends: " +
        ordered.next,
    );
    assert.ok(
      deployOrderRequest(
        cliName,
        "$& 배포",
        [{ from: "a", to: "b" }],
        "비용 $$ 표기",
        true,
      ).includes('"$& 배포"') &&
        deployOrderRequest(
          cliName,
          "d",
          [{ from: "a", to: "b" }],
          "비용 $$ 표기",
          true,
        ).includes("비용 $$ 표기"),
      "a deploy name or reason with $ signs is quoted as written",
    );
    const loop = add(
      hook,
      "--service",
      "bot:gate@5555555",
      "--service",
      "gate:chat@6666666",
    );
    assert.equal(loop.error.code, "DEPLOY_ORDER_LOOP");
    assert.match(
      loop.error.message,
      /Where each arrow was written: bot → chat "W" #1; chat → gate "W" #3; gate → bot "W" #3\. Reason of each Work: "W" chat은 bot이 바꾼 알림 형식을 받음\. Nothing was changed\. Weigh what breaks if each arrow is not kept, and decide together which arrow to drop$/,
    );
    deploys.why(deploys.named("12-10 배포"), work.id, "");
    stepped(ride, "ride", "gate");
    assert.match(
      add(bot, "--service", "bot@1111111").next,
      /ride → gate.*jipsa deploy why/,
    );
    assert.match(
      add(bot, "--service", "bot@1111111", "--service", "chat@2222222").next,
      /ride → gate, gate → bot\./,
    );
    add(ride, "--service", "ride@3333333", "--service", "gate@4444444");
    assert.doesNotMatch(
      add(hook, "--service", "bot@5555555").next ?? "",
      /jipsa deploy why/,
    );
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("a merge written on a card shows as a deploy candidate across Works until a deploy carries that commit, and deploy add takes the commit from the card", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-deploy-candidates-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const { work } = await new Workspace(repo).dispatch("create_work", {
      title: "Work",
      brief: "b",
      references: [],
    });
    const tasks = new WorkTasks(repo),
      deploys = new MergedDeploys(repo),
      story = tasks.add(work.id, {
        title: "스토리",
        criteria: "c",
        kind: "story",
      }).number,
      child = tasks.add(work.id, {
        title: "자식",
        criteria: "c",
        story,
      }).number;
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) =>
      JSON.parse(
        spawnSync(process.execPath, [cli, db, work.id, ...args], {
          encoding: "utf8",
        }).stdout,
      );
    assert.match(
      run(
        "task",
        "note",
        String(child),
        "--pr",
        "https://github.com/x/y/pull/1",
      ).next,
      /--merged/,
    );
    const noted = run(
      "task",
      "note",
      String(child),
      "--merged",
      "api@a1b2c3d",
      "--merged",
      "web@b2c3d4e",
    );
    assert.deepEqual(noted.record.merged, [
      { service: "api", commit: "a1b2c3d" },
      { service: "web", commit: "b2c3d4e" },
    ]);
    assert.ok(
      noted.next.includes(
        `jipsa deploy add "MM-DD deploy" ${child} --service api --service web --date`,
      ),
      noted.next,
    );
    assert.equal(
      run("task", "note", String(child), "--merged", "api").error.code,
      "INVALID_INPUT",
    );
    assert.deepEqual(deploys.candidates(), [
      {
        work_id: work.id,
        work: "Work",
        number: child,
        kind: "task",
        title: "자식",
        services: [
          { service: "api", commit: "a1b2c3d" },
          { service: "web", commit: "b2c3d4e" },
        ],
      },
    ]);
    linkMergedPr(tasks, work.id, child);
    const added = run(
      "deploy",
      "add",
      "11-24 배포",
      String(child),
      "--service",
      "api",
      "--service",
      "web:api",
    );
    assert.deepEqual(
      added.services.map((s: { merge_commit: string }) => s.merge_commit),
      ["a1b2c3d", "b2c3d4e"],
    );
    assert.deepEqual(deploys.candidates(), []);
    assert.equal(run("deploy", "list").candidates.length, 0);
    assert.ok(
      run(
        "task",
        "note",
        String(child),
        "--merged",
        "api@c3d4e5f",
      ).next.includes(`jipsa deploy add "11-24 배포" ${child} --service api`),
    );
    assert.deepEqual(deploys.candidates()[0].services, [
      { service: "api", commit: "c3d4e5f" },
    ]);
    run("task", "note", String(child), "--merged", "none");
    assert.deepEqual(deploys.candidates(), []);
    const { work: other } = await new Workspace(repo).dispatch("create_work", {
        title: "Other",
        brief: "b",
        references: [],
      }),
      original = tasks.add(other.id, { title: "원래 카드", criteria: "c" });
    const merged = spawnSync(
      process.execPath,
      [
        cli,
        db,
        other.id,
        "task",
        "note",
        String(original.number),
        "--merged",
        "api@d4e5f6a",
      ],
      { encoding: "utf8" },
    );
    assert.equal(merged.status, 0, merged.stdout + merged.stderr);
    assert.equal(deploys.candidates().length, 1);
    const copy = tasks.add(work.id, { title: "복사본", criteria: "c" }).number;
    run("task", "note", String(copy), "--merged", "api@d4e5f6a");
    linkMergedPr(tasks, work.id, copy);
    run("deploy", "add", "11-24 배포", String(copy), "--service", "api");
    assert.deepEqual(
      deploys.candidates(),
      [],
      "a merge deployed through a copy in another Work no longer waits on the original card",
    );
  } finally {
    repo.close();
    removeTemp(dir);
  }
});

test("a whole deploy shows deployed only when every item is out, a rolled back item wins over a delayed one, and an empty deploy is not deployed", () => {
  const of = (...states: any[]) =>
    deployItemsState(states.map((state) => ({ state })));
  assert.equal(of(), "pending");
  assert.equal(of("deployed", "deployed"), "deployed");
  assert.equal(of("deployed", "rolled_back"), "rolled_back");
  assert.equal(of("deployed", "delayed"), "delayed");
  assert.equal(of("delayed", "rolled_back", "pending"), "rolled_back");
  assert.equal(of("delayed", "pending"), "delayed");
  assert.equal(of("pending", "pending"), "pending");
  assert.equal(of("pending", "deployed"), "partial");
  assert.equal(of("partial"), "partial");
});

test("each PR on a card carries its own state that the AI writes: open at first, then approved, closed, merged or reverted; an approved PR stays in the PR list as Approved until it is merged, a card whose PRs are all closed or reverted leaves the PR list, a merged PR counts as merged, and the left list keeps a merge only while its repository has been in a deploy; a merge without a PR link is not counted", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-pr-states-"));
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
      deploys = new MergedDeploys(repo),
      pr = (number: number) => "https://github.com/x/y/pull/" + number,
      list = () =>
        deploys.progress().map((row) => [row.number, row.state].join(" "));
    tasks.add(work, { title: "a", criteria: "c" });
    tasks.note(work, 1, { prs: [pr(1), pr(2)] });
    assert.deepEqual(tasks.read(work, 1).record.pr_states, {});
    assert.deepEqual(list(), ["1 open"]);
    assert.throws(
      () => tasks.note(work, 1, { pr_states: [[pr(9), "merged"]] }),
      /카드에 없는 PR/,
    );
    assert.throws(
      () => tasks.note(work, 1, { pr_states: [[pr(1), "done"]] }),
      /open, approved, closed, merged, reverted/,
    );
    tasks.note(work, 1, { pr_states: [[pr(1), "approved"]] });
    assert.deepEqual(list(), ["1 open"], "one PR still waits for approval");
    tasks.note(work, 1, { pr_states: [[pr(2), "approved"]] });
    assert.deepEqual(list(), ["1 approved"]);
    tasks.note(work, 1, {
      pr_states: [
        [pr(1), "open"],
        [pr(2), "open"],
      ],
    });
    assert.deepEqual(list(), ["1 open"]);
    tasks.note(work, 1, { pr_states: [[pr(1), "closed"]] });
    assert.deepEqual(tasks.read(work, 1).record.pr_states, {
      [pr(1)]: "closed",
      [pr(2)]: "open",
    });
    assert.deepEqual(list(), ["1 open"]);
    tasks.note(work, 1, { pr_states: [[pr(2), "reverted"]] });
    assert.deepEqual(list(), []);
    tasks.note(work, 1, { pr_states: [[pr(2), "merged"]] });
    assert.deepEqual(list(), []);
    assert.deepEqual(
      deploys.prStates().map((row) => [row.number, row.state].join(" ")),
      ["1 merged"],
    );
    tasks.add(work, { title: "b", criteria: "c" });
    deploys.add(work, 2, {
      name: "11-24 배포",
      services: [{ service: "y", step: 1, merge_commit: "c0ffee1" }],
    });
    assert.deepEqual(list(), ["1 merged", "2 waiting"]);
    tasks.add(work, { title: "c", criteria: "c" });
    tasks.note(work, 3, { merged: ["y@d00d123"] });
    assert.deepEqual(list(), ["1 merged", "2 waiting"]);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a card of a Story can go out by itself: it joins a deploy as its own item, waits for that deploy, and its merge is no longer left without a deploy", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-story-card-deploy-"));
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
      deploys = new MergedDeploys(repo);
    tasks.add(work, { title: "스토리", criteria: "c", kind: "story" });
    tasks.add(work, { title: "먼저 나갈 카드", criteria: "c", story: 1 });
    tasks.add(work, { title: "아직인 카드", criteria: "c", story: 1 });
    for (const number of [2, 3])
      tasks.note(work, number, {
        prs: ["https://github.com/x/y/pull/" + number],
      });
    tasks.note(work, 2, { merged: ["api@abc1234"] });
    assert.deepEqual(
      deploys.candidates().map((card) => card.number),
      [2],
    );
    deploys.add(work, 2, {
      name: "11-24 배포",
      services: [{ service: "api", step: 1, merge_commit: "abc1234" }],
    });
    assert.deepEqual(deploys.candidates(), []);
    assert.deepEqual(
      deploys
        .progress()
        .map((row: any) =>
          [
            row.number,
            row.state,
            ...(row.cards ?? []).map(
              (card: any) => "(" + card.number + " " + card.state + ")",
            ),
          ].join(" "),
        ),
      ["1 open (3 open) (2 waiting)"],
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a merged PR waits for the deploy of its repository only when its address reads as owner/repository/pull/N, the same way the card shows it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-pr-repo-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const work = (
      await new Workspace(repo).dispatch("create_work", {
        title: "One",
        brief: "b",
        references: [],
      })
    ).work.id;
    const tasks = new WorkTasks(repo),
      deploys = new MergedDeploys(repo),
      prs = [
        "https://example.com/team/acme/api/pull/1",
        "https://example.com/acme/api/pull/2",
      ];
    for (const [i, url] of prs.entries()) {
      tasks.add(work, { title: "card " + i, criteria: "c" });
      tasks.note(work, i + 1, { prs: [url], pr_states: [[url, "merged"]] });
    }
    tasks.add(work, { title: "api", criteria: "c" });
    deploys.add(work, 3, {
      name: "12-10 배포",
      services: [{ service: "api", step: 1, merge_commit: "abc1234" }],
    });
    assert.deepEqual(
      deploys
        .progress()
        .filter((row) => row.state === "merged")
        .map((row) => row.number),
      [2],
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the PR list follows a card from its PR to the end of its deploy: not merged, merged, waiting for deploy, then gone; a Story carries its cards and shows the least advanced state, and under a Story that an older version put into a deploy whole, a card waits for that deploy only once it is merged or done", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-pr-progress-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const app = new Workspace(repo);
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work.id;
    const one = await create("One"),
      held = await create("Held");
    const tasks = new WorkTasks(repo),
      deploys = new MergedDeploys(repo);
    tasks.add(one, { title: "스토리", criteria: "c", kind: "story" });
    for (const title of ["a", "b", "c", "d"])
      tasks.add(one, { title, criteria: "c" });
    tasks.add(one, { title: "안쪽", criteria: "c", story: 1 });
    tasks.add(one, { title: "안쪽 둘", criteria: "c", story: 1 });
    tasks.add(held, { title: "held", criteria: "c" });
    const pr = (work: string, number: number) =>
      tasks.note(work, number, {
        prs: ["https://github.com/x/y/pull/" + number],
      });
    for (const number of [2, 3, 4, 5, 6, 7]) pr(one, number);
    pr(held, 1);
    const list = (work = one) =>
      deploys
        .progress()
        .filter((row) => row.work_id === work)
        .map((row: any) =>
          [
            row.number,
            row.state,
            ...(row.cards ?? []).map(
              (card: any) => "(" + card.number + " " + card.state + ")",
            ),
          ].join(" "),
        );
    assert.deepEqual(
      [list(), list(held)],
      [
        ["2 open", "3 open", "4 open", "5 open", "1 open (6 open) (7 open)"],
        ["1 open"],
      ],
    );
    assert.deepEqual(
      deploys.progress().find((row) => row.work_id === one),
      {
        work_id: one,
        number: 2,
        kind: "task",
        title: "a",
        prs: ["https://github.com/x/y/pull/2"],
        state: "open",
        review: false,
      },
    );

    tasks.note(one, 2, { merged: ["api@abc1234"] });
    tasks.note(one, 7, { merged: ["api@beef123"] });
    deploys.add(one, 3, {
      name: "11-24 배포",
      services: [{ service: "web", step: 1, merge_commit: "c0ffee1" }],
    });
    repo.insert("deploy_items", {
      deploy_id: deploys.named("11-24 배포"),
      work_id: one,
      number: 1,
      services_json: JSON.stringify([
        { service: "api", step: 1, merge_commit: "beef123" },
      ]),
      state: "pending",
      updated: 0,
    });
    tasks.move(one, 4, "done", "근거", "user");
    tasks.move(one, 5, "cancelled", "안 함", "user");
    await app.dispatch("work_status", {
      work_id: held,
      status: "paused",
      version: 1,
    });
    assert.deepEqual(
      [list(), list(held)],
      [["2 merged", "3 waiting", "1 open (6 open) (7 waiting)"], []],
    );
    tasks.note(one, 6, { merged: ["web@d00d123"] });
    assert.deepEqual(list().at(-1), "1 merged (6 merged) (7 waiting)");
    tasks.note(one, 6, { merged: ["none"] });
    tasks.move(one, 6, "done", "근거", "user");
    assert.deepEqual(list().at(-1), "1 waiting (6 waiting) (7 waiting)");

    const deploy = deploys.named("11-24 배포");
    deploys.mark(deploy, [{ work_id: one, number: 3 }], "deployed");
    assert.deepEqual(list(), ["2 merged", "1 waiting (6 waiting) (7 waiting)"]);
    deploys.mark(deploy, [{ work_id: one, number: 1 }], "deployed");
    assert.deepEqual(list(), ["2 merged"]);
    deploys.add(one, 2, {
      name: "12-01 배포",
      services: [{ service: "api", step: 1, merge_commit: "abc1234" }],
    });
    assert.deepEqual(list(), ["2 waiting"]);
    const states = () =>
      deploys
        .prStates()
        .filter((row) => row.work_id === one)
        .map((row) => [row.number, row.state, row.deploy ?? ""].join(" "));
    assert.deepEqual(states(), [
      "1 out 11-24 배포",
      "2 waiting ",
      "3 out 11-24 배포",
      "6 out 11-24 배포",
      "7 out 11-24 배포",
    ]);
    deploys.markServices(deploys.named("12-01 배포"), ["api"], "deployed");
    const ids = () =>
      deploys
        .prStates()
        .filter((row) => row.work_id === one)
        .map((row) => row.deploy_id);
    assert.deepEqual(ids(), [
      deploys.named("11-24 배포"),
      deploys.named("12-01 배포"),
      deploys.named("11-24 배포"),
      deploys.named("11-24 배포"),
      deploys.named("11-24 배포"),
    ]);
    assert.deepEqual(states()[1], "2 out 12-01 배포");
    assert.equal(ids()[1], deploys.named("12-01 배포"));

    const half = tasks.add(one, { title: "e", criteria: "c" }).number;
    pr(one, half);
    tasks.note(one, half, { merged: ["api@cafe123", "web@cafe456"] });
    deploys.add(one, half, {
      name: "12-08 배포",
      services: [
        { service: "api", step: null, merge_commit: "cafe123" },
        { service: "web", step: null, merge_commit: "cafe456" },
      ],
    });
    deploys.markServices(deploys.named("12-08 배포"), ["api"], "deployed");
    deploys.close(deploys.named("12-08 배포"), { confirmed: true });
    assert.equal(states().at(-1), half + " merged ");
    deploys.reopen("12-08 배포");
    deploys.markServices(deploys.named("12-08 배포"), ["web"], "rolled_back");
    deploys.close(deploys.named("12-08 배포"), { confirmed: true });
    assert.equal(states().at(-1), half + " merged ");
    assert.deepEqual(list(), [half + " merged"]);
    assert.deepEqual(
      deploys
        .candidates()
        .filter((unit) => unit.number === half)
        .map((unit) => unit.services),
      [[{ service: "web", commit: "cafe456" }]],
    );
    const unmarked = tasks.add(one, { title: "f", criteria: "c" }).number;
    pr(one, unmarked);
    tasks.note(one, unmarked, {
      pr_states: [["https://github.com/x/y/pull/" + unmarked, "merged"]],
    });
    tasks.move(one, unmarked, "done", "근거", "user");
    deploys.add(one, unmarked, {
      name: "12-09 배포",
      services: [{ service: "api", step: null, merge_commit: "cafe789" }],
    });
    deploys.close(deploys.named("12-09 배포"), { confirmed: true });
    assert.equal(states().at(-1), unmarked + " merged ");
    for (const [state, commit] of [
      ["delayed", "cafe901"],
      ["rolled_back", "cafe902"],
    ] as const) {
      const held = tasks.add(one, { title: state, criteria: "c" }).number;
      pr(one, held);
      tasks.note(one, held, { merged: ["api@" + commit] });
      const name = "12-10 " + state;
      deploys.add(one, held, {
        name,
        services: [{ service: "api", step: null, merge_commit: commit }],
      });
      deploys.markServices(deploys.named(name), ["api"], state);
      deploys.close(deploys.named(name), { confirmed: true });
      assert.equal(states().at(-1), held + " merged ", state);
      assert.deepEqual(
        deploys
          .candidates()
          .filter((unit) => unit.number === held)
          .map((unit) => unit.services),
        [[{ service: "api", commit }]],
        state,
      );
    }
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a deploy note written on a card shows on that card's item in every deploy it joins, line by line, and an empty note removes it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-deploy-notes-"));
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
      deploys = new MergedDeploys(repo),
      notes = () =>
        deploys
          .all()
          .flatMap((deploy: any) => deploy.items)
          .map((item: any) => item.deploy_note);
    tasks.add(work, { title: "a", criteria: "c" });
    deploys.add(work, 1, {
      name: "11-24 배포",
      services: [{ service: "api", step: 1, merge_commit: "c0ffee1" }],
    });
    assert.deepEqual(notes(), [""]);
    tasks.note(work, 1, {
      deploy_note: ["DB migration 먼저 (#7)", "18시 이후에 배포"],
    });
    assert.equal(
      tasks.read(work, 1).record.deploy_note,
      "DB migration 먼저 (#7)\n18시 이후에 배포",
    );
    assert.deepEqual(notes(), ["DB migration 먼저 (#7)\n18시 이후에 배포"]);
    tasks.note(work, 1, { deploy_note: [""] });
    assert.deepEqual(notes(), [""]);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a review card shows apart as a review, as Open until every PR on it is approved, stays listed whatever happens to the PRs, never becomes a deploy candidate, and leaves only when the card is closed", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-review-prs-"));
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
      deploys = new MergedDeploys(repo),
      pr = (number: number) => "https://github.com/x/y/pull/" + number,
      list = () =>
        deploys
          .progress()
          .map((row: any) =>
            [row.number, row.state, row.review ? "review" : "mine"].join(" "),
          );
    tasks.add(work, { title: "내 일", criteria: "c" });
    tasks.add(work, { title: "남의 PR 보기", criteria: "c", type: "review" });
    tasks.note(work, 1, { prs: [pr(1)] });
    tasks.note(work, 2, { prs: [pr(2), pr(3)] });
    deploys.add(work, 1, {
      name: "11-24 배포",
      services: [{ service: "y", step: 1, merge_commit: "c0ffee1" }],
    });
    tasks.note(work, 1, { pr_states: [[pr(1), "merged"]] });
    assert.deepEqual(list(), ["2 open review", "1 waiting mine"]);
    tasks.note(work, 2, { pr_states: [[pr(2), "approved"]] });
    assert.deepEqual(list(), ["2 open review", "1 waiting mine"]);
    tasks.note(work, 2, { pr_states: [[pr(3), "approved"]] });
    assert.deepEqual(list(), ["2 approved review", "1 waiting mine"]);
    tasks.note(work, 2, {
      pr_states: [
        [pr(2), "merged"],
        [pr(3), "closed"],
      ],
      merged: ["y@d00d123"],
    });
    assert.deepEqual(
      list(),
      ["2 merged review", "1 waiting mine"],
      "the author merging or closing the PRs does not take the review off the list",
    );
    assert.deepEqual(
      deploys.candidates().map((card: any) => card.number),
      [],
      "someone else's merge is not mine to deploy",
    );
    for (const state of ["closed", "reverted"]) {
      tasks.note(work, 2, {
        pr_states: [
          [pr(2), state],
          [pr(3), state],
        ],
      });
      assert.equal(
        deploys.prStates().find((row) => row.number === 2)?.state,
        state,
      );
      assert.ok(list().includes("2 " + state + " review"));
    }
    tasks.move(work, 2, "done", "approve를 주고 끝냄", "user");
    assert.deepEqual(list(), ["1 waiting mine"]);
    assert.deepEqual(
      deploys.prStates().map((row: any) => [row.number, row.state].join(" ")),
      ["1 waiting"],
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a merge follows the same service and commit through another Work's copy in both PR status and candidates", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-merge-copy-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  try {
    const ws = new Workspace(repo),
      tasks = new WorkTasks(repo),
      deploys = new MergedDeploys(repo);
    const make = async (title: string, merge: string) => {
      const { work } = await ws.dispatch("create_work", {
        title,
        brief: "b",
        references: [],
      });
      const card = tasks.add(work.id, { title, criteria: "c" }),
        url = "https://github.com/acme/api/pull/7";
      tasks.note(work.id, card.number, {
        prs: [url],
        pr_states: [[url, "merged"]],
        merged: [merge],
      });
      return work.id;
    };
    const original = await make("original", "api@abc1234"),
      copy = await make("copy", "api@abc1234"),
      other = await make("different commit", "api@abc1235"),
      web = await make("different service", "web@abc1234");
    const name = "week one",
      state = (id: string) =>
        deploys.prStates().find((row) => row.work_id === id)!;
    deploys.add(copy, 1, {
      name,
      services: [{ service: "api", step: 1, merge_commit: "abc1234" }],
    });
    const id = deploys.named(name);
    assert.equal(state(original).state, "waiting");
    assert.equal(state(original).deploy_id, id);
    assert.equal(state(other).state, "merged");
    assert.equal(state(web).state, "merged");
    assert.deepEqual(
      new Set(deploys.candidates().map((row) => row.work_id)),
      new Set([other, web]),
    );
    deploys.markServices(id, ["api"], "deployed");
    deploys.close(id);
    for (const work of [original, copy]) {
      assert.equal(state(work).state, "out");
      assert.equal(state(work).deploy_id, id);
      assert.ok(!deploys.progress().some((row) => row.work_id === work));
    }
    deploys.add(original, 1, {
      name: "week two",
      services: [{ service: "api", step: 1, merge_commit: "abc1234" }],
    });
    const second = deploys.named("week two");
    assert.equal(state(original).deploy_id, second);
    assert.equal(state(copy).deploy_id, id);
    assert.equal(state(copy).state, "out");
    deploys.markServices(second, ["api"], "deployed");
    deploys.close(second);
    assert.equal(state(copy).deploy_id, id);
    assert.equal(state(original).deploy_id, second);
    tasks.note(original, 1, { merged: ["api@abc1235"] });
    assert.equal(state(original).state, "merged");
    assert.ok(deploys.candidates().some((row) => row.work_id === original));
  } finally {
    repo.close();
    removeTemp(dir);
  }
});
