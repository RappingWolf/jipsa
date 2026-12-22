import { documentSendModes } from "../../packages/documents";
import { english, webProtocols } from "../../packages/contracts";
import { terminalLinkTarget } from "../../apps/desktop/main/links";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync, spawnSync } from "node:child_process";
import { removeTemp } from "./temp";
import { SqliteRepository } from "../../packages/persistence";
import {
  DocumentList,
  DocumentStatus,
  Workspace,
  WorkDocuments,
  WorkTasks,
  WorkingCopies,
  sendDocument,
} from "../../packages/application";

test("a document sent to another Work arrives as a copy of its latest version or moves with its versions, status and notes, leaves a mark behind, and turns card references into links", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-send-"));
  const db = join(dir, "work.db");
  const repo = new SqliteRepository(db);
  try {
    const app = new Workspace(repo);
    const create = async (title: string) =>
      (await app.dispatch("create_work", { title, brief: "b", references: [] }))
        .work.id;
    const here = await create("여기"),
      there = await create("저기");
    const docs = new WorkDocuments(repo),
      tasks = new WorkTasks(repo),
      progress = new DocumentStatus(repo),
      list = new DocumentList(repo);
    const file = join(dir, "plan.md");
    writeFileSync(file, "# v1");
    const plan = docs.register(here, "plan", file).document_id;
    writeFileSync(file, "# v2");
    docs.register(here, "plan", file);
    docs.setPurpose(here, plan, "무엇을 할지");
    docs.tag(here, plan, "기획", true);
    docs.moveToFolder(here, plan, "기획 폴더");
    docs.saveNote(here, plan, 2, "범위를 줄여 주세요");
    progress.record(here, plan, 2, "review", "검토 중", 0, "user");
    const card = tasks.add(here, { title: "기획 카드", criteria: "c" }).number;
    tasks.note(here, card, { docs: [plan] });

    const copy = sendDocument(repo, here, plan, there, "copy");
    assert.equal(copy.mode, "copy");
    assert.equal(copy.version, 1);
    assert.notEqual(copy.document_id, plan);
    const arrived = docs.list(there)[0];
    assert.deepEqual(
      [arrived.name, arrived.purpose, arrived.tags, arrived.folder ?? null],
      ["plan.md", "무엇을 할지", ["기획"], null],
    );
    assert.equal(docs.read(there, copy.document_id).content, "# v2");
    assert.deepEqual(
      list
        .forWork(there)
        .documents.find((d) => d.document_id === copy.document_id)?.from,
      {
        kind: "copy",
        work_id: here,
        work: "여기",
        document_id: plan,
        version: 2,
      },
    );
    assert.deepEqual(
      list.forWork(here).documents.find((d) => d.document_id === plan)?.sent,
      [{ work_id: there, work: "저기", document_id: copy.document_id }],
    );
    assert.equal(docs.list(here).length, 2);

    assert.throws(() => sendDocument(repo, here, plan, here, "copy"));
    assert.throws(
      () => sendDocument(repo, here, plan, there, "keep"),
      (e: Error) =>
        english(e.message) ===
        "--as must be " + Object.keys(documentSendModes).join(" or "),
    );
    assert.throws(
      () => sendDocument(repo, here, "missing", there, "copy"),
      (e: any) => e.code === "DOCUMENT_NOT_FOUND",
    );

    const moved = sendDocument(repo, here, plan, there, "move");
    assert.deepEqual([moved.mode, moved.document_id], ["move", plan]);
    assert.equal(docs.list(here).length, 0);
    assert.deepEqual(
      docs
        .list(there)
        .filter((d) => d.document_id === plan)
        .map((d) => [d.version, d.purpose, d.tags, d.folder ?? null]),
      [
        [2, "무엇을 할지", ["기획"], null],
        [1, "무엇을 할지", ["기획"], null],
      ],
    );
    assert.equal(docs.notes(there, plan).length, 1);
    assert.equal(progress.list(there, plan)[0].status, "review");
    assert.equal(docs.locate(plan), there);
    assert.deepEqual(
      list.forWork(there).documents.find((d) => d.document_id === plan)?.from,
      {
        kind: "move",
        work_id: here,
        work: "여기",
        document_id: plan,
        version: 2,
      },
    );
    assert.deepEqual(
      list.forWork(here).moved.map(({ sent_at, ...row }) => row),
      [{ document_id: plan, name: "plan.md", work_id: there, work: "저기" }],
    );
    assert.deepEqual(tasks.read(here, card).record.refs, [
      { kind: "link", value: "jipsa://doc/" + plan, title: "저기 · plan.md" },
    ]);
    const edited = tasks.edit(here, card, tasks.read(here, card).version, {
      refs: [
        { kind: "link", value: "jipsa://doc/" + plan, title: "옮긴 계획" },
      ],
    } as never);
    assert.equal(edited.record.refs[0].title, "옮긴 계획");
    const notePath = join(dir, "note.md");
    writeFileSync(notePath, "# note");
    const note = docs.register(here, "review", notePath).document_id;
    for (const protocol of webProtocols) {
      const link = protocol + "//example.test/plan";
      const { refs } = docs.setRefs(here, note, [
        { kind: "link", value: link, title: "계획" },
      ]);
      assert.deepEqual(terminalLinkTarget(refs[0].value), { url: link });
    }
    docs.setRefs(here, note, [{ kind: "doc", value: plan, title: "" }]);
    assert.deepEqual(
      list.forWork(here).documents.find((d) => d.document_id === note)?.refs,
      [{ kind: "doc", value: plan, title: "", name: "plan.md" }],
    );

    const copies = new WorkingCopies(repo, join(dir, "copies")),
      movedCopy = copies.checkout(docs.read(there, plan)).working_copy,
      sentCopy = copies.checkout(
        docs.read(there, copy.document_id),
      ).working_copy;
    assert.notEqual(movedCopy, sentCopy);
    assert.deepEqual(
      [basename(movedCopy), basename(sentCopy)],
      ["plan.md", "plan.md"],
    );
    writeFileSync(file, "# goal");
    const goal = docs.register(here, "goal", file).document_id;
    for (const mode of Object.keys(documentSendModes))
      assert.throws(
        () => sendDocument(repo, here, goal, there, mode),
        /목표 문서는 다른 업무로 보낼 수 없습니다/,
      );
    assert.equal(docs.list(there).filter((d) => d.kind === "goal").length, 0);

    const spec = join(dir, "spec.md");
    writeFileSync(spec, "# spec");
    const specId = docs.register(here, "spec", spec).document_id;
    const cli = join(__dirname, "../../apps/cli/index.js");
    const run = (...args: string[]) =>
      spawnSync(process.execPath, [cli, db, here, ...args], {
        encoding: "utf8",
      });
    const sent = JSON.parse(run("send", specId, "저기").stdout);
    assert.deepEqual(
      [sent.mode, sent.work_id, sent.version],
      ["copy", there, 1],
    );
    assert.notEqual(run("send", specId, "없는 업무").status, 0);
    assert.equal(
      JSON.parse(run("send", specId, there, "--as", "move").stdout).document_id,
      specId,
    );
    assert.match(
      execFileSync(process.execPath, [cli, db, here, "send", "--help"], {
        encoding: "utf8",
      }),
      /send DOCUMENT_ID WORK[\s\S]*--as/,
    );
  } finally {
    repo.close();
    removeTemp(dir);
  }
});
