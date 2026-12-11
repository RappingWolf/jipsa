import { Data } from "../../contracts";
import { ActivityDetail, ActivityKind } from "../../application/ports";
import { workGuide } from "../../application";
import { BoardLog, Located } from "../step-boards";
import { claudeToolKinds } from "../shared";

const kinds: Record<string, ActivityKind> = claudeToolKinds;
export const claudeHookEvents = [
  "UserPromptSubmit",
  "SubagentStart",
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure",
  "Stop",
  "SubagentStop",
] as const;
const seconds = (time: string) => Date.parse(time) / 1000;
export const texts = (content: unknown) =>
  Array.isArray(content)
    ? content
        .filter((c) => c?.type === "text")
        .map((c) => c.text)
        .join("\n")
    : typeof content === "string"
      ? content
      : "";

export function queuedPrompt(entry: Data): string | null {
  const queued = entry.attachment;
  return entry.type === "attachment" &&
    queued?.type === "queued_command" &&
    queued.commandMode === "prompt" &&
    queued.origin?.kind === "human"
    ? texts(queued.prompt)
    : null;
}

export const injectedTurn =
  /^\s*(Another Claude session sent a message:\s*)?(<(agent-message|teammate-message|task-notification)[\s>]|\[(Subagent hand-back|SYSTEM NOTIFICATION)\b)/;
const guideStart = "\n\n" + workGuide().slice(0, 40);
export const withoutGuide = (text: string) => text.split(guideStart)[0];
export const commandLine =
  /^(<(bash|command|local-command)|\[Request interrupted)/;
export const personSaid = (entry: Data, text: string) =>
  entry.origin
    ? entry.origin.kind === "human"
    : !text.startsWith("[Request interrupted") && !injectedTurn.test(text);

function injected(log: BoardLog, text: string, at: number) {
  const [, task, status] =
    /<task-id>([\w-]+)<\/task-id>[\s\S]*?<status>(completed|failed|killed)<\/status>/.exec(
      text,
    ) ?? [];
  if (task) (status === "completed" ? log.returned : log.stopped).set(task, at);
  log.busy = true;
}

function question(content: unknown): string | null {
  const text = texts(content);
  if (!text || commandLine.test(text)) return null;
  return withoutGuide(text).replace(
    /^<teammate-message[^>]*>\n?([\s\S]*?)\n?<\/teammate-message>$/,
    "$1",
  );
}

export function claudeLine(
  log: BoardLog,
  entry: Data,
  at: Located,
  side = false,
) {
  const next = entry.continuedInSessionId;
  if (
    entry.type === "continued-in" &&
    typeof next === "string" &&
    /^[\w-]+$/.test(next)
  )
    log.continued = next;
  if ((entry.isSidechain && !side) || entry.isMeta || entry.isCompactSummary)
    return;
  if (!entry.timestamp) return;
  if (entry.type === "user" || entry.type === "assistant") log.continued = null;
  const time = seconds(entry.timestamp),
    content = entry.message?.content,
    said = queuedPrompt(entry);
  if (said) log.say(said, time);
  if (entry.type === "user") {
    const results = Array.isArray(content)
      ? content.filter((c) => c?.type === "tool_result")
      : [];
    for (const result of results)
      log.finish(result.tool_use_id, time, !result.is_error, at);
    const agent = entry.toolUseResult?.agentId;
    if (
      results.length === 1 &&
      typeof agent === "string" &&
      /^[\w-]+$/.test(agent)
    ) {
      log.agents.set(results[0].tool_use_id, agent);
      if (entry.toolUseResult.status === "completed")
        log.returned.set(agent, time);
    }
    const system =
      !results.length && !side && !personSaid(entry, texts(content));
    const asked = results.length || system ? null : question(content);
    if (asked) log.ask(asked, time);
    else if (
      !results.length &&
      texts(content).startsWith("[Request interrupted")
    )
      log.answer(time, null);
    else if (system) injected(log, texts(content), time);
    return;
  }
  if (entry.type !== "assistant" || !Array.isArray(content)) return;
  if (typeof entry.effort === "string" && /^[a-z]+$/.test(entry.effort))
    log.effort = entry.effort;
  for (const block of content) {
    if (block?.type !== "tool_use") continue;
    const input = block.input ?? {};
    if (block.name === "SubagentHandback") {
      log.answer(time, input.message ?? null);
      continue;
    }
    log.start(claudeStep(block.id, block.name, input, time));
  }
  if (entry.message.stop_reason === "end_turn" || entry.isApiErrorMessage)
    log.answer(time, texts(content) || null);
}

function claudeStep(id: string, name: string, input: Data, started: number) {
  const path = input.file_path ?? input.notebook_path ?? null,
    kind = kinds[name] ?? "other",
    assignee =
      kind === "agent" && typeof input.name === "string" && input.name
        ? input.name
        : null;
  return {
    id,
    kind,
    title:
      path ??
      input.command ??
      input.pattern ??
      input.query ??
      input.url ??
      name,
    note:
      typeof input.description !== "string"
        ? null
        : assignee
          ? assignee + " · " + input.description
          : input.description,
    path,
    started,
    ...(kind === "agent" && {
      assignee,
      prompt: typeof input.prompt === "string" ? input.prompt : null,
    }),
  };
}

export function claudeHook(
  log: BoardLog,
  event: Data,
  at: number,
): ActivityDetail | null {
  if (typeof event.effort === "string" && /^[a-z]+$/.test(event.effort))
    log.effort = event.effort;
  const name: (typeof claudeHookEvents)[number] = event.hook_event_name,
    id = event.tool_use_id;
  if (name === "UserPromptSubmit") {
    const asked = question(event.prompt);
    if (!personSaid(event, texts(event.prompt)))
      injected(log, texts(event.prompt), at);
    else if (asked) log.ask(asked, at);
  } else if (name === "SubagentStart" && !log.boards.length)
    log.ask(String(event.agent_type ?? "agent"), at);
  else if (name === "PreToolUse" && event.tool_name === "SubagentHandback")
    log.answer(at, event.tool_input?.message ?? null);
  else if (name === "PreToolUse")
    log.start(claudeStep(id, event.tool_name, event.tool_input ?? {}, at));
  else if (name === "PostToolUse" || name === "PostToolUseFailure") {
    const response = event.tool_response ?? {};
    if (
      typeof response.agentId === "string" &&
      /^[\w-]+$/.test(response.agentId)
    ) {
      log.agents.set(id, response.agentId);
      if (response.status === "completed")
        log.returned.set(response.agentId, at);
    }
    log.finish(id, at, name === "PostToolUse");
    return name === "PostToolUse"
      ? claudeResult(
          response,
          typeof response === "string" ? response : texts(response.content),
        )
      : {
          text: String(event.error ?? ""),
          start: null,
          total: null,
          truncated: false,
        };
  } else if (name === "Stop" || name === "SubagentStop")
    log.answer(at, event.last_assistant_message ?? null);
  return null;
}

function unified(hunks: Data[]): string {
  return hunks
    .map((h) =>
      [
        `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`,
        ...h.lines,
      ].join("\n"),
    )
    .join("\n");
}

export function claudeDetail(entry: Data, step: string): ActivityDetail | null {
  const block = (entry.message?.content ?? []).find?.(
    (c: Data) => c?.type === "tool_result" && c.tool_use_id === step,
  );
  if (!block) return null;
  return claudeResult(entry.toolUseResult ?? {}, texts(block.content));
}

function claudeResult(result: Data, fallback: string): ActivityDetail {
  if (typeof result.file?.content === "string")
    return {
      text: result.file.content,
      start: result.file.startLine ?? 1,
      total: result.file.totalLines ?? null,
      truncated: !!result.file.truncatedByTokenCap,
    };
  if (Array.isArray(result.structuredPatch) && result.structuredPatch.length)
    return {
      text: unified(result.structuredPatch),
      start: null,
      total: null,
      truncated: false,
    };
  if (typeof result.stdout === "string")
    return {
      text: [result.stdout, result.stderr].filter(Boolean).join("\n"),
      start: null,
      total: null,
      truncated: false,
    };
  return {
    text: fallback,
    start: null,
    total: null,
    truncated: false,
  };
}
