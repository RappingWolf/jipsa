import { homedir } from "node:os";
import { loginEnvironment, windows } from "../platform";
export function interactiveEnvironment(
  source: NodeJS.ProcessEnv,
  login: Record<string, string> = loginEnvironment(),
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries({
    ...login,
    ...source,
  })) {
    if (
      value !== undefined &&
      ![
        "NO_COLOR",
        "FORCE_COLOR",
        "CODEX_THREAD_ID",
        "ELECTRON_RUN_AS_NODE",
        "TERM_PROGRAM_VERSION",
        "CLAUDECODE",
        "CLAUDE_CODE_CHILD_SESSION",
        "CLAUDE_CODE_SESSION_ID",
        "CLAUDE_CODE_SESSION_ATTENDED",
        "CLAUDE_CODE_ENTRYPOINT",
        "CLAUDE_CODE_EXECPATH",
        "CLAUDE_CODE_MESSAGING_SOCKET",
        "CLAUDE_CODE_MESSAGING_TOKEN",
        "CLAUDE_PID",
        "CLAUDE_EFFORT",
        "AI_AGENT",
        "TRACEPARENT",
        "PWD",
        "OLDPWD",
        "SHLVL",
        "_",
      ].includes(key)
    )
      env[key] = value;
  }
  env.TERM = "xterm-256color";
  env.COLORTERM = "truecolor";
  env.CLICOLOR = "1";
  env.TERM_PROGRAM = "Jipsa";
  env.FORCE_HYPERLINK = "0";
  env.CLAUDE_CODE_FORCE_SYNC_OUTPUT = "1";
  env.LANG ||= "en_US.UTF-8";
  if (!windows) env.HOME ||= homedir();
  if (windows) env.PSExecutionPolicyPreference ||= "RemoteSigned";
  return env;
}
