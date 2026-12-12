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
