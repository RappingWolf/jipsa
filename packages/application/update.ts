import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installer } from "../agents";
import { fail } from "../contracts";

export function update(root: string) {
  const source = join(root, installer.name),
    shell = installer.run(source),
    installed: string =
      JSON.parse(readFileSync(join(root, "package.json"), "utf8")).jipsaBuild ??
      "",
    prepared = spawnSync(shell[0], [...shell.slice(1), "prepare", installed], {
      encoding: "utf8",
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
  const script = join(
    mkdtempSync(join(tmpdir(), "jipsa-update-")),
    installer.name,
  );
  copyFileSync(source, script);
  spawn(shell[0], [...installer.run(script).slice(1), "finish"], {
    cwd: tmpdir(),
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  }).unref();
  return {
    update: "ready",
    installed,
    build: latest,
    next: "Downloaded and prepared the new build. Tell the person, in their language, that after they quit Jipsa it switches to the new build and opens again by itself in a moment, so they should wait instead of opening it themselves. Do not quit Jipsa or end the Jipsa process yourself; that ends every running conversation.",
  };
}
