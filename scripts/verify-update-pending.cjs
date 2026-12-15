require("./hidden-windows.cjs");
const {
  pendingBuild,
  windows,
  windowsBuilds,
} = require("../dist/packages/platform");
const { app } = require("electron");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const {
  existsSync,
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  unlinkSync,
  copyFileSync,
} = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");

if (process.env.JIPSA_PENDING_CHILD) {
  if (process.env.JIPSA_PENDING_CHILD === "locked") {
    const fs = require("node:fs"),
      rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      if (from === pendingBuild()) throw Error("File in use");
      return rename(from, to);
    };
  }
  app.once("browser-window-created", (_, window) => {
    window.webContents.once("did-finish-load", () => {
      writeFileSync(join(process.env.JIPSA_APPS, "window-opened"), "");
      app.exit(2);
    });
  });
  setTimeout(() => app.exit(3), 20000);
  require("../dist/apps/desktop/main");
} else {
  const apps = mkdtempSync(join(tmpdir(), "jipsa-pending-")),
    dataDir = join(apps, "data"),
    pending = pendingBuild({ JIPSA_APPS: apps }),
    target = join(apps, windows ? "Jipsa" : "Jipsa.app"),
    opened = join(apps, "window-opened"),
    start = (mode) =>
      spawnSync(process.execPath, [__filename], {
        env: {
          ...process.env,
          JIPSA_PENDING_CHILD: mode,
          JIPSA_APPS: apps,
          JIPSA_DATA_DIR: dataDir,
          CLAUDE_CONFIG_DIR: join(dataDir, "claude"),
        },
        stdio: "inherit",
        timeout: 30000,
      });
  mkdirSync(dataDir);
  writeFileSync(join(dataDir, "language.json"), '"ko"');
  if (windows) {
    const versions = windowsBuilds({ JIPSA_APPS: apps });
    mkdirSync(join(versions, "newer"), { recursive: true });
    copyFileSync(
      join(process.env.SystemRoot ?? "C:\\Windows", "System32", "where.exe"),
      join(versions, "newer", "Jipsa.exe"),
    );
    writeFileSync(join(versions, "current"), "newer");
    assert.equal(start("ready").status, 0);
    assert.ok(
      !existsSync(opened),
      "a start of an older build opens the build named current instead of a window",
    );
    unlinkSync(join(versions, "current"));
    assert.equal(start("ready").status, 2, "with no newer build the app opens");
    console.log(
      "An older build handed over to the build named current, and with none the app opened.",
    );
    app.exit(0);
    return;
  }
  mkdirSync(target);
  writeFileSync(join(target, "old"), "");
  const oldStage = join(
    apps,
    windows ? ".Jipsa.installing" : ".Jipsa.installing.app",
  );
  mkdirSync(oldStage);
  const opensOld = (mode) => {
    assert.equal(start(mode).status, 2, mode + " must leave the old app open");
    assert.ok(existsSync(opened) && existsSync(join(target, "old")));
    unlinkSync(opened);
  };
  opensOld("incomplete");
  mkdirSync(pending);
  writeFileSync(join(pending, "new"), "");
  opensOld("locked");
  assert.ok(existsSync(join(pending, "new")));
  const started = Date.now(),
    child = start("ready");
  assert.equal(child.status, 0);
  assert.ok(!existsSync(opened));
  const previous = join(
    apps,
    windows ? ".Jipsa.previous" : ".Jipsa.previous.app",
  );
  const check = setInterval(() => {
    if (
      existsSync(join(target, "new")) &&
      existsSync(join(previous, "old")) &&
      !existsSync(pending)
    ) {
      clearInterval(check);
      console.log(
        "Incomplete and locked updates opened the current build. A ready update kept the previous build and replaced it.",
      );
      app.exit(0);
    } else if (Date.now() - started > 10000) {
      clearInterval(check);
      console.error("The waiting new build did not take the old build's place");
      app.exit(1);
    }
  }, 50);
}
