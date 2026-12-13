require("./hidden-windows.cjs");
const { app } = require("electron");
const { mkdtempSync, writeFileSync, chmodSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-terminal-stream-"));
process.env.JIPSA_DATA_DIR = dataDir;
let window;
const timeout = setTimeout(
  () => finish(Error("terminal verification timed out")),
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
  const fixture = join(dataDir, "stream-cli");
  writeFileSync(
    fixture,
    `#!${resolve("node_modules/node/bin/node")}
process.stdin.setRawMode(true);
process.stdin.resume();
let sequence = 0;
process.stdout.on('resize', () => process.stdout.write('\\r\\nSIZE:' + process.stdout.columns + 'x' + process.stdout.rows));
const timer = setInterval(() => process.stdout.write('\\r\\nT:' + Date.now() + ':' + sequence++ + ' 한글 출력'), 30);
process.stdin.on('data', data => {
  if (data.toString().includes('FRAME')) {
    clearInterval(timer);
    process.stdout.write('\\x1b[?2026h\\r\\nFRAME_PART');
    setTimeout(() => process.stdout.write('\\rFRAME_DONE\\r\\n\\x1b[?2026l'), 100);
  } else if (data.toString().includes('MANY')) {
    for (let i = 0; i < 3000; i++) process.stdout.write('\\r\\nMANY:' + i + ' https://example.com/' + i);
  } else process.stdout.write('\\r\\nINPUT:' + data.toString('hex') + '\\r\\n');
});
`,
  );
  chmodSync(fixture, 0o700);
  require("../dist/packages/agents").executable = () => fixture;
  app.once("browser-window-created", (_, win) => {
    window = win;
    win.webContents.once("did-finish-load", async () => {
      try {
        const result = await win.webContents.executeJavaScript(`(async () => {
          const pause = ms => new Promise(r => setTimeout(r, ms));
          const assert = (value, message) => { if (!value) throw Error(message); };
          const wait = async predicate => {
            for (let i = 0; i < 3000; i++) { if (predicate()) return; await pause(20); }
            throw Error('terminal condition timed out');
          };
          await wait(() => build && listing.sessions.length && !refreshPromise);
          await selectSession(${JSON.stringify(session.id)});
          await launch();
          const state = terminalSessions.get(selected), term = state.term;
          const lines = () => {
            const b = term.buffer.active;
            return Array.from({length:b.length}, (_, i) => b.getLine(i)?.translateToString()).join('\\n');
          };
          const delays = [], seen = new Set();
          const listener = term.onRender(() => {
            const b = term.buffer.active;
            for (let i = Math.max(0, b.baseY + b.cursorY - 5); i <= b.baseY + b.cursorY; i++) {
              const match = b.getLine(i)?.translateToString().match(/T:(\\d+):(\\d+)/);
              if (match && !seen.has(match[2])) {
                seen.add(match[2]);
                delays.push(Date.now() - Number(match[1]));
              }
            }
          });
          await pause(1500);
          term.input('한글\\t\\r');
          await state.inputQueue;
          await wait(() => lines().includes('INPUT:ed959ceab880090d'));
          await pause(1000);
          listener.dispose();
          delays.sort((a, b) => a - b);
          const p95 = delays[Math.floor(delays.length * .95)];
          assert(delays.length > 40 && p95 < 250, 'PTY output to visible render latency: '+JSON.stringify({samples:delays.length,p95,max:Math.max(...delays)}));
          const originalWrite = term.write.bind(term);
          let delayed = false;
          term.write = (data, callback) => originalWrite(data, () => {
            if (delayed) return callback?.();
            delayed = true;
            setTimeout(callback, 150);
            selectSession(${JSON.stringify(session.id)});
          });
          await pause(1000);
          term.write = originalWrite;
          const ids = [...lines().matchAll(/T:\\d+:(\\d+)/g)].map(m => m[1]);
          assert(delayed && ids.length === new Set(ids).size, 'reselection duplicated output');
          const tail = Number(ids.at(-1));
          await wait(() => lines().includes(':' + (tail + 5) + ' 한글 출력'));
          state.host.dispatchEvent(new Event('wheel'));
          term.scrollToTop();
          const later = Number([...lines().matchAll(/T:\\d+:(\\d+)/g)].at(-1)[1]) + 5;
          await wait(() => lines().includes(':' + later + ' 한글 출력'));
          assert(term.buffer.active.viewportY === 0, 'streaming moved history viewport');
          state.scroll.bottom();
          let partialRendered = false;
          const frames = term.onRender(() => { if (lines().includes('FRAME_PART')) partialRendered = true; });
          term.input('FRAME');
          await wait(() => lines().includes('FRAME_DONE'));
          await pause(100);
          frames.dispose();
          assert(!partialRendered, 'incomplete synchronized frame was displayed');
          let reply = '';
          const replies = term.onData(data => reply += data);
          await new Promise(r => term.write('\\x1b[?2026$p', r));
          replies.dispose();
          assert(reply === '\\x1b[?2026;2$y', 'synchronized output capability response');
          const sizes = () => [...lines().matchAll(/SIZE:(\\d+x\\d+)/g)].map(m => m[1]).slice(-2).join();
          const cols = term.cols, rows = term.rows;
          outputController.abort();
          await state.outputWrite;
          state.cursor = Number.MAX_SAFE_INTEGER;
          await selectSession(${JSON.stringify(session.id)});
          await wait(() => sizes() === cols + 'x' + (rows - 1) + ',' + cols + 'x' + rows);
          assert(term.rows === rows, 'terminal size restored after redraw');
          term.resize(77, rows);
          await wait(() => sizes().endsWith('77x' + rows));
          term.input('MANY');
          await wait(() => lines().includes('MANY:2999'));
          const linkScans = [0], scanLinks = terminalLinksForLine;
          terminalLinksForLine = (...args) => { linkScans[0]++; return scanLinks(...args); };
          const drawn = [], write = Terminal.prototype.write;
          Terminal.prototype.write = function (data, callback) { drawn.push(this.cols); return write.call(this, data, callback); };
          outputController.abort();
          await state.outputWrite;
          terminalSessions.delete(selected);
          term.dispose();
          await selectSession(${JSON.stringify(session.id)});
          await wait(() => terminalSessions.get(selected).ready);
          Terminal.prototype.write = write;
          terminalLinksForLine = scanLinks;
          assert(linkScans[0] < 3000, 'links were rescanned on every scroll while replaying: ' + linkScans[0]);
          assert(drawn.includes(77) && drawn.every(c => c === cols || c === 77), 'first open replays at the sizes the output was drawn at: ' + [...new Set(drawn)]);
          const shown = terminalSessions.get(selected).term, before = shown.cols;
          assert(shown.options.fontSize === 14 && shown.options.fontFamily.startsWith('"D2Coding"'), 'terminal starts in D2Coding 14px');
          const token = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
          assert(document.documentElement.dataset.theme === 'clear' && token('--surface') === '#ffffff' && token('--accent') === '#28604d', 'app starts in the clear theme');
          (s=>{s.value='latte';s.dispatchEvent(new Event('change'))})($('settings-theme'));
          assert(document.documentElement.dataset.theme === 'latte' && token('--bg') === '#e6e9ef' && localStorage.getItem('jipsa.view.theme') === 'latte', 'view menu switches and keeps the theme');
          document.querySelector('[data-view="jipsa.view.terminalSize:16"]').click();
          await wait(() => shown.cols < before);
          assert(shown.options.fontSize === 16 && shown.options.fontFamily.startsWith('"D2Coding"') , 'view menu changes the terminal size');
          assert(!document.querySelector('[data-view^="jipsa.view.heading:"]') && [...document.querySelectorAll('h1, h2, .decision-work')].every(e => getComputedStyle(e).fontFamily === getComputedStyle(document.body).fontFamily), 'titles and Work names use the one app font, with no separate heading font setting');
          const fonts = [...document.querySelectorAll('[data-view^="jipsa.view.terminalFont:"]')].map(item => item.dataset.view.split(':')[1]);
          const canvas = document.createElement('canvas').getContext('2d');
          for (const font of fonts) {
            document.querySelector('[data-view="jipsa.view.terminalFont:' + font + '"]').click();
            await wait(() => shown.options.fontFamily === terminalView().fontFamily);
            canvas.font = '16px ' + shown.options.fontFamily;
            const cells = text => canvas.measureText(text).width / canvas.measureText('a').width;
            assert(cells('한글') === 4 && cells('│─“”→·…•') === 8, font + ' draws Hangul in two cells and symbols in one: ' + [cells('한글'), cells('│─“”→·…•')]);
          }
          localStorage.setItem('jipsa.view.terminalFont', 'menlo');
          drawSettings();
          assert(fonts.join() === 'd2coding,nanum' && shown.options.fontFamily.startsWith('"NanumGothicCoding"') && terminalView().fontFamily.startsWith('"D2Coding"') && document.querySelector('[data-view="jipsa.view.terminalFont:d2coding"]').getAttribute('aria-checked') === 'true', 'view menu switches between the two Korean-safe terminal fonts and an old choice falls back to D2Coding');
          const shownSizes = () => [...Array.from({length: shown.buffer.active.length}, (_, i) => shown.buffer.active.getLine(i)?.translateToString()).join('\\n').matchAll(/SIZE:(\\d+)x\\d+/g)].map(m => Number(m[1]));
          const narrow = shown.cols, resized = shownSizes().length;
          document.getElementById('toggle-nav').click();
          await wait(() => shown.cols > narrow && shownSizes().at(-1) === shown.cols);
          await pause(1500);
          assert(!shownSizes().slice(resized).includes(shown.cols - 1), 'widening resizes the CLI without a one-column redraw: ' + shownSizes().slice(resized));
          const fallback = '\\x1b[38;2;238;238;238;48;2;68;68;68m';
          await new Promise(done => shown.write('\\r\\n' + fallback + '\\x1b[K\\x1b[1;2m› \\x1b[22m색상 확인\\x1b[0m', done));
          shown.scrollToBottom();
          const prompt = () => [...shown.element.querySelectorAll('.xterm-rows span')].find(s => s.textContent.includes('색상 확인'));
          await wait(() => prompt());
          assert(getComputedStyle(prompt()).color === getComputedStyle(document.documentElement).color, 'a late Codex probe left the history prompt in dark mode');
          return { samples:delays.length, p95_ms:p95, max_ms:Math.max(...delays), duplicate_output:0, ordered_korean_tab_enter:true, scroll_preserved:true, partial_frames:0, redraw_after_truncated_restore:true, replay_at_drawn_sizes:true, view_menu:true, theme_switch:true, korean_safe_terminal_fonts:true, widening_resizes_without_a_one_column_redraw:true };
        })()`);
        console.log(JSON.stringify({ result: "pass", ...result, dataDir }));
        clearTimeout(timeout);
        if (!process.argv.includes("--keep-open")) await finish();
      } catch (error) {
        await finish(error);
      }
    });
  });
  require("../dist/apps/desktop/main");
})().catch(finish);
