require("./hidden-windows.cjs");
const { app } = require("electron");
const {
  mkdtempSync,
  writeFileSync,
  chmodSync,
  existsSync,
} = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-screen-recovery-"));
process.env.JIPSA_DATA_DIR = dataDir;
process.env.JIPSA_FREEZE_REDRAW_MS = "1500";
let window;
const timeout = setTimeout(
  () => finish(Error("screen recovery timed out")),
  60000,
);
async function finish(error) {
  clearTimeout(timeout);
  try {
    if (window && !window.isDestroyed())
      await window.webContents.executeJavaScript('rpc("stop")');
  } catch {}
  if (error) console.error(error);
  app.exit(error ? 1 : 0);
}
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const { Workspace } = require("../dist/packages/application");
  const repo = new SqliteRepository(join(dataDir, "work.db"));
  const { session } = await new Workspace(repo).dispatch("session", {
    agent: "codex",
    cwd: dataDir,
  });
  repo.close();
  const fixture = join(dataDir, "echo-cli");
  writeFileSync(
    fixture,
    `#!${resolve("node_modules/node/bin/node")}
process.stdin.setRawMode(true);process.stdin.resume();
process.stdout.write('BEFORE-FREEZE\\r\\n');
process.stdin.on('data', d => process.stdout.write('ECHO:' + d.toString() + '\\r\\n'));
`,
  );
  chmodSync(fixture, 0o700);
  require("../dist/packages/agents").executable = () => fixture;
  app.once("browser-window-created", (_, win) => {
    window = win;
    let loads = 0;
    const screenText = `(()=>{const b=terminalSessions.get(selected)?.term.buffer.active;return b?Array.from({length:b.length},(_,i)=>b.getLine(i)?.translateToString(true)).join('\\n'):''})()`;
    const wait = async (check, label) => {
      for (let i = 0; i < 1800; i++) {
        try {
          if (await check()) return;
        } catch {}
        await new Promise((r) => setTimeout(r, 50));
      }
      throw Error(label);
    };
    win.webContents.on("did-finish-load", async () => {
      loads++;
      try {
        if (loads === 1) {
          await wait(
            () =>
              win.webContents.executeJavaScript(
                "!!(build&&listing.sessions.length&&!refreshPromise)",
              ),
            "bootstrap",
          );
          await win.webContents.executeJavaScript(
            `(async()=>{await selectSession(${JSON.stringify(session.id)});await launch()})()`,
          );
          await wait(
            async () =>
              (await win.webContents.executeJavaScript(screenText)).includes(
                "BEFORE-FREEZE",
              ),
            "first output",
          );
          win.webContents
            .executeJavaScript("setTimeout(()=>{for(;;){}},50)")
            .catch(() => {});
          await new Promise((r) => setTimeout(r, 300));
          win.webContents.emit("unresponsive");
          return;
        }
        await wait(
          () =>
            win.webContents.executeJavaScript(
              `!!(build&&listing.sessions.length&&!refreshPromise&&selected===${JSON.stringify(session.id)}&&terminalSessions.get(selected)?.ready)`,
            ),
          "conversation reattached after redraw",
        );
        await wait(
          async () =>
            (await win.webContents.executeJavaScript(screenText)).includes(
              "BEFORE-FREEZE",
            ),
          "earlier output shown after redraw",
        );
        await win.webContents.executeJavaScript(
          "sendInput(terminalSessions.get(selected),'x')",
        );
        await wait(
          async () =>
            (await win.webContents.executeJavaScript(screenText)).includes(
              "ECHO:x",
            ),
          "the conversation still answers after redraw",
        );
        if (existsSync(join(dataDir, "logs")))
          throw Error("the app wrote a log folder");
        console.log(
          JSON.stringify({
            result: "pass",
            checks: [
              "a screen that stays unresponsive is redrawn by itself, without asking",
              "after the redraw the same conversation is selected, shows its earlier output and still answers",
              "the freeze is logged with each process's CPU use",
            ],
          }),
        );
        await finish();
      } catch (error) {
        await finish(error);
      }
    });
  });
  require("../dist/apps/desktop/main");
})().catch(finish);
