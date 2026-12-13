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
      `import(URL.createObjectURL(new Blob([${JSON.stringify(readFileSync(join(__dirname, "../dist/apps/desktop/renderer/terminal/appearance.js"), "utf8"))}], { type: "text/javascript" }))).then((m) => { window.attachHistory = m.attachCodexHistory; return m.terminalTheme() })`,
    );
    await win.webContents.executeJavaScript(
      `window.term = new Terminal({cols:50,rows:8,allowProposedApi:true,theme:${JSON.stringify(theme)}});term.open(document.getElementById('terminal'));`,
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
    const history = await win.webContents
      .executeJavaScript(String.raw`(async () => {
      const render = data => new Promise(done => term.write(data, () =>
        requestAnimationFrame(() => requestAnimationFrame(done))));
      const bg = '48;2;68;68;68', fg = '38;2;238;238;238';
      const row = text => '\x1b[39;' + bg + 'm\x1b[K' + text + '\x1b[0m\r\n';
      const text = '\x1b[' + fg + ';' + bg + 'm';
      const content = row('') + row('\x1b[1;2m› \x1b[22m' + text + '질문') +
        row('  \x1b[38;5;12;' + bg + 'm[Image #1]' + text + ' 다음 줄') +
        row('') + '\x1b[' + fg + ';' + bg + 'mexample\x1b[0m\r\n' +
        '\x1b[48;2;249;249;249m\x1b[K\x1b[0m';
      const rows = term.element.querySelector('.xterm-rows').children;
      const style = i => getComputedStyle(rows[i].firstElementChild);
      const dark = 'rgb(68, 68, 68)';
      term.reset();
      await render(content);
      if(style(1).backgroundColor !== dark) throw Error('A shell colour changed');
      term.reset();
      attachHistory(term, '›');
      term.resize(75, 14);
      const image = '\x1b[38;2;121;180;249;' + bg + 'm';
      const files = [1,2,3,4].map(i => image + '\x1b[K  [Image #' + i + ']\x1b[0m\r\n').join('');
      await render(row('') + files + row('') +
        row(text + '\x1b[1;2m› \x1b[22m질문 ' + image + '[Image #5]') +
        row('') + '\r\n' + image + '  example\x1b[0m');
      const attachments = [...rows].flatMap(row => [...row.children])
        .filter(span => span.textContent.includes('[Image #'));
      if ([0,1,2,3,4,5,6,7].some(i => style(i).backgroundColor === dark) ||
          attachments.length !== 5 || attachments.some(s => getComputedStyle(s).color !== 'rgb(28, 100, 200)'))
        throw Error('Codex listed and inline attachments must use the light prompt palette');
      if (rows[6].firstElementChild.style.color)
        throw Error('The dim prompt must inherit the terminal foreground');
      if (style(9).backgroundColor !== dark || style(9).color !== 'rgb(121, 180, 249)')
        throw Error('Unrelated command output in the same colours was changed');
      term.reset();
      term.resize(50, 8);
      await render(content);
      const check = () => {
        if ([0,1,2,3].some(i => style(i).backgroundColor === dark))
          throw Error('Codex history used its dark fallback on a light terminal');
        if(getComputedStyle(rows[1].children[1]).color !== getComputedStyle(document.documentElement).color)
          throw Error('Pale message text on a light prompt');
        if(getComputedStyle(rows[2].children[1]).color === style(2).color ||
           style(4).backgroundColor !== dark) throw Error('Other ANSI colours changed');
      };
      check();
      term.select(2,1,4);
      if (term.getSelection().trim() !== '질문') throw Error('Copy changed the text');
      term.clearSelection();
      await render('\x1b[5;1H');
      check();
      term.resize(75, 8);
      await render('\x1b[5;1H');
      check();
      await render('\r\n'.repeat(5));
      if (!rows[0].textContent.includes('다음 줄') || style(0).backgroundColor === dark)
        throw Error('A continuation at the top of the viewport lost its prompt colour');
      term.scrollToTop();
      await render('\x1b[5;1H');
      check();
      return [0, 5].map(i=>{
        const rect = rows[i].getBoundingClientRect();
        return {x:Math.floor(rect.left + 10), y:Math.floor(rect.top + 5), width:2, height:2};
      });
    })()`);
    const [late, normal] = await Promise.all(
      history.map(async (rect) =>
        (await win.webContents.capturePage(rect)).toBitmap(),
      ),
    );
    if (!late.equals(normal))
      throw Error(
        "A late colour reply changed the submitted message background",
      );
    console.log(
      JSON.stringify({
        selectedTextVisible: true,
        codexHistory: true,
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
