import { test } from "node:test";
import assert from "node:assert/strict";
import { CloseCoordinator } from "../../apps/desktop/main/close";
test("close cancel preserves sessions, concurrent requests coalesce, confirm stops once", async () => {
  let count = 2,
    stops = 0,
    prompts = 0,
    answer: (v: boolean) => void = () => {};
  const close = new CloseCoordinator(
    () => count,
    () => {
      prompts++;
      return new Promise((resolve) => (answer = resolve));
    },
    async () => {
      stops++;
      count = 0;
    },
  );
  const a = close.request(),
    b = close.request();
  assert.equal(prompts, 1);
  answer(false);
  assert.equal(await a, false);
  assert.equal(await b, false);
  assert.equal(stops, 0);
  assert.equal(count, 2);
  const c = close.request();
  answer(true);
  assert.equal(await c, true);
  assert.equal(stops, 1);
  const empty = new CloseCoordinator(
    () => 0,
    async () => {
      throw Error("should not prompt");
    },
    async () => {},
  );
  assert.equal(await empty.request(), true);
});
test("shutdown stops every terminal even when one stop fails, then reports the failure", async () => {
  const { AgentRuntime } = require("../../apps/desktop/main/runtime");
  const runtime = new AgentRuntime({}),
    stopped: string[] = [],
    entry = (id: string, fails: boolean) => ({
      id,
      session: id,
      lastUsed: 0,
      savedUse: 0,
      terminal: {
        stop: async () => {
          if (fails) throw new Error("stop failed: " + id);
          await new Promise((resolve) => setTimeout(resolve, 20));
          stopped.push(id);
        },
      },
    });
  runtime.terminals.set("a", entry("a", true));
  runtime.terminals.set("b", entry("b", false));
  await assert.rejects(runtime.shutdown(), /stop failed: a/);
  assert.deepEqual(stopped, ["b"]);
});
