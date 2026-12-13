import { Data } from "../../contracts";
import { ActivityDetail, ActivityStep } from "../../application/ports";
import { BoardLog, Located } from "../step-boards";

const truncation = "command output truncated for persistence";
export const codexNoticeMethods = [
  "turn/started",
  "turn/completed",
  "item/started",
  "item/completed",
] as const;
type Planned = Omit<ActivityStep, "started" | "ended" | "ok" | "note"> & {
  note?: string | null;
};
const codexInjectedTurn =
  /^<(environment_context|user_instructions|turn_aborted|user_shell_command|subagent_notification|send_user_message|guardian_tool_descriptions|codex_internal_context|node_repl_review_evidence)[\s>]/;

function personText(said: Data): string {
  const text =
    said.type === "user_message"
      ? String(said.message ?? "")
      : (said.content ?? [])
          .filter((c: Data) => c.type === "text")
          .map((c: Data) => c.text)
          .join("\n");
  return codexInjectedTurn.test(text) ? "" : text;
}

export function codexPersonText(entry: Data) {
  const payload = entry.payload ?? {};
  if (entry.type !== "event_msg") return "";
  if (payload.type === "user_message") return personText(payload);
  return payload.type === "item_completed" &&
    payload.item?.type === "UserMessage"
    ? personText(payload.item)
    : "";
}

function personAsked(log: BoardLog, text: string, at: number) {
  const board = log.boards.at(-1);
  if (
    board &&
    board.question === log.subagent &&
    board.answered === null &&
    !board.steps.length
  )
    board.question = text;
  else log.ask(text, at);
}

function agentStep(
  item: Data,
  path: string | null,
  assignee: string | null,
): Planned & { note: string | null } {
  return {
    id: item.id,
    kind: "agent",
    title: path ?? (String(item.prompt ?? "").split("\n")[0] || "agent"),
    note: assignee,
    path: null,
    assignee,
    prompt: typeof item.prompt === "string" ? item.prompt : null,
  };
}

function planned(item: Data): Planned[] {
  if (item.type === "CommandExecution") {
    const parsed: Data[] = item.parsed_cmd ?? [];
    const only = (type: string) =>
      parsed.length > 0 && parsed.every((c) => c.type === type);
    const command =
      parsed.map((c) => c.cmd).join(" && ") || (item.command ?? []).join(" ");
    if (only("read"))
      return [
        {
          id: item.id,
          kind: "read",
          title: parsed[0].path ?? parsed[0].name ?? command,
          path: parsed[0].path ?? null,
        },
      ];
    if (only("search") || only("list_files"))
      return [
        {
          id: item.id,
          kind: "search",
          title: parsed[0].query ?? parsed[0].path ?? command,
          path: parsed[0].path ?? null,
        },
      ];
    return [{ id: item.id, kind: "command", title: command, path: null }];
  }
  if (item.type === "FileChange")
    return Object.keys(item.changes ?? {}).map((path, k) => ({
      id: `${item.id}:${k}`,
      kind: "edit",
      title: path,
      path,
    }));
  if (item.type === "Extension" && item.kind === "web.search")
    return [{ id: item.id, kind: "web", title: item.query, path: null }];
  if (item.type === "McpToolCall")
    return [
      {
        id: item.id,
        kind: "other",
        title: `${item.server}.${item.tool}`,
        path: null,
      },
    ];
  return [];
}

