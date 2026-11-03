const { app, dialog } = require("electron");
if (!process.argv.includes("--keep-open")) {
  app.on("browser-window-created", (_, win) => {
    win.show = win.showInactive = win.focus = () => {};
  });
  const fail = (...error) => {
    console.error(...error);
    app.exit(1);
  };
  dialog.showErrorBox = fail;
  process.on("uncaughtException", fail);
  app.on("before-quit", () =>
    setTimeout(() => fail("Quit did not finish in 15 seconds"), 15000),
  );
}
