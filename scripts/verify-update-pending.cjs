require("./hidden-windows.cjs");
const { app } = require("electron");
const { spawnSync } = require("node:child_process");
const {
  existsSync,
  mkdirSync,
  mkdtempSync,
  writeFileSync,
} = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");

if (process.env.JIPSA_PENDING_CHILD) {
  app.once("browser-window-created", () => {
    writeFileSync(join(process.env.JIPSA_APPS, "window-opened"), "");
    app.exit(2);
  });
  setTimeout(() => app.exit(3), 20000);
  require("../dist/apps/desktop/main");
} else {
  const apps = mkdtempSync(join(tmpdir(), "jipsa-pending-")),
    dataDir = join(apps, "data"),
    pending = join(apps, ".Jipsa.installing.app"),
    target = join(apps, "Jipsa.app");
  mkdirSync(dataDir);
  writeFileSync(join(dataDir, "language.json"), '"ko"');
  mkdirSync(pending);
  writeFileSync(join(pending, "new"), "");
  mkdirSync(target);
  writeFileSync(join(target, "old"), "");
  const started = Date.now(),
    child = spawnSync(process.execPath, [__filename], {
      env: {
        ...process.env,
        JIPSA_PENDING_CHILD: "1",
        JIPSA_APPS: apps,
        JIPSA_DATA_DIR: dataDir,
        CLAUDE_CONFIG_DIR: join(dataDir, "claude"),
      },
      stdio: "inherit",
      timeout: 30000,
    });
  const fail = (message) => {
    console.error(message);
    app.exit(1);
  };
  if (existsSync(join(apps, "window-opened")) || child.status !== 0)
    fail(
      "Starting while a new build waits opened the old build (exit " +
        child.status +
        ")",
    );
  else {
    const swapped = () =>
      existsSync(join(target, "new")) &&
      existsSync(join(apps, ".Jipsa.previous.app", "old")) &&
      !existsSync(pending);
    const check = setInterval(() => {
      if (swapped()) {
        clearInterval(check);
        console.log(
          "The old build closed without a window and the new build took its place in " +
            (Date.now() - started) +
            " ms",
        );
        app.exit(0);
      } else if (Date.now() - started > 10000) {
        clearInterval(check);
        fail("The waiting new build did not take the old build's place");
      }
    }, 50);
  }
}
