import test from "node:test";
import assert from "node:assert/strict";
import { taskActivityGroups } from "./activity-model.mjs";
const moves = { return: "doing", done: "done", cancel: "cancelled" };
const status = (at, from, to) => ({
  at,
  by: "cli",
  kind: "status",
  from,
  to,
  text: "",
  session: "session",
});
test("answers attach to the latest matching AI question without consuming unrelated replies", () => {
  const record = {
    history: [
      { kind: "question", text: "scope?", at: 1 },
      { kind: "question", text: "scope?", at: 3 },
    ],
    replies: [
      { kind: "answer", text: "first", question: "scope?", at: 2 },
      { kind: "answer", text: "second", question: "scope?", at: 4 },
      { kind: "answer", text: "unmatched", question: "missing", at: 5 },
    ],
  };
  const original = structuredClone(record),
    groups = taskActivityGroups(record, moves);
  assert.equal(groups[0].children[0].text, "first");
  assert.equal(groups[1].children[0].text, "second");
  assert.equal(groups[2].text, "unmatched");
  assert.deepEqual(record, original);
});
test("review questions nest AI answers with their own timestamp and conversation", () => {
  const groups = taskActivityGroups(
    {
      history: [status(1, "doing", "review")],
      replies: [
        {
          kind: "question",
          text: "why?",
          at: 2,
          session: "human",
          answer: "because",
          answered_at: 3,
          answered_session: "ai",
        },
      ],
    },
    moves,
  );
  assert.equal(groups.length, 1);
  assert.equal(groups[0].children[0].session, "human");
  assert.deepEqual(groups[0].children[0].children[0], {
    kind: "answer",
    source: "answer",
    by: "cli",
    text: "because",
    at: 3,
    session: "ai",
    children: [],
  });
});
for (const [kind, to] of [
  ["return", "doing"],
  ["done", "done"],
]) {
  test(`${kind} stays under the review request when its status history has the same timestamp`, () => {
    const groups = taskActivityGroups(
      {
        history: [status(1, "doing", "review"), status(3, "review", to)],
        replies: [{ kind, text: "reason", at: 3 }],
      },
      moves,
    );
    assert.equal(groups[0].children[0].kind, kind);
    assert.equal(groups[1].to, to);
  });
}
test("a later review gets its own conversation and replies outside review remain separate", () => {
  const groups = taskActivityGroups(
    {
      history: [
        status(1, "doing", "review"),
        status(3, "review", "doing"),
        status(5, "doing", "review"),
      ],
      replies: [
        { kind: "question", text: "later", at: 6 },
        { kind: "question", text: "outside", at: 4 },
        { kind: "question", text: "first", at: 2 },
      ],
    },
    moves,
  );
  assert.deepEqual(
    groups.map((entry) => entry.at),
    [1, 3, 4, 5],
  );
  assert.equal(groups[0].children[0].text, "first");
  assert.equal(groups[2].text, "outside");
  assert.equal(groups[3].children[0].text, "later");
});
