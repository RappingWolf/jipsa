const { app, BrowserWindow } = require("electron");
const { readFileSync, mkdtempSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
app.setPath("userData", mkdtempSync(join(tmpdir(), "jipsa-selection-")));
const timeout = setTimeout(() => app.exit(1), 170000);
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 900,
    height: 500,
    show: false,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  });
  try {
    await win.loadURL(
      "data:text/html,<html><body><input id='blur'><div id='terminal'></div></body></html>",
    );
    await win.webContents.insertCSS(
      readFileSync(
        join(__dirname, "../apps/desktop/renderer/style.css"),
        "utf8",
      ),
    );
    await win.webContents.insertCSS(
      readFileSync(join(__dirname, "../web/vendor/xterm.css"), "utf8"),
    );
    await win.webContents.executeJavaScript(
      readFileSync(join(__dirname, "../web/vendor/xterm.js"), "utf8"),
    );
    const theme = await win.webContents.executeJavaScript(
      `import(URL.createObjectURL(new Blob([${JSON.stringify(readFileSync(join(__dirname, "../dist/apps/desktop/renderer/terminal/appearance.js"), "utf8"))}], { type: "text/javascript" }))).then((m) => m.terminalTheme())`,
    );
    await win.webContents.executeJavaScript(
      `window.term = new Terminal({cols:50,rows:8,theme:${JSON.stringify(theme)}});term.open(document.getElementById('terminal'));`,
    );
    for (const focused of [true, false]) {
      const rect = await win.webContents.executeJavaScript(`(async()=>{
        await new Promise(r=>term.write('\\r\\x1b[31;47mSELECTED RED TEXT\\x1b[0m ordinary',r));
        ${focused ? "term.focus();" : "document.getElementById('blur').focus();"}
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        term.select(0,0,17);
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        if(term.getSelection()!=='SELECTED RED TEXT') throw Error('selection changed '+JSON.stringify(term.getSelection()));
        const screen=term.element.querySelector('.xterm-screen').getBoundingClientRect();
        return {x:Math.floor(screen.x),y:Math.floor(screen.y),width:Math.floor(screen.width*17/term.cols),height:Math.ceil(screen.height/term.rows)};
      })()`);
      const image = await win.webContents.capturePage(rect),
        pixels = image.toBitmap();
      const color = theme.selectionForeground
        .match(/\w\w/g)
        .map((x) => parseInt(x, 16));
      let dark = 0;
      for (let i = 0; i < pixels.length; i += 4)
        if (
          Math.abs(pixels[i] - color[2]) < 25 &&
          Math.abs(pixels[i + 1] - color[1]) < 25 &&
          Math.abs(pixels[i + 2] - color[0]) < 25
        )
          dark++;
      if (dark < 30)
        throw Error(
          "selected foreground hidden by background: " +
            JSON.stringify({ focused, dark }),
        );
    }
    console.log(
      JSON.stringify({
        selectedTextVisible: true,
        focusedAndInactive: true,
        ansiBackground: true,
        selectionPreserved: true,
      }),
    );
    clearTimeout(timeout);
    win.destroy();
    app.exit(0);
  } catch (e) {
    console.error(e);
    clearTimeout(timeout);
    win.destroy();
    app.exit(1);
  }
});
