const {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} = require("node:fs");
const { basename, join, resolve } = require("node:path");
const { homedir } = require("node:os");
const { execFileSync } = require("node:child_process");
const {
  windows,
  pendingBuild,
  windowsBuilds,
  claimedBuilds,
} = require("../dist/packages/platform");

if (windows) {
  const source = resolve("build/.electron-stage/Jipsa-win32-" + process.arch),
    versions = windowsBuilds(),
    launcher = join(versions, "..", "Jipsa.exe");
  if (!existsSync(join(source, "jipsa-launcher.exe")))
    throw Error("Run npm run package first.");
  const build = JSON.parse(
      readFileSync(join(source, "resources/app/package.json"), "utf8"),
    ).jipsaBuild,
    target = join(versions, build);
  mkdirSync(versions, { recursive: true });
  if (!existsSync(join(target, "Jipsa.exe"))) {
    const stage = mkdtempSync(join(versions, "."));
    cpSync(source, stage, { recursive: true });
    rmSync(target, { recursive: true, force: true });
    renameSync(stage, target);
  }
  writeFileSync(join(versions, ".current"), build);
  renameSync(join(versions, ".current"), join(versions, "current"));
  try {
    copyFileSync(join(target, "jipsa-launcher.exe"), launcher);
  } catch {
    throw Error("Quit Jipsa completely and run this again.");
  }
  if (!process.env.JIPSA_APPS)
    execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Programs')+'\\Jipsa.lnk');$s.TargetPath=$env:JIPSA_TARGET;$s.Save()",
      ],
      { env: { ...process.env, JIPSA_TARGET: launcher } },
    );
  console.log("Installed: " + target);
  process.exit(0);
}

const programs = join(homedir(), "Applications"),
  name = "Jipsa.app",
  target = join(programs, name),
  previous = join(programs, ".Jipsa.previous.app"),
  source = resolve(
    "build/.electron-stage",
    "Jipsa-" + process.platform + "-" + process.arch,
    name,
  );
function requireStopped() {
  const running = execFileSync("/bin/ps", ["-axo", "comm="], {
    encoding: "utf8",
  })
    .split("\n")
    .some((line) =>
      [target, previous].some((app) => line.includes(app + "/Contents/")),
    );
  if (running)
    throw Error(
      "Quit Jipsa completely and run this again. A running app is never replaced.",
    );
}
if (!existsSync(source)) throw Error("Run npm run package first.");
requireStopped();
mkdirSync(programs, { recursive: true });
const tmp = mkdtempSync(join(programs, ".Jipsa.installing.")),
  stage = join(tmp, name);
try {
  execFileSync("/usr/bin/ditto", [source, stage]);
  execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", stage]);
  requireStopped();
  const replaced = join(tmp, "replaced");
  if (existsSync(target)) renameSync(target, replaced);
  try {
    renameSync(stage, target);
  } catch (error) {
    if (existsSync(replaced)) renameSync(replaced, target);
    throw error;
  }
  if (existsSync(replaced)) {
    rmSync(previous, { recursive: true, force: true });
    renameSync(replaced, previous);
  }
  const pending = pendingBuild({ JIPSA_APPS: programs });
  if (existsSync(pending)) renameSync(pending, join(tmp, "older"));
  for (const claim of claimedBuilds(pending))
    renameSync(claim, join(tmp, basename(claim)));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
execFileSync(
  "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister",
  ["-f", target],
);
console.log(
  "Installed: " + target + "\nThe previous app was kept for rollback.",
);
