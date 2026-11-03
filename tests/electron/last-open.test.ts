import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LastOpen } from "../../apps/desktop/main/last-open";
function setup(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const dir = mkdtempSync(join(tmpdir(), "jipsa-last-open-")),
    path = join(dir, "last-open.json"),
    state = { running: [] as string[] };
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return {
    path,
    state,
    lastOpen: new LastOpen(path, () => state.running, 10000),
    saved: () => JSON.parse(readFileSync(path, "utf8")),
  };
}
test("a conversation that starts running is written to the file at once", (t) => {
  const { state, lastOpen, saved } = setup(t);
  state.running = ["conversation-a"];
  lastOpen.sync();
  assert.deepEqual(saved(), ["conversation-a"]);
});
test("a conversation that stops stays in the file for 10 seconds and is gone after", (t) => {
  const { state, lastOpen, saved } = setup(t);
  state.running = ["conversation-a", "conversation-b"];
  lastOpen.sync();
  state.running = ["conversation-b"];
  lastOpen.sync();
  t.mock.timers.tick(9999);
  assert.deepEqual(saved(), ["conversation-a", "conversation-b"]);
  t.mock.timers.tick(1);
  assert.deepEqual(saved(), ["conversation-b"]);
});
test("conversations that all die just before the app quits are listed at the next start", (t) => {
  const { path, state, lastOpen, saved } = setup(t);
  state.running = ["conversation-a", "conversation-b"];
  lastOpen.sync();
  state.running = [];
  lastOpen.sync();
  t.mock.timers.tick(5000);
  lastOpen.close();
  lastOpen.sync();
  t.mock.timers.tick(60000);
  assert.deepEqual(saved(), ["conversation-a", "conversation-b"]);
  assert.deepEqual(new LastOpen(path, () => [], 10000).atStart, [
    "conversation-a",
    "conversation-b",
  ]);
});
test("the list from last time stays in the file until a conversation runs, and then only what ran this time is kept", (t) => {
  const { path, state, saved } = setup(t);
  writeFileSync(path, JSON.stringify(["conversation-a", "conversation-b"]));
  const lastOpen = new LastOpen(path, () => state.running, 10000);
  assert.deepEqual(lastOpen.atStart, ["conversation-a", "conversation-b"]);
  lastOpen.sync();
  t.mock.timers.tick(60000);
  assert.deepEqual(saved(), ["conversation-a", "conversation-b"]);
  state.running = ["conversation-b"];
  lastOpen.sync();
  assert.deepEqual(saved(), ["conversation-b"]);
});
test("a conversation that stops and runs again within 10 seconds stays in the file", (t) => {
  const { state, lastOpen, saved } = setup(t);
  state.running = ["conversation-a"];
  lastOpen.sync();
  state.running = [];
  lastOpen.sync();
  t.mock.timers.tick(5000);
  state.running = ["conversation-a"];
  lastOpen.sync();
  t.mock.timers.tick(60000);
  assert.deepEqual(saved(), ["conversation-a"]);
});
test("forgetting the list from last time empties the file, so the next start lists nothing", (t) => {
  const { path, state, saved } = setup(t);
  writeFileSync(path, JSON.stringify(["conversation-a", "conversation-b"]));
  const lastOpen = new LastOpen(path, () => state.running, 10000);
  lastOpen.sync();
  lastOpen.forget();
  assert.deepEqual(lastOpen.atStart, []);
  assert.deepEqual(saved(), []);
  assert.deepEqual(new LastOpen(path, () => [], 10000).atStart, []);
});
