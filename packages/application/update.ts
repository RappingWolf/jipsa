import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installer, windows } from "../platform";
import { fail } from "../contracts";

export function installedBuild(root: string): string {
  return (
    JSON.parse(readFileSync(join(root, "package.json"), "utf8")).jipsaBuild ??
    ""
  );
}

export function finishUpdate(root: string) {
  const script = join(
    mkdtempSync(join(tmpdir(), "jipsa-update-")),
    installer.name,
  );
  copyFileSync(join(root, installer.name), script);
  const [command, ...args] = installer.finish(script),
    options = { cwd: tmpdir(), env: installer.env(), windowsHide: true };
  if (windows) spawnSync(command, args, { ...options, stdio: "ignore" });
  else
    spawn(command, args, {
      ...options,
      detached: true,
      stdio: "ignore",
    }).unref();
}
export function update(root: string) {
  const source = join(root, installer.name),
    shell = installer.run(source),
    installed = installedBuild(root),
    prepared = spawnSync(shell[0], [...shell.slice(1), "prepare", installed], {
      encoding: "utf8",
      env: installer.env(),
    });
  const reason = prepared.stderr?.trim().split(/\r?\n/)[0];
  if (prepared.status !== 0)
    fail(
      reason
        ? "새 판을 받지 못했습니다: " + reason
        : "새 판을 받지 못했습니다. 인터넷 연결을 확인하고 잠시 뒤 다시 해 보세요.",
      "UPDATE_FAILED",
    );
  const [state, latest] = prepared.stdout.trim().split("\n").at(-1)!.split(" ");
  if (state === "latest")
    return {
      update: "latest",
      build: installed,
      next: "Already the latest build. Tell the person so.",
    };
  finishUpdate(root);
  return {
    update: "ready",
    installed,
    build: latest,
    next: "Downloaded and prepared the new build. Tell the person, in their language, that after they quit Jipsa it switches to the new build and opens again by itself in a moment, so they should wait instead of opening it themselves. Do not quit Jipsa or end the Jipsa process yourself; that ends every running conversation.",
  };
}
