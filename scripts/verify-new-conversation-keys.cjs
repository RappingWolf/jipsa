require("./hidden-windows.cjs");
const { app } = require("electron");
const { mkdtempSync, writeFileSync, chmodSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-new-conversation-"));
process.env.JIPSA_DATA_DIR = dataDir;
let window;
const timeout = setTimeout(
  () => finish(Error("new conversation verification timed out")),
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
  await new Workspace(repo).dispatch("session", {
    agent: "claude",
    cwd: dataDir,
  });
  repo.close();
  const fixture = join(dataDir, "echo-cli");
  writeFileSync(
    fixture,
    `#!${resolve("node_modules/node/bin/node")}
process.stdin.setRawMode(true);
process.stdin.resume();
process.stdout.write('\\x1b[?1049h\\x1b[?1004h\\x1b[H\\x1b[2JREADY ');
process.stdin.on('data', data => process.stdout.write(data.toString('hex')));
`,
  );
  chmodSync(fixture, 0o700);
  require("../dist/packages/agents").executable = () => fixture;
  app.once("browser-window-created", (_, win) => {
    window = win;
    win.webContents.once("did-finish-load", async () => {
      try {
        win.webContents.debugger.attach("1.3");
        await win.webContents.debugger.sendCommand(
          "Emulation.setFocusEmulationEnabled",
          { enabled: true },
        );
        await win.webContents.executeJavaScript(`(async () => {
          const pause = ms => new Promise(r => setTimeout(r, ms));
          const assert = (value, message) => { if (!value) throw Error(message); };
          const wait = async (predicate, message) => {
            for (let i = 0; i < 1800; i++) { if (predicate()) return; await pause(20); }
            throw Error(message);
          };
          await wait(() => build && listing.sessions.length && !refreshPromise, 'app not ready');
          const { session } = await rpc('session', { agent: 'claude', cwd: ${JSON.stringify(dataDir)} });
          await selectSession(session.id);
          await launch();
          const term = terminalSessions.get(selected).term;
          const received = () => {
            const b = term.buffer.active;
            const text = Array.from({length: b.length}, (_, i) => b.getLine(i)?.translateToString(true)).join('');
            return text.includes('READY ') ? text.slice(text.indexOf('READY ') + 6).replace(/1b5b(49|4f)/g, '') : null;
          };
          await wait(() => term.buffer.active.type === 'alternate' && received() !== null, 'the new conversation did not start');
          if (navigator.platform.startsWith('Mac')) {
            const board = () => $('terminal-area').dataset.work;
            const press = (target, key) => target.dispatchEvent(new KeyboardEvent('keydown', {key, metaKey: true, bubbles: true, cancelable: true}));
            const { work } = await rpc('create_work', { title: '뒤로가기', brief: 'b', references: [] });
            await refresh();
            await pause(800);
            await openWorkBoard(work.id);
            await wait(() => board() === work.id, 'the Work board did not open');
            await pause(800);
            press(document.body, '[');
            await wait(() => !board() && selected === session.id, 'back from the board did not return to the conversation');
            press(document.body, ']');
            await wait(() => board() === work.id, 'forward did not return to the board');
            press(document.body, '[');
            await wait(() => !board() && selected === session.id, 'back again did not return to the conversation');
            term.focus();
            const before = received();
            press(term.textarea, ']');
            await wait(() => board() === work.id, 'forward did not work while the cursor was in the conversation');
            press(document.body, '[');
            await wait(() => !board() && selected === session.id, 'the conversation did not come back');
            await pause(300);
            assert(received() === before, 'the back and forward keys reached the CLI: ' + JSON.stringify(received()));
          }
          term.focus();
          const command = (key, code) => term.textarea.dispatchEvent(new KeyboardEvent('keydown', {key, code, metaKey: true, ctrlKey: !navigator.platform.startsWith('Mac'), bubbles: true, cancelable: true}));
          command('z', 'KeyZ');
          await wait(() => received().includes('1f'), 'Command-Z in a conversation made a moment ago did not reach Claude as its undo key; it received ' + JSON.stringify(received()));
          command('f', 'KeyF');
          await wait(() => document.querySelector('.conversation-find:not([hidden])'), 'the find shortcut in a conversation made a moment ago did not open the conversation find');
          document.querySelector('.conversation-find input').dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
          const pasted = new ClipboardEvent('paste', {clipboardData: new DataTransfer(), bubbles: true, cancelable: true});
          pasted.clipboardData.setData('text/plain', 'p');
          term.textarea.dispatchEvent(pasted);
          assert(pasted.defaultPrevented, 'pasted text would also stay in the hidden input box, where it breaks Korean composition until the terminal loses focus');
          if (navigator.platform.startsWith('Mac')) {
            $('conversation-dock').click();
            await wait(() => dock.term && listing.sessions.find(item => item.id === dock.sid)?.runtime === 'running', 'the side terminal did not start');
            const shown = () => { const b = dock.term.buffer.active; return Array.from({length: b.length}, (_, i) => b.getLine(i)?.translateToString(true)).join('\\n'); };
            await wait(() => shown().includes('READY'), 'the side terminal showed nothing');
            dock.term.input('A');
            await wait(() => shown().includes('41'), 'the side terminal did not take input');
            dock.term.textarea.dispatchEvent(new KeyboardEvent('keydown', {key: 'z', code: 'KeyZ', metaKey: true, bubbles: true, cancelable: true}));
            await wait(() => /41(1b5b49)?1f/.test(shown()), 'Command-Z in the side terminal did not reach the shell as undo (Ctrl+_); it received ' + JSON.stringify(shown().trim()));
            const hex = text => Array.from(new TextEncoder().encode(text), byte => byte.toString(16).padStart(2, '0')).join('');
            Object.defineProperty(dock, 'input', { get: () => true, set() {}, configurable: true });
            try {
              const quiet = () => shown().replace(/1b5b(49|4f)/g, '');
              const side = quiet();
              await insertIntoConversation(null, session.id, true, 'card reply');
              await wait(() => received().includes(hex('card reply')), 'text sent to a chosen conversation did not reach it; it received ' + JSON.stringify(received()));
              const sent = received().length;
              await insertMacroShortcut(macroItems[0].id);
              await wait(() => received().length > sent, 'a macro did not reach the conversation while a side shell had the focus');
              await pause(200);
              assert(quiet() === side, 'text for the AI went into the side shell that had the focus');
            } finally {
              delete dock.input;
              dock.input = false;
            }
          }
        })()`);
        console.log(
          JSON.stringify({
            result: "pass",
            checks: [
              "back and forward move between the conversation and the Work board, also with the cursor in the conversation, and the CLI gets no key",
              "in a conversation made a moment ago, before the list shows it, Command-Z reaches Claude as its undo key",
              "and the find shortcut opens the conversation find",
              "Command-Z in the side terminal reaches the shell as its line editor's undo",
              "text sent to a chosen conversation and a macro reach the conversation, not a side shell that has the focus",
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