const lastQuestion = new WeakMap<BoardLog, { format: string; turn?: string }>();
export function codexLine(log: BoardLog, entry: Data, at: Located) {
  const effort = entry.payload?.effort;
  if (
    entry.type === "turn_context" &&
    typeof effort === "string" &&
    /^[a-z]+$/.test(effort)
  )
    log.effort = effort;
  const spawn = entry.payload?.source?.subagent?.thread_spawn;
  if (entry.type === "session_meta" && spawn)
    log.subagent =
      String(spawn.agent_path ?? spawn.agent_nickname ?? "")
        .split("/")
        .pop() || "agent";
  if (entry.type !== "event_msg") return;
  const payload = entry.payload ?? {},
    said = codexPersonText(entry);
  if (payload.type === "task_started" || payload.type === "task_complete")
    lastQuestion.delete(log);
  if (said) {
    const previous = lastQuestion.get(log),
      board = log.boards.at(-1);
    if (
      previous &&
      previous.format !== payload.type &&
      (!previous.turn ||
        !payload.turn_id ||
        previous.turn === payload.turn_id) &&
      board?.question === said &&
      board.answered === null &&
      !board.steps.length &&
      !board.said?.length
    ) {
      lastQuestion.delete(log);
      return;
    }
    lastQuestion.set(log, { format: payload.type, turn: payload.turn_id });
    return personAsked(
      log,
      said,
      payload.started_at_ms / 1000 || Date.parse(entry.timestamp) / 1000,
    );
  }
  if (payload.type === "task_started") {
    if (log.subagent && log.boards.at(-1)?.answered !== null)
      log.ask(log.subagent, payload.started_at);
    log.busy = true;
    return;
  }
  if (payload.type === "task_complete")
    return log.answer(payload.completed_at, payload.last_agent_message ?? null);
  if (payload.type !== "item_completed") return;
  const item = payload.item ?? {};
  if (item.type === "CollabAgentToolCall" || item.type === "SubAgentActivity") {
    const child =
      item.type === "SubAgentActivity"
        ? item.kind === "started" && item.agent_thread_id
        : item.tool === "spawn_agent" && item.receiver_thread_ids?.[0];
    if (typeof child !== "string") return;
    const path: string | null = item.agent_path ?? null,
      assignee: string | null =
        item.receiver_agents?.[0]?.agent_nickname ??
        path?.split("/").pop() ??
        null;
    log.agents.set(item.id, child);
    log.start({
      ...agentStep(item, path, assignee),
      started: payload.started_at_ms / 1000,
    });
    return log.finish(
      item.id,
      payload.completed_at_ms / 1000,
      item.status !== "failed",
      at,
    );
  }
  const ok =
    item.type === "CommandExecution"
      ? item.exit_code === 0
      : item.status !== "failed";
  for (const step of planned(item)) {
    log.start({ ...step, note: null, started: payload.started_at_ms / 1000 });
    log.finish(step.id, payload.completed_at_ms / 1000, ok, at);
  }
}

const detail = (text: string, truncated = false): ActivityDetail => ({
  text,
  start: null,
  total: null,
  truncated,
});
type Shown = [string, ActivityDetail][];
const replies = new WeakMap<BoardLog, string | null>(),
  begun = new WeakMap<BoardLog, Map<string, number>>();

function plannedItem(item: Data): Planned[] {
  if (item.type === "commandExecution") {
    const actions: Data[] = item.commandActions ?? [];
    const only = (type: string) =>
      actions.length > 0 && actions.every((a) => a.type === type);
    const command =
      actions.map((a) => a.command).join(" && ") || String(item.command ?? "");
    if (only("read"))
      return [
        {
          id: item.id,
          kind: "read",
          title: actions[0].path ?? actions[0].name ?? command,
          path: actions[0].path ?? null,
        },
      ];
    if (only("search") || only("listFiles"))
      return [
        {
          id: item.id,
          kind: "search",
          title: actions[0].query ?? actions[0].path ?? command,
          path: actions[0].path ?? null,
        },
      ];
    return [{ id: item.id, kind: "command", title: command, path: null }];
  }
  if (item.type === "fileChange")
    return (item.changes ?? []).map((change: Data, k: number) => ({
      id: `${item.id}:${k}`,
      kind: "edit",
      title: change.path,
      path: change.path,
    }));
  if (item.type === "webSearch")
    return [{ id: item.id, kind: "web", title: item.query, path: null }];
  if (item.type === "mcpToolCall")
    return [
      {
        id: item.id,
        kind: "other",
        title: `${item.server}.${item.tool}`,
        path: null,
      },
    ];
  return [];
}

