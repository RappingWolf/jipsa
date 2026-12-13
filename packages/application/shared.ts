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
export interface ActivityBoard {
  question: string;
  asked: number;
  answered: number | null;
  answer: string | null;
  said?: { text: string; at: number }[];
  steps: ActivityStep[];
}
