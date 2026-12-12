import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import {
  AppError,
  Data,
  stepBoardAskMinutes,
} from "../../../packages/contracts";
import {
  executable,
  forkArguments,
  launchCommand,
  toolPath,
} from "../../../packages/agents";
import { stopGroup } from "../../../packages/platform";
import { interactiveEnvironment } from "../../../packages/terminal";

export function askFork(session: Data, prompt: string): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-ask-")),
    output = join(dir, "answer.md");
  const binary = executable(session.agent),
    env = interactiveEnvironment(process.env);
  env.PATH = toolPath(env.PATH).join(delimiter);
  return new Promise<string>((resolve, reject) => {
    const child = spawn(
      ...launchCommand(binary, forkArguments(session, output)),
      { cwd: session.cwd, env, detached: true, windowsHide: true },
    );
    let out = "",
      err = "";
    child.stdout.on("data", (data) => (out += data));
    child.stderr.on("data", (data) => (err += data));
    const timer = setTimeout(
      () => stopGroup(child.pid!, "SIGTERM", () => child.kill()),
      stepBoardAskMinutes * 60000,
    );
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      const answer =
        session.agent === "claude"
          ? out
          : existsSync(output)
            ? readFileSync(output, "utf8")
            : "";
      if (code === 0 && answer.trim()) resolve(answer.trim());
      else
        reject(
          new AppError(
            "ASK_FAILED",
            `다른 AI가 답하지 못했습니다 (종료 ${code ?? signal}): ${(err || out).trim().slice(-600)}`,
          ),
        );
    });
    child.stdin.end(prompt);
  }).finally(() =>
    rmSync(dir, { recursive: true, force: true, maxRetries: 10 }),
  );
}
