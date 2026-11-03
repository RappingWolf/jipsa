require("./hidden-windows.cjs");
const { app } = require("electron");
const { mkdtempSync, readdirSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { DatabaseSync } = require("node:sqlite");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-upgrade-ui-"));
process.env.JIPSA_DATA_DIR = dataDir;
const timeout = setTimeout(() => app.exit(1), 170000);
(async () => {
  const {
    SqliteRepository,
    schemaVersion,
  } = require("../dist/packages/persistence");
  const { downgradeSql } = require("../dist/tests/electron/database");
  new SqliteRepository(join(dataDir, "work.db")).close();
  const db = new DatabaseSync(join(dataDir, "work.db"));
  db.exec(
    downgradeSql(
      21,
      "DROP TABLE session_guides; DROP TABLE document_reads; DROP TABLE document_paths;",
    ),
  );
  db.close();
  app.once("browser-window-created", (_event, win) => {
    win.webContents.once("did-finish-load", async () => {
      try {
        const shown = await win.webContents.executeJavaScript(`(async()=>{
          await new Promise(r=>setTimeout(r,1500));
          return $('alert').hidden?'':$('alert').textContent;
        })()`);
        const backups = readdirSync(dataDir).filter(
          (name) => name.startsWith("work.db.before-") && name.endsWith(".bak"),
        );
        if (
          backups.length !== 1 ||
          !backups[0].startsWith(`work.db.before-v${schemaVersion}-`) ||
          shown
        )
          throw Error("upgrade " + JSON.stringify({ shown, backups }));
        console.log(
          JSON.stringify({
            result: "pass",
            dataDir,
            checks: [
              "one backup for the whole upgrade",
              "the upgrade shows nothing on screen",
            ],
          }),
        );
        clearTimeout(timeout);
        app.quit();
      } catch (error) {
        console.error(error);
        clearTimeout(timeout);
        app.exit(1);
      }
    });
  });
  require("../dist/apps/desktop/main");
})().catch((error) => {
  console.error(error);
  app.exit(1);
});
