import { test } from "node:test";
import assert from "node:assert/strict";
import { loadRendererModule } from "./renderer-module";
import { placeMove } from "../../packages/contracts/shared";
import * as documentsShared from "../../packages/documents/shared";
function fixture() {
  const store = new Map<string, string>();
  const api = loadRendererModule(
    "navigation.js",
    {
      "./common.js": { exposeToScripts: () => {} },
      "./i18n.js": { t: (s: string) => s },
      "./workspace.js": {},
    },
    {
      localStorage: {
        getItem: (k: string) => store.get(k),
        setItem: (k: string, v: string) => store.set(k, v),
      },
    },
  );
  return { api, store };
}
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));
test("saved order survives reload, appends new items and rejects foreign or identical drop targets", () => {
  const { api, store } = fixture();
  store.set("works", '["b","a","b",null,7]');
  const items = [{ id: "a" }, { id: "c" }, { id: "b" }, { id: "d" }];
  assert.deepEqual(
    plain(api.navigationOrder(items, "works")).map((v: any) => v.id),
    ["b", "a", "c", "d"],
  );
  assert.equal(
    api.navigationSaveOrder("works", ["b", "a", "c", "d"], "b", "d", true),
    true,
  );
  assert.deepEqual(
    plain(api.navigationOrder(items, "works")).map((v: any) => v.id),
    ["a", "c", "d", "b"],
  );
  const before = store.get("works");
  for (const [source, target] of [
    ["foreign", "a"],
    ["a", "foreign"],
    ["a", "a"],
  ])
    assert.equal(
      api.navigationSaveOrder("works", ["a", "b"], source, target, false),
      false,
    );
  assert.equal(store.get("works"), before);
  store.set("works", "{bad");
  assert.deepEqual(plain(api.navigationOrder(items, "works")), items);
  store.set("works", "{}");
  assert.deepEqual(plain(api.navigationStored("works")), []);
});
test("session order stays fixed across activity, last-use and mark changes; new sessions append", () => {
  const { api, store } = fixture();
  const sessions = [
    { id: "a", work_id: "w", runtime: "exited" },
    { id: "b", work_id: "w", runtime: "running" },
  ];
  assert.deepEqual(
    plain(api.orderedSessions(sessions)).map((s: any) => s.id),
    ["a", "b"],
  );
  const changed = [
    { ...sessions[1], last_used_at: 999, activity: { state: "waiting" } },
    { ...sessions[0], runtime: "running", mark: "unneeded" },
  ];
  assert.deepEqual(
    plain(api.orderedSessions(changed)).map((s: any) => s.id),
    ["a", "b"],
  );
  assert.deepEqual(
    plain(api.orderedSessions([{ id: "c", work_id: "w" }, ...changed])).map(
      (s: any) => s.id,
    ),
    ["a", "b", "c"],
  );
  store.set("jipsa.sessions.order.other.visible", '["b","a"]');
  assert.deepEqual(
    plain(api.orderedSessions(changed)).map((s: any) => s.id),
    ["a", "b"],
  );
  const unlinked = [
    { id: "u", runtime: "exited" },
    { id: "v", runtime: "running" },
  ];
  api.orderedSessions(unlinked);
  assert.deepEqual(
    plain(
      api.orderedSessions([
        { ...unlinked[1], runtime: "exited" },
        { ...unlinked[0], runtime: "running" },
      ]),
    ).map((s: any) => s.id),
    ["u", "v"],
  );
});
test("document updates and source recency never reorder a persisted list", () => {
  const { api } = fixture();
  const items = [
    { id: "a", version: 1 },
    { id: "b", version: 1 },
  ];
  api.navigationOrder(items, "docs");
  assert.deepEqual(
    plain(
      api.navigationOrder(
        [
          { id: "b", version: 2 },
          { id: "a", version: 1 },
        ],
        "docs",
      ),
    ).map((d: any) => d.id),
    ["a", "b"],
  );
});
test("a document state never inherits an earlier version's status", () => {
  const api = loadRendererModule("documents/status.js", {
    "../common.js": { exposeToScripts: () => {} },
    "../i18n.js": { t: (s: string) => s },
    "../packages/documents/shared.js": documentsShared,
    "./index.js": {},
    "../time.js": {},
  });
  const old = {
    work_id: "w",
    document_id: "a",
    kind: "spec",
    version: 1,
    progress: [{ status: "ready" }],
  };
  const current = { ...old, version: 2, progress: [] };
  const versions = [old, current];
  assert.equal(
    api.documentState(current, versions).status,
    documentsShared.documentUnrecorded,
  );
  assert.equal(api.documentState(current, versions).label, "재확인 필요");
  assert.equal(api.documentState(old, versions).status, "ready");
  assert.equal(api.latestDocuments(versions)[0].version, 2);
});
test("back and forward keys move between places, but not while typing in a field of the page or of a document", () => {
  const page = { closest: () => null },
    field = { closest: (s: string) => (s === ".xterm" ? null : field) },
    terminal = { closest: () => terminal },
    key = (target: object, mac: boolean, press: object, moved = false) =>
      placeMove({ target, ...press } as unknown as KeyboardEvent, mac, moved);
  assert.equal(key(page, true, { metaKey: true, key: "[" }), -1);
  assert.equal(key(page, true, { metaKey: true, key: "]" }), 1);
  assert.equal(key(field, true, { metaKey: true, key: "[" }), 0);
  assert.equal(key(terminal, true, { metaKey: true, key: "[" }), -1);
  assert.equal(key(page, false, { altKey: true, key: "ArrowLeft" }), -1);
  assert.equal(key(page, false, { altKey: true, key: "ArrowRight" }), 1);
  assert.equal(key(field, false, { altKey: true, key: "ArrowLeft" }), 0);
  assert.equal(key(terminal, false, { altKey: true, key: "ArrowLeft" }), 0);
  assert.equal(
    key(terminal, false, { altKey: true, key: "ArrowLeft" }, true),
    -1,
  );
  assert.equal(key(page, false, { key: "ArrowLeft" }), 0);
});
