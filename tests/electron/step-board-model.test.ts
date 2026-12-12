import { test } from "node:test";
import assert from "node:assert/strict";
import { loadRendererModule } from "./renderer-module";

const stepBoardModel = (listing = { sessions: [] as object[] }) =>
  loadRendererModule("step-board/model.js", {
    "../common.js": {
      $: () => ({ dataset: {} }),
      exposeToScripts: () => {},
      listing,
    },
    "../i18n.js": { languageText: (ko: string) => ko, uiLanguage: "ko" },
    "../time.js": {},
  });

test("a failed step of any kind is shown as failed on the step board, not only a failed command", () => {
  const model = stepBoardModel();
  for (const kind of ["command", "edit", "read", "search", "web", "other"]) {
    const step = (ok: boolean) => ({
      id: kind,
      kind,
      title: "src/app.ts",
      path: "src/app.ts",
      started: 1,
      ended: 2,
      ok,
    });
    assert.notEqual(
      model.stepBoardSentence(step(false), false),
      model.stepBoardSentence(step(true), false),
      kind,
    );
    assert.notEqual(
      model.stepBoardIcon(step(false), false),
      model.stepBoardIcon(step(true), false),
      kind,
    );
  }
});

test("a turn left unanswered before the conversation was reopened is stopped, not in progress, when the activity package says the conversation waits", () => {
  const model = stepBoardModel({
    sessions: [{ id: "s", runtime: "running" }],
  });
  const turn = { asked: 10, answered: null, steps: [] };
  Object.assign(model.stepBoardState, {
    session: "s",
    boards: [turn],
    state: "waiting",
  });
  assert.equal(model.stepBoardStatus(turn), "stopped");
  model.stepBoardState.state = "working";
  assert.equal(model.stepBoardStatus(turn), "live");
});
