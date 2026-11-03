export const agents = {
  claude: { cli: true, exit: "/exit", prompt: "❯", undo: "\x1f" },
  codex: { cli: true, exit: "/exit", prompt: "›", undo: null },
  shell: { cli: false, exit: "exit", prompt: null, undo: "\x1f" },
} as const satisfies Record<
  string,
  { cli: boolean; exit: string; prompt: string | null; undo: string | null }
>;
export type Agent = keyof typeof agents;
export const permissions: Record<string, readonly string[]> = {
  claude: [
    "manual",
    "acceptEdits",
    "plan",
    "auto",
    "dontAsk",
    "bypassPermissions",
  ],
  codex: [
    "on-request · read-only",
    "on-request · workspace-write",
    "never · workspace-write",
    "never · danger-full-access",
  ],
};
export const widePermissions = [
  "bypassPermissions",
  "never · danger-full-access",
];
export const defaultAgent: Agent = "claude";
export function isAgent(value: unknown): value is Agent {
  return typeof value === "string" && Object.hasOwn(agents, value);
}
type Started = {
  launched_at?: number | null;
  provider_session_id?: string | null;
};
export function startedBefore(session: Started) {
  return !!session.provider_session_id;
}
export function firstLaunchFailed(session: Started) {
  return !!session.launched_at && !session.provider_session_id;
}
