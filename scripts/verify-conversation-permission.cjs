require("./hidden-windows.cjs");
const { app } = require("electron");
const { mkdtempSync, writeFileSync, chmodSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-permission-"));
process.env.JIPSA_DATA_DIR = dataDir;
let window;
const timeout = setTimeout(
  () => finish(Error("conversation permission verification timed out")),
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
    agent: "claude",
    cwd: dataDir,
  });
  repo.close();
  const fixture = join(dataDir, "options-cli");
  writeFileSync(
    fixture,
    `#!${resolve("node_modules/node/bin/node")}
process.stdin.setRawMode(true);
process.stdin.resume();
process.stdout.write('OPTIONS ' + process.argv.slice(2).join(' ') + ' END');
process.stdin.on('data', data => { if (data.toString().includes('q')) process.exit(0); });
`,
  );
  chmodSync(fixture, 0o700);
  require("../dist/packages/agents").executable = () => fixture;
  app.once("browser-window-created", (_, win) => {
    window = win;
    win.webContents.once("did-finish-load", async () => {
      try {
        await win.webContents.executeJavaScript(`(async () => {
          const pause = ms => new Promise(r => setTimeout(r, ms));
          const assert = (value, message) => { if (!value) throw Error(message); };
          const wait = async (predicate, message) => {
            for (let i = 0; i < 1800; i++) { if (predicate()) return; await pause(20); }
            throw Error(typeof message === 'function' ? message() : message);
          };
          await wait(() => build && listing.sessions.length && !refreshPromise, 'app not ready');
          await selectSession(${JSON.stringify(session.id)});
          const term = terminalSessions.get(selected).term;
          const screen = () => { const b = term.buffer.active; return Array.from({length: b.length}, (_, i) => b.getLine(i)?.translateToString(true)).join(''); };
          const started = () => /OPTIONS (.*) END/.exec(screen())?.[1];
          const choose = value => { $('terminal-permission').value = value; $('terminal-permission').dispatchEvent(new Event('change')); };
          const ended = () => !$('terminal-closed').hidden && !$('terminal-permission-field').hidden;

          await launch();
          await wait(() => started() !== undefined, 'the conversation did not start');
          assert(!/permission-mode/.test(started()), 'a conversation with no choice was started with a permission option: ' + started());
          assert(!$('terminal-status').dataset.permission, 'the status line names a permission nobody chose');
          term.input('q');
          await wait(ended, 'the closed conversation does not offer a permission choice under its open button');
          assert($('terminal-permission').value === '', 'the choice does not start as the CLI setting');
          assert($('terminal-open').compareDocumentPosition($('terminal-permission-field')) & Node.DOCUMENT_POSITION_FOLLOWING, 'the permission choice is not under the open button');

          choose('manual');
          $('terminal-open').click();
          await wait(() => /--resume \\S+ --permission-mode manual$/.test(started() ?? ''), () => 'opening with manual did not start Claude in that permission mode: ' + started());
          await wait(() => $('terminal-status').textContent.includes('Permission: manual'), () => 'the status line does not name the permission in use: ' + $('terminal-status').textContent);
          term.input('q');
          await wait(ended, 'the conversation did not close again');
          assert($('terminal-permission').value === 'manual', 'the conversation forgot its last permission');

          $('new-dialog').showModal?.();
          $('agent').value = 'claude'; $('agent').dispatchEvent(new Event('change'));
          assert($('permission').value === 'manual', 'a new conversation does not start from the last permission chosen');
          $('agent').value = 'codex'; $('agent').dispatchEvent(new Event('change'));
          assert($('permission').value === '' && [...$('permission').options].some(o => o.value === 'never · danger-full-access') && ![...$('permission').options].some(o => o.value === 'manual'), 'Codex is not offered its own approval and sandbox values');
          $('new-dialog').close();

          choose('bypassPermissions');
          $('terminal-open').click();
          await wait(() => /--permission-mode bypassPermissions$/.test(started() ?? ''), () => 'opening with bypassPermissions did not start Claude in that permission mode: ' + started());
          await wait(() => $('terminal-status').dataset.permission === 'wide' && $('terminal-status').textContent.includes('Permission: bypassPermissions'), 'the status line does not warn that everything is allowed');
          term.input('q');
          await wait(ended, 'the conversation did not close a third time');
        })()`);
        console.log(
          JSON.stringify({
            result: "pass",
            checks: [
              "a conversation with no choice starts with no permission option and follows the CLI's settings",
              "a closed conversation offers the permission choice under its open button, and remembers its last one",
              "a permission mode in Claude Code's own words reaches Claude, and the status line names the one in use, in the danger colour for bypassPermissions",
              "the last choice for that agent is the default in the new conversation window, and Codex is offered its own values",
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
