import { test } from "node:test";
import assert from "node:assert/strict";
import { activityKinds } from "../../packages/application/ports";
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
  for (const kind of activityKinds) {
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
      model.stepBoardSentence(step(false)),
      model.stepBoardSentence(step(true)),
      kind,
    );
    assert.notEqual(
      model.stepBoardIcon(step(false)),
      model.stepBoardIcon(step(true)),
      kind,
    );
  }
});

test("a parallel group follows all started steps in either log order and counts overlapping time once", () => {
  const model = stepBoardModel();
  const long = { kind: "command", started: 1, ended: 9, ok: true };
  const short = { ...long, started: 2, ended: 3, ok: false };
  for (const steps of [
    [long, short],
    [short, long],
  ]) {
    const tile = model.stepBoardTiles({ steps, answered: null }, "")[1];
    const at = (time: number) => model.stepBoardGroup(tile.items, time);
    assert.equal(at(1).items.length, 1);
    assert.equal(at(4).status, "run");
    assert.equal(at(4).elapsed, 3);
    assert.equal(at(9).status, "fail");
    assert.equal(at(9).elapsed, 8);
    assert.equal(tile.started, 1);
    assert.equal(tile.ended, 9);
  }
  const later = { ...long, started: 15, ended: 16 };
  assert.equal(model.stepBoardGroup([long, later], 16).elapsed, 9);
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

test("an end timestamp alone closes the clock without inventing an AI answer or a turn for the person", () => {
  const model = stepBoardModel();
  const board = { asked: 10, answered: 12, answer: "", steps: [] };
  Object.assign(model.stepBoardState, { boards: [board], state: "waiting" });
  for (const answer of [null, "", "  \n "]) {
    Object.assign(board, { answer });
    assert.equal(model.stepBoardEnd(board), 12);
    assert.notEqual(model.stepBoardStatus(board), "done");
    assert.equal(model.stepBoardWaiting(board), false);
    assert.equal(model.stepBoardTiles(board, "").length, 1);
  }
  board.answer = "Finished";
  assert.equal(model.stepBoardStatus(board), "done");
  assert.equal(model.stepBoardWaiting(board), true);
  assert.equal(model.stepBoardTiles(board, "").at(-1).kind, "turn");
});
