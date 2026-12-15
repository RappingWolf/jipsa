const {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
} = require("node:fs");
const { basename, join, resolve } = require("node:path");
const { homedir } = require("node:os");
const { execFileSync } = require("node:child_process");
const {
  windows,
  pendingBuild,
  claimedBuilds,
} = require("../dist/packages/platform");

const programs = windows
    ? join(
        process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"),
        "Programs",
      )
    : join(homedir(), "Applications"),
  name = windows ? "Jipsa" : "Jipsa.app",
  target = join(programs, name),
  previous = join(
    programs,
    windows ? ".Jipsa.previous" : ".Jipsa.previous.app",
  ),
  source = resolve(
    "build/.electron-stage",
    "Jipsa-" + process.platform + "-" + process.arch,
    windows ? "" : name,
  );
function requireStopped() {
  const running = windows
    ? execFileSync("tasklist", ["/FI", "IMAGENAME eq Jipsa.exe"], {
        encoding: "utf8",
      }).includes("Jipsa.exe")
    : execFileSync("/bin/ps", ["-axo", "comm="], { encoding: "utf8" })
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
  if (windows) {
    cpSync(source, stage, { recursive: true });
    if (!existsSync(join(stage, "Jipsa.exe"))) throw Error("Missing Jipsa.exe");
  } else {
    execFileSync("/usr/bin/ditto", [source, stage]);
    execFileSync("/usr/bin/codesign", [
      "--verify",
      "--deep",
      "--strict",
      stage,
    ]);
  }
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
if (windows) {
  execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Programs')+'\\Jipsa.lnk');$s.TargetPath=$env:JIPSA_TARGET;$s.Save()",
    ],
    { env: { ...process.env, JIPSA_TARGET: join(target, "Jipsa.exe") } },
  );
} else {
  execFileSync(
    "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister",
    ["-f", target],
  );
}
console.log(
  "Installed: " + target + "\nThe previous app was kept for rollback.",
);
