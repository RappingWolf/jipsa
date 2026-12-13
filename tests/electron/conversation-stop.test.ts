import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { agents } from "../../packages/agents/shared";
import { english } from "../../packages/contracts";
const { mountConversationStop } = require(
  join(__dirname, "../../apps/desktop/renderer/conversations/stop/index.mjs"),
);

test("the stop button and conversation menus ask once, use the selected terminal and report the same exit instruction", async () => {
  const view = {
    stop: {} as HTMLButtonElement,
    forceStop: {} as HTMLButtonElement,
    status: { textContent: "" },
  };
  const inputs: string[] = [],
    questions: string[] = [],
    notices: string[] = [];
  let confirmed = false,
    refreshes = 0;
  const active = { id: "s", terminal_id: "first", agent: "codex" };
  const end = mountConversationStop({
    view,
    current: () => active,
    ask: async (text: string) => {
      questions.push(text);
      return confirmed;
    },
    notify: ({ id }: { id: string }, message: string) =>
      notices.push(id + " " + message),
    rpc: async (action: string, data: { terminal_id: string; text: string }) =>
      inputs.push([action, data.terminal_id, data.text].join(":")),
    t: english,
    refresh: async () => {
      refreshes++;
    },
    error: (e: Error) => {
      throw e;
    },
  });
  const click = () => view.stop.onclick!({} as PointerEvent);
  await click();
  assert.deepEqual(inputs, []);
  assert.equal(refreshes, 0);
  confirmed = true;
  await click();
  assert.equal(questions.length, 2);
  assert.ok(view.status.textContent.includes(agents.codex.exit));
  assert.deepEqual(inputs, [
    "input:first:\x15" + agents.codex.exit,
    "input:first:\r",
  ]);
  for (const [agent, { exit }] of Object.entries(agents)) {
    await end({ id: agent, agent, terminal_id: agent + "-term" });
    assert.deepEqual(inputs.slice(-2), [
      "input:" + agent + "-term:\x15" + exit,
      "input:" + agent + "-term:\r",
    ]);
    assert.ok(
      notices.at(-1)?.startsWith(agent + " Sent " + exit),
      notices.at(-1),
    );
  }
  assert.equal(refreshes, 1 + Object.keys(agents).length);
  assert.equal(questions.length, refreshes + 1);
});
