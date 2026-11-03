export function taskActivityGroups(record) {
  const history = (record.history || []).map((entry) => ({
    ...entry,
    source: "history",
    children: [],
  }));
  const roots = [...history];
  for (const entry of record.replies || []) {
    const reply = { ...entry, by: "user", source: "reply", children: [] };
    const before = history
      .filter((item) => item.at <= reply.at)
      .sort((a, b) => b.at - a.at);
    const question =
      reply.kind === "answer" &&
      before.find(
        (item) => item.kind === "question" && item.text === reply.question,
      );
    const terminal =
      reply.kind === "return" ? "doing" : reply.kind === "done" ? "done" : null;
    const status = before.find(
      (item) =>
        item.kind === "status" &&
        !(
          item.at === reply.at &&
          item.from === "review" &&
          item.to === terminal
        ),
    );
    const review =
      ["question", "return", "done"].includes(reply.kind) &&
      status?.to === "review"
        ? status
        : null;
    const parent = question || review;
    if (parent) parent.children.push(reply);
    else roots.push(reply);
    if (reply.answer)
      reply.children.push({
        kind: "answer",
        source: "answer",
        by: "cli",
        text: reply.answer,
        at: reply.answered_at ?? reply.at,
        session: reply.answered_session,
        children: [],
      });
  }
  const sort = (entries) =>
    entries
      .sort((a, b) => a.at - b.at)
      .forEach((entry) => sort(entry.children));
  sort(roots);
  return roots;
}
