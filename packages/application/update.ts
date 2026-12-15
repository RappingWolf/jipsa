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
import { basename, dirname, join, resolve } from "node:path";
import { installer, pendingBuild, windows, windowsBuilds } from "../platform";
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

function currentBuild() {
  try {
    return readFileSync(join(windowsBuilds(), "current"), "utf8").trim();
  } catch {
    return "";
  }
}

function staged(build: string) {
  return windows
    ? currentBuild() === build &&
        existsSync(join(windowsBuilds(), build, "Jipsa.exe"))
    : hasPendingBuild();
}

export function newerBuild(root: string) {
  const versions = windowsBuilds(),
    folder = resolve(root, "../.."),
    build = currentBuild(),
    app = join(versions, build, "Jipsa.exe");
  return (dirname(folder) === versions || folder === dirname(versions)) &&
    build &&
    build !== installedBuild(root) &&
    existsSync(app)
    ? app
    : null;
}

export function openNewerBuild(root: string) {
  const app = newerBuild(root);
  if (!app) return false;
  spawn(app, process.argv.slice(1), {
    detached: true,
    stdio: "ignore",
  }).unref();
  return true;
}

function remove(path: string) {
  try {
    rmSync(path, { recursive: true, force: true });
  } catch {}
}

function sameFile(a: string, b: string) {
  try {
    return readFileSync(a).equals(readFileSync(b));
  } catch {
    return false;
  }
}

function dropOtherBuilds(root: string) {
  const versions = windowsBuilds(),
    home = dirname(versions),
    own = installedBuild(root);
  if (resolve(root, "../..") !== join(versions, own)) return;
  const keep = new Set(["current", currentBuild(), own]);
  for (const name of readdirSync(versions))
    if (!name.startsWith(".") && !keep.has(name))
      try {
        renameSync(join(versions, name), join(versions, ".old-" + name));
      } catch {}
  for (const name of readdirSync(versions))
    if (name.startsWith(".old-")) remove(join(versions, name));
  const launcher = join(home, "Jipsa.exe"),
    fresh = join(versions, own, "jipsa-launcher.exe");
  if (!sameFile(launcher, fresh))
    try {
      copyFileSync(fresh, launcher + ".new");
      renameSync(launcher + ".new", launcher);
    } catch {
      return;
    }
  for (const name of readdirSync(home))
    if (name !== "versions" && name !== "Jipsa.exe") remove(join(home, name));
  for (const name of readdirSync(dirname(home)))
    if (
      /^\.Jipsa\.(ready|previous|update-failed|installing|replaced)(\.\w+)?$/.test(
        name,
      )
    )
      remove(join(dirname(home), name));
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
  if (windows) {
    try {
      dropOtherBuilds(root);
    } catch {}
    return false;
  }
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
  const child = spawn("/bin/sh", [script, "finish", String(claim ?? "")], {
    cwd: tmpdir(),
    env: installer.env(),
    detached: true,
    stdio: "ignore",
  });
  if (!child.pid) {
    child.once("error", () => {});
    throw Error("Could not start the update");
  }
  child.unref();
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
    (result !== "latest" && (!ready || !staged(ready[1])))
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
  if (!windows) finishUpdate(root);
  return {
    update: "ready",
    installed,
    build: ready[1],
    next: `Tell the person in their language: ${english(updateReady)} Do not quit Jipsa or end the Jipsa process yourself; that ends every running conversation.`,
  };
}
