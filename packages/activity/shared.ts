export const activityKinds = [
  "read",
  "edit",
  "search",
  "command",
  "web",
  "agent",
  "other",
] as const;
export const activityAgentStates = ["working", "done", "stopped"] as const;
export type ActivityKind = (typeof activityKinds)[number];
export interface ActivityAgent {
  id: string;
  state: (typeof activityAgentStates)[number];
  started: number;
  ended: number | null;
  steps: number;
  last?: number;
  model?: string | null;
  effort?: string | null;
  teammate?: boolean;
}
export interface ActivityStep {
  id: string;
  kind: ActivityKind;
  title: string;
  note: string | null;
  path: string | null;
  started: number;
  ended: number | null;
  ok: boolean | null;
  agent?: ActivityAgent | null;
  assignee?: string | null;
  prompt?: string | null;
}
export const codexFormats = ["transcript", "app-server"] as const;
export interface ActivityBoard {
  codexFormat?: (typeof codexFormats)[number];
  question: string;
  asked: number;
  answered: number | null;
  answer: string | null;
  said?: { text: string; at: number }[];
  steps: ActivityStep[];
}

export interface ActivitySummary {
  state: "working" | "waiting";
  step: ActivityStep | null;
  since: number;
  agents?: (ActivityAgent & { name: string })[];
}
export interface ActivityDetail {
  text: string;
  start: number | null;
  total: number | null;
  truncated: boolean;
}
export interface ActivitySaid {
  who: "user" | "ai";
  at: number;
  text: string;
}
export interface ActivityFound extends ActivitySaid {
  count: number;
  before: ActivitySaid | null;
  after: ActivitySaid | null;
}

export const claudeToolKinds = {
  Read: "read",
  Edit: "edit",
  MultiEdit: "edit",
  Write: "edit",
  NotebookEdit: "edit",
  Grep: "search",
  Glob: "search",
  Bash: "command",
  WebFetch: "web",
  WebSearch: "web",
  Agent: "agent",
} as const;
export const saidLimit = 20;
export const findQueryMaxLength = 200;
export function conversationFindQuery(value: unknown) {
  const query = typeof value === "string" ? value.trim() : "";
  return query.length <= findQueryMaxLength ? query : "";
}
