import { test } from "node:test";
import assert from "node:assert/strict";
import * as conversations from "../../packages/conversations/shared";
import { loadRendererModule } from "./renderer-module";

type Session = { id: string; version: number; title: string };
type Request = { action: string; data: Record<string, unknown> };
const { mountConversationRename } = loadRendererModule(
  "conversations/rename/index.mjs",
  {
    "../../tasks/typing.mjs": loadRendererModule("tasks/typing.mjs", {}),
    "../../packages/conversations/shared.js": conversations,
  },
);

function fixture() {
  const handlers: Record<string, () => void> = {};
  const view: any = {
    open: {},
    cancel: {},
    form: {},
    title: { value: "", focus() {} },
    dialog: {
      open: false,
      showModal() {
        this.open = true;
      },
      close() {
        this.open = false;
        handlers.close();
      },
      addEventListener(event: string, handler: () => void) {
        handlers[event] = handler;
      },
    },
  };
  let selected: Session = { id: "a", version: 3, title: "원래 이름" };
  const requests: Request[] = [],
    errors: Error[] = [];
  let changes = 0;
  let reject = false,
    stored: Session = { id: "a", version: 3, title: "원래 이름" };
  mountConversationRename({
    view,
    current: () => selected,
    latest: async (id: string) => (id === stored.id ? stored : undefined),
    request: async (action: string, data: Record<string, unknown>) => {
      requests.push({ action, data: { ...data } });
      if (reject) throw Error("대화가 변경되었습니다");
      if (data.session === stored.id && data.session_version !== stored.version)
        throw Object.assign(Error("대화가 변경되었습니다"), {
          code: "CONFLICT",
        });
    },
    changed: async () => {
      changes++;
    },
    error: (error: Error) => errors.push(error),
  });
  return {
    view,
    requests,
    errors,
    select: (session: Session) => {
      selected = session;
    },
    reject: () => {
      reject = true;
    },
    store: (session: Session) => {
      stored = session;
    },
    fireClose: () => handlers.close(),
    changes: () => changes,
    submit: () => view.form.onsubmit({ preventDefault() {} }),
  };
}

test("a close event from the previous edit cannot discard a reopened conversation rename", async () => {
  const f = fixture();
  f.view.open.onclick();
  f.view.cancel.onclick();
  f.view.open.onclick();
  f.view.title.value = "다시 연 이름";
  f.fireClose();
  await f.submit();
  assert.equal(f.requests[0]?.data.title, "다시 연 이름");
  assert.equal(f.changes(), 1);
});
test("a late save or conflict cannot close or overwrite another conversation rename", async () => {
  for (const conflict of [false, true]) {
    const f = fixture();
    f.view.open.onclick();
    if (conflict) f.store({ id: "a", version: 4, title: "바뀐 이름" });
    const first = f.submit();
    f.view.cancel.onclick();
    f.select({ id: "b", version: 1, title: "다른 대화" });
    f.view.open.onclick();
    f.view.title.value = "아직 쓰는 중";
    await first;
    assert.equal(f.view.dialog.open, true);
    assert.equal(f.view.title.value, "아직 쓰는 중");
    assert.equal(f.errors.length, 0);
    assert.equal(f.changes(), conflict ? 0 : 1);
    await f.submit();
    assert.equal(f.requests.at(-1)?.data.session, "b");
    assert.equal(f.requests.at(-1)?.data.session_version, 1);
  }
});
test("rename targets the dialog snapshot even if the selected conversation changes", async () => {
  const f = fixture();
  f.view.open.onclick();
  assert.equal(f.view.title.value, "원래 이름");
  f.select({ id: "b", version: 9, title: "다른 대화" });
  f.view.title.value = "새 이름";
  await f.submit();
  assert.deepEqual(f.requests, [
    {
      action: "rename_session",
      data: {
        session: "a",
        session_version: 3,
        title: "새 이름",
      },
    },
  ]);
  assert.equal(f.view.dialog.open, false);
  assert.equal(f.changes(), 1);
});

test("cancel forgets the target; reopening reads the new conversation and revision", async () => {
  const f = fixture();
  f.view.open.onclick();
  f.view.cancel.onclick();
  await f.submit();
  assert.equal(f.requests.length, 0);
  f.select({ id: "b", version: 9, title: "다른 대화" });
  f.view.open.onclick();
  await f.submit();
  assert.equal(f.requests[0].data.session, "b");
  assert.equal(f.requests[0].data.session_version, 9);
});

test("failed rename keeps the dialog and draft without reporting a successful refresh", async () => {
  const f = fixture();
  f.view.open.onclick();
  f.view.title.value = "입력 유지";
  f.reject();
  await f.submit();
  assert.equal(f.view.dialog.open, true);
  assert.equal(f.view.title.value, "입력 유지");
  assert.equal(f.errors.length, 1);
  assert.equal(f.changes(), 0);
});

test("after the AI renamed the conversation, one refusal shows its new name with the typed name and the next save goes through", async () => {
  const f = fixture();
  f.view.open.onclick();
  f.view.title.value = "내가 친 이름";
  f.store({ id: "a", version: 4, title: "AI가 바꾼 이름" });
  await f.submit();
  assert.equal(f.view.dialog.open, true);
  assert.equal(f.view.title.value, "AI가 바꾼 이름 내가 친 이름");
  f.view.title.value = "AI가 바꾼 이름 덧붙임";
  f.store({ id: "a", version: 5, title: "AI가 또 바꾼 이름" });
  await f.submit();
  assert.equal(f.view.title.value, "AI가 또 바꾼 이름 덧붙임");
  assert.equal(
    f.errors[0]?.message,
    conversations.conversationRenamedMeanwhile,
  );
  f.view.title.value = "고친 이름";
  await f.submit();
  assert.equal(f.view.dialog.open, false);
  assert.deepEqual(f.requests.at(-1)!.data, {
    session: "a",
    session_version: 5,
    title: "고친 이름",
  });
  assert.equal(f.errors.length, 2);
});

test("when only something else of the conversation changed, the typed name is saved without a refusal", async () => {
  const f = fixture();
  f.view.open.onclick();
  f.view.title.value = "내가 친 이름";
  f.store({ id: "a", version: 5, title: "원래 이름" });
  await f.submit();
  assert.equal(f.view.dialog.open, false);
  assert.equal(f.errors.length, 0);
  assert.deepEqual(f.requests.at(-1)!.data, {
    session: "a",
    session_version: 5,
    title: "내가 친 이름",
  });
});
