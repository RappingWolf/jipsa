import { spawn, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { installer, pendingBuild, windows } from "../platform";
import { english, fail, updateReady } from "../contracts";

export function installedBuild(root: string): string {
  return (
    JSON.parse(readFileSync(join(root, "package.json"), "utf8")).jipsaBuild ??
    ""
  );
}

function hasPendingBuild() {
  try {
    return lstatSync(pendingBuild()).isDirectory();
  } catch {
    return false;
  }
}

function claimedBuilds(apps: string, name: string) {
  try {
    return readdirSync(apps, { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isDirectory() &&
          entry.name.startsWith(name) &&
          /^\.\d+$/.test(entry.name.slice(name.length)),
      )
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

export function resumeUpdate(root: string) {
  const failed = join(dirname(pendingBuild()), ".Jipsa.update-failed");
  if (existsSync(failed)) {
    if (!hasPendingBuild()) rmSync(failed, { force: true });
    else
      try {
        finishUpdate(root);
      } catch {}
    return "failed";
  }
  const pending = pendingBuild(),
    apps = dirname(pending),
    claims = claimedBuilds(apps, basename(pending));
  if (hasPendingBuild())
    for (const name of claims)
      rmSync(join(apps, name), { recursive: true, force: true });
  const left = !hasPendingBuild() && claims[0];
  if (!hasPendingBuild() && !left) return false;
  const claim = process.pid,
    claimed = pending + "." + claim;
  try {
    renameSync(
      hasPendingBuild() ? pending : join(apps, left as string),
      claimed,
    );
  } catch {
    return false;
  }
  try {
    finishUpdate(root, claim);
    return true;
  } catch {
    if (!existsSync(pending)) {
      try {
        renameSync(claimed, pending);
      } catch {}
    }
    return false;
  }
}

export function finishUpdate(root: string, claim?: number) {
  const script = join(
    mkdtempSync(join(tmpdir(), "jipsa-update-")),
    installer.name,
  );
  copyFileSync(join(root, installer.name), script);
  const [command, ...args] = installer.finish(script, claim),
    options = { cwd: tmpdir(), env: installer.env(), windowsHide: true };
  if (windows) {
    const started = spawnSync(command, args, { ...options, stdio: "ignore" });
    if (started.status !== 0)
      throw started.error ?? Error("Could not start the update");
  } else {
    const child = spawn(command, args, {
      ...options,
      detached: true,
      stdio: "ignore",
    });
    if (!child.pid) {
      child.once("error", () => {});
      throw Error("Could not start the update");
    }
    child.unref();
  }
}
export function update(root: string) {
  const source = join(root, installer.name),
    shell = installer.run(source),
    installed = installedBuild(root),
    prepared = spawnSync(shell[0], [...shell.slice(1), "prepare", installed], {
      encoding: "utf8",
      env: installer.env(),
    });
  const result = prepared.stdout?.trim().split(/\r?\n/).at(-1),
    ready = result?.match(/^ready (\S+)$/),
    reason = prepared.stderr?.trim().split(/\r?\n/)[0];
  if (
    prepared.status !== 0 ||
    (result !== "latest" && (!ready || !hasPendingBuild()))
  )
    fail(
      reason
        ? "새 판을 받지 못했습니다: " + reason
        : "새 판을 받지 못했습니다. 인터넷 연결을 확인하고 잠시 뒤 다시 해 보세요.",
      "UPDATE_FAILED",
    );
  if (!ready)
    return {
      update: "latest",
      build: installed,
      next: "Already the latest build. Tell the person so.",
    };
  finishUpdate(root);
  return {
    update: "ready",
    installed,
    build: ready[1],
    next: `Tell the person in their language: ${english(updateReady)} Do not quit Jipsa or end the Jipsa process yourself; that ends every running conversation.`,
  };
}
