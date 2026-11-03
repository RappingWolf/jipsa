import { readFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { Data, fail } from "../contracts";
import { agents, isAgent, permissions, type Agent } from "./shared";
import { findCommand, loginShell, missingCommand, windows } from "../platform";
export { agents, isAgent, type Agent } from "./shared";
export type ModelOption = { id: string; label: string; efforts: string[] };
export function modelOptions(): Record<string, ModelOption[]> {
  let codex: ModelOption[] = [];
  try {
    const cache = JSON.parse(
      readFileSync(
        join(
          process.env.CODEX_HOME ?? join(homedir(), ".codex"),
          "models_cache.json",
        ),
        "utf8",
      ),
    );
    codex = cache.models
      .filter(
        (m: Data) => m.visibility === "list" && typeof m.slug === "string",
      )
      .map((m: Data) => ({
        id: m.slug,
        label: m.display_name || m.slug,
        efforts: (m.supported_reasoning_levels || [])
          .map((r: Data) => r.effort)
          .filter((v: unknown) => typeof v === "string"),
      }));
  } catch {}
  return {
    codex,
    claude: [
      {
        id: "fable",
        label: "Fable",
        efforts: ["low", "medium", "high", "xhigh", "max"],
      },
      {
        id: "opus",
        label: "Opus",
        efforts: ["low", "medium", "high", "xhigh", "max"],
      },
      {
        id: "sonnet",
        label: "Sonnet",
        efforts: ["low", "medium", "high", "xhigh", "max"],
      },
      { id: "haiku", label: "Haiku", efforts: [] },
    ],
  };
}
export function validateModelSelection(data: Data) {
  if (!data.model && !data.effort) return;
  const model = modelOptions()[data.agent]?.find((m) => m.id === data.model);
  if (!model || (data.effort && !model.efforts.includes(data.effort)))
    fail("지원하지 않는 모델 또는 effort입니다");
}
const installs: Record<string, [string, string]> = {
  claude: [
    "irm https://claude.ai/install.ps1 | iex",
    "curl -fsSL https://claude.ai/install.sh | bash",
  ],
  codex: [
    'powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 | iex"',
    "curl -fsSL https://chatgpt.com/codex/install.sh | sh",
  ],
};
export function executable(agent: string): string {
  if (!isAgent(agent)) fail("지원하지 않는 AI");
  if (!agents[agent].cli) return loginShell()[0];
  return (
    findCommand(agent) ??
    missingCommand(agent, installs[agent][windows ? 0 : 1])
  );
}
export function requireResumable(session: Data) {
  if (!session.provider_session_id)
    fail(
      "처음 실행이 끝나지 않아 이어갈 대화가 없습니다. 대화를 다시 열면 처음부터 시작합니다",
    );
}
function permissionArguments(agent: string, permission: unknown): string[] {
  if (
    typeof permission !== "string" ||
    !permissions[agent]?.includes(permission)
  )
    return [];
  return agent === "claude" ? ["--permission-mode", permission] : [];
}
export function launchArguments(session: Data, resume: boolean): string[] {
  if (!agents[session.agent as Agent].cli) return loginShell()[1];
  if (resume) requireResumable(session);
  const effort = resume ? session.resume_effort : session.effort;
  const options = [
    ...(!resume && session.model ? ["--model", session.model] : []),
    ...(effort
      ? session.agent === "claude"
        ? ["--effort", effort]
        : ["-c", `model_reasoning_effort=${JSON.stringify(effort)}`]
      : []),
    ...permissionArguments(session.agent, session.permission),
  ];
  if (session.agent === "claude")
    return resume
      ? ["--resume", session.provider_session_id, ...options]
      : [
          "--session-id",
          session.provider_session_id,
          ...options,
          ...(session.initial_prompt ? [session.initial_prompt] : []),
        ];
  return resume
    ? ["resume", session.provider_session_id, "--no-alt-screen", ...options]
    : [
        "--no-alt-screen",
        ...options,
        ...(session.initial_prompt ? [session.initial_prompt] : []),
      ];
}

export function forkArguments(session: Data, output: string): string[] {
  if (!session.provider_session_id)
    fail("CLI 대화 ID가 확인되지 않았습니다. 복제해서 물을 수 없습니다");
  return session.agent === "claude"
    ? [
        "--resume",
        session.provider_session_id,
        "--fork-session",
        "--print",
        "--no-session-persistence",
        "--strict-mcp-config",
        "--permission-mode",
        "dontAsk",
        "--tools",
        "Read,Grep,Glob",
      ]
    : [
        "exec",
        "fork",
        session.provider_session_id,
        "-",
        "--ephemeral",
        "-c",
        'sandbox_mode="read-only"',
        "--skip-git-repo-check",
        "--output-last-message",
        output,
      ];
}

export { codexBridge, codexHistory } from "./codex";
export { installer, launchCommand, toolPath } from "../platform";
export {
  claudeBridge,
  claudeIdle,
  claudeJob,
  claudeHeldJob,
  claudeStop,
} from "./claude";
export { claudeScreen } from "./claude-screen";
export {
  type ProviderIdentity,
  type IdentityBridge,
  conversationId,
} from "./identity";
