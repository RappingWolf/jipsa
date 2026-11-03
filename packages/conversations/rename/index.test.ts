import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renameConversation, type RenameConversationRequest } from "..";
import { Workspace } from "../../application";
import { SqliteRepository } from "../../persistence";

const conversation = { id: "session", version: 3, title: "이전 이름" };
const request: RenameConversationRequest = {
  session: "session",
  session_version: 3,
  title: "  새 이름  ",
};

test("rename validates the conversation revision and trimmed title without changing the source", () => {
  assert.deepEqual(renameConversation(conversation, request, 100), {
    title: "새 이름",
    version: 4,
    updated_at: 100,
  });
  assert.equal(conversation.title, "이전 이름");
  assert.equal(conversation.version, 3);
  assert.throws(
    () =>
      renameConversation(conversation, { ...request, session_version: 2 }, 100),
    /대화가 변경/,
  );
  for (const title of ["  ", "가".repeat(121)])
    assert.throws(() =>
      renameConversation(conversation, { ...request, title }, 100),
    );
  assert.equal(
    renameConversation(
      conversation,
      { ...request, title: "가".repeat(120) },
      100,
    ).title.length,
    120,
  );
});

test("a new conversation starts with a trimmed name of at most 120 characters, or without one", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-new-name-"));
  const repo = new SqliteRepository(join(dir, "work.db"));
  t.after(() => {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const app = new Workspace(repo);
  const start = (title?: string) =>
    app.dispatch("session", { agent: "claude", cwd: dir, title });
  assert.equal(
    (await start("  PROJ-195 배포  ")).session.title,
    "PROJ-195 배포",
  );
  assert.equal((await start()).session.title, null);
  await assert.rejects(start("가".repeat(121)), /120자/);
});

test("renaming persists across reopening SQLite and leaves other sessions unchanged", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-rename-"));
  let repo = new SqliteRepository(join(dir, "work.db"));
  t.after(() => {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  });
  let app = new Workspace(repo);
  const a = (await app.dispatch("session", { agent: "codex", cwd: dir }))
    .session;
  const b = (await app.dispatch("session", { agent: "claude", cwd: dir }))
    .session;
  const version = a.version;
  const result = await app.dispatch("rename_session", {
    session: a.id,
    session_version: version,
    title: "  대화 새 이름  ",
  });
  assert.equal(result.session.title, "대화 새 이름");
  assert.equal(result.session.version, version + 1);
  assert.deepEqual(app.session(b.id), b);
  await assert.rejects(
    app.dispatch("rename_session", {
      session: a.id,
      session_version: version,
      title: "오래된 요청",
    }),
    /대화가 변경/,
  );
  await assert.rejects(
    app.dispatch("rename_session", {
      session: a.id,
      session_version: version + 1,
      title: " ",
    }),
  );
  assert.equal(app.session(a.id).version, version + 1);
  repo.close();
  repo = new SqliteRepository(join(dir, "work.db"));
  app = new Workspace(repo);
  assert.equal(app.session(a.id).title, "대화 새 이름");
  assert.equal(app.session(a.id).work_id, null);
});
