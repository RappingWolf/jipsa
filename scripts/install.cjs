const {
  cpSync,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
} = require("node:fs");
const { join, resolve } = require("node:path");
const { homedir } = require("node:os");
const { execFileSync } = require("node:child_process");
function swap(pending, target, previous) {
  if (existsSync(previous)) rmSync(previous, { recursive: true, force: true });
  if (existsSync(target)) renameSync(target, previous);
  try {
    renameSync(pending, target);
  } catch (error) {
    if (existsSync(previous)) renameSync(previous, target);
    throw error;
  }
}
if (process.platform === "win32") {
  const source = resolve(`build/.electron-stage/Jipsa-win32-${process.arch}`),
    programs = join(
      process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"),
      "Programs",
    ),
    target = join(programs, "Jipsa"),
    pending = join(programs, ".Jipsa.installing");
  if (!existsSync(source)) throw Error("Run npm run package first.");
  if (
    execFileSync("tasklist", ["/FI", "IMAGENAME eq Jipsa.exe"], {
      encoding: "utf8",
    }).includes("Jipsa.exe")
  )
    throw Error(
      "Quit Jipsa completely and run this again. A running app is never replaced.",
    );
  if (existsSync(pending)) rmSync(pending, { recursive: true, force: true });
  cpSync(source, pending, { recursive: true });
  swap(pending, target, join(programs, ".Jipsa.previous"));
  execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Programs')+'\\Jipsa.lnk');$s.TargetPath=$env:JIPSA_TARGET;$s.Save()",
    ],
    { env: { ...process.env, JIPSA_TARGET: join(target, "Jipsa.exe") } },
  );
  console.log(
    "Installed: " + target + "\nThe previous app was kept for rollback.",
  );
  process.exit(0);
}
const source = resolve(
  `build/.electron-stage/Jipsa-darwin-${process.arch}/Jipsa.app`,
);
const target = join(homedir(), "Applications", "Jipsa.app");
if (!existsSync(source)) throw Error("Run npm run package first.");
const processes = execFileSync("/bin/ps", ["-axo", "command="], {
  encoding: "utf8",
}).split("\n");
if (
  processes.some((line) =>
    /Jipsa(\.previous)?\.app\/Contents\/MacOS\//.test(line),
  )
)
  throw Error(
    "Quit Jipsa completely and run this again. A running app is never replaced.",
  );
mkdirSync(join(homedir(), "Applications"), { recursive: true });
const pending = join(homedir(), "Applications", ".Jipsa.installing.app");
const previous = join(homedir(), "Applications", ".Jipsa.previous.app");
if (existsSync(pending)) rmSync(pending, { recursive: true, force: true });
try {
  execFileSync("/usr/bin/ditto", [source, pending]);
  execFileSync("/usr/bin/codesign", [
    "--verify",
    "--deep",
    "--strict",
    pending,
  ]);
  swap(pending, target, previous);
  execFileSync(
    "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister",
    ["-f", target],
  );
  console.log(
    "Installed: " + target + "\nThe previous app was kept for rollback.",
  );
} catch (error) {
  if (existsSync(pending)) rmSync(pending, { recursive: true, force: true });
  throw error;
}