function itemDetail(item: Data, step: string): ActivityDetail | null {
  if (item.type === "fileChange") {
    const change = (item.changes ?? [])[Number(step.split(":").at(-1))];
    return change ? detail(change.diff ?? "") : null;
  }
  if (item.type === "webSearch")
    return detail(
      (item.results ?? [])
        .map((r: Data | string) =>
          typeof r === "string" ? r : (r.title ?? r.url ?? JSON.stringify(r)),
        )
        .join("\n"),
    );
  const raw =
    item.aggregatedOutput ?? item.result ?? item.error ?? item.prompt ?? "";
  const text = typeof raw === "string" ? raw : JSON.stringify(raw, null, 2);
  return detail(text, text.includes(truncation));
}

function applyItem(
  log: BoardLog,
  item: Data,
  started: number,
  ended: number | null,
  shown: Shown,
) {
  if (item.type === "userMessage") {
    const text = personText(item);
    if (ended !== null && text) personAsked(log, text, started);
    return;
  }
  if (item.type === "agentMessage") {
    if (ended !== null) replies.set(log, item.text);
    return;
  }
  const child = item.receiverThreadIds?.[0];
  const steps: Planned[] =
    item.type === "collabAgentToolCall"
      ? typeof child === "string"
        ? [agentStep(item, null, null)]
        : []
      : plannedItem(item);
  if (typeof child === "string") log.agents.set(item.id, child);
  const ok =
    item.type === "commandExecution"
      ? item.exitCode === 0
      : item.status !== "failed";
  for (const step of steps) {
    if (!log.has(step.id)) log.start({ note: null, ...step, started });
    if (ended === null) continue;
    log.finish(step.id, ended, ok);
    const text = itemDetail(item, step.id);
    if (text) shown.push([step.id, text]);
  }
}

export function codexNotice(log: BoardLog, message: Data): Shown {
  const shown: Shown = [],
    params = message.params ?? {},
    item = params.item ?? {},
    starts = begun.get(log) ?? new Map<string, number>();
  begun.set(log, starts);
  const method: (typeof codexNoticeMethods)[number] = message.method;
  if (method === "turn/started") log.busy = true;
  if (method === "turn/completed")
    log.answer(
      params.turn?.completedAt ?? Date.now() / 1000,
      replies.get(log) ?? null,
    );
  if (method === "item/started") {
    starts.set(item.id, params.startedAtMs / 1000);
    applyItem(log, item, params.startedAtMs / 1000, null, shown);
  }
  if (method === "item/completed")
    applyItem(
      log,
      item,
      starts.get(item.id) ?? params.completedAtMs / 1000,
      params.completedAtMs / 1000,
      shown,
    );
  return shown;
}

export function codexTurns(log: BoardLog, turns: Data[]): Shown {
  const shown: Shown = [];
  for (const turn of turns) {
    let at = turn.startedAt ?? 0;
    replies.delete(log);
    for (const item of turn.items ?? []) {
      const took = (item.durationMs ?? 0) / 1000;
      applyItem(log, item, at, at + took, shown);
      at += took;
    }
    if (turn.completedAt)
      log.answer(turn.completedAt, replies.get(log) ?? null);
  }
  return shown;
}

export function codexDetail(entry: Data, step: string): ActivityDetail | null {
  const item = entry.payload?.item;
  if (!item) return null;
  if (item.type === "FileChange") {
    const change = Object.values(item.changes ?? {})[
      Number(step.split(":").at(-1))
    ] as Data | undefined;
    return change ? detail(change.unified_diff ?? change.content ?? "") : null;
  }
  if (item.type === "Extension")
    return detail(
      (item.results ?? [])
        .map((r: Data | string) =>
          typeof r === "string" ? r : (r.title ?? r.url ?? JSON.stringify(r)),
        )
        .join("\n"),
    );
  const raw = item.aggregated_output ?? item.result ?? item.prompt ?? "";
  const text = typeof raw === "string" ? raw : JSON.stringify(raw, null, 2);
  return detail(text, text.includes(truncation));
}
