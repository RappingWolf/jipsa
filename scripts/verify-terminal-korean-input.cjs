require("./hidden-windows.cjs");
const { app } = require("electron");
const { mkdtempSync, writeFileSync, chmodSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-korean-input-"));
process.env.JIPSA_DATA_DIR = dataDir;
let window;
const timeout = setTimeout(
  () => finish(Error("Korean input verification timed out")),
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
  const fixture = join(dataDir, "echo-cli");
  writeFileSync(
    fixture,
    `#!${resolve("node_modules/node/bin/node")}
process.stdin.setRawMode(true);
process.stdin.resume();
process.stdout.write('\\x1b[?1004hREADY ');
process.stdin.on('data', data => process.stdout.write(data.toString('hex')));
`,
  );
  chmodSync(fixture, 0o700);
  require("../dist/packages/agents").executable = () => fixture;
  app.once("browser-window-created", (_, win) => {
    window = win;
    win.webContents.once("did-finish-load", async () => {
      try {
        const debug = win.webContents.debugger;
        debug.attach("1.3");
        const send = (method, params) => debug.sendCommand(method, params);
        const js = (code) => win.webContents.executeJavaScript(code);
        const pause = (ms) => new Promise((r) => setTimeout(r, ms));
        const assert = (value, message) => {
          if (!value) throw Error(message);
        };
        await send("Emulation.setFocusEmulationEnabled", { enabled: true });
        await js(`(async () => {
          const pause = ms => new Promise(r => setTimeout(r, ms));
          for (let i = 0; i < 300 && !(build && listing.sessions.length && !refreshPromise); i++) await pause(20);
          await selectSession(${JSON.stringify(session.id)});
          await launch();
          const term = terminalSessions.get(selected).term;
          window.received = () => {
            const b = term.buffer.active;
            const text = Array.from({length: b.length}, (_, i) => b.getLine(i)?.translateToString(true)).join('');
            return text.slice(text.indexOf('READY ') + 6);
          };
          for (let i = 0; i < 300 && !(term.modes.sendFocusMode && received() !== undefined && term.buffer.active.getLine(0)?.translateToString(true).includes('READY')); i++) await pause(20);
          term.focus();
        })()`);
        await pause(200);
        const typed = async (...steps) => {
          const key = { windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 };
          await send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...key });
          for (const [kind, text] of steps)
            await (kind === "commit"
              ? send("Input.insertText", { text })
              : send("Input.imeSetComposition", {
                  text,
                  selectionStart: text.length,
                  selectionEnd: text.length,
                }));
          await send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
          await pause(40);
        };
        const pressed = async (code, name) => {
          const key = {
            windowsVirtualKeyCode: code,
            nativeVirtualKeyCode: code,
            key: name,
            code: name,
          };
          await send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...key });
          await send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
          await pause(40);
        };
        const hex = (text) => Buffer.from(text).toString("hex");
        let seen = (await js("received()")).length;
        const expectReceived = async (text, message) => {
          let got = "";
          for (let i = 0; i < 600; i++) {
            got = (await js("received()")).slice(seen);
            if (got.length >= hex(text).length) break;
            await pause(20);
          }
          await pause(300);
          got = (await js("received()")).slice(seen);
          seen += got.length;
          assert(
            got === hex(text),
            message +
              ": the CLI received " +
              JSON.stringify(Buffer.from(got, "hex").toString()) +
              ", expected " +
              JSON.stringify(text),
          );
        };
        await js(
          "window.refocused=0;document.addEventListener('focusout',(event)=>{if(event.target===terminalSessions.get(selected).term.textarea&&!event.relatedTarget)window.refocused++},true)",
        );
        const resets = () => js("window.refocused");

        for (const [code, name, sequence] of [
          [39, "ArrowRight", "\x1b[C"],
          [37, "ArrowLeft", "\x1b[D"],
          [38, "ArrowUp", "\x1b[A"],
          [40, "ArrowDown", "\x1b[B"],
        ]) {
          await typed(["ime", "ㄱ"]);
          await typed(["commit", "ㄱ"]);
          await pressed(code, name);
          await typed(["ime", "ㅏ"]);
          await typed(["commit", "ㅏ"]);
          await pressed(code, name);
          await expectReceived(
            "ㄱ" + sequence + "ㅏ" + sequence,
            "a vowel committed with " +
              name +
              " after a lone consonant was lost",
          );
        }

        await typed(["ime", "ㅋ"]);
        await typed(["commit", "ㅋ"], ["ime", "ㅋ"]);
        await typed(["commit", "ㅋ"]);
        await send("Input.insertText", { text: " " });
        await pause(40);
        await typed(["ime", "ㅠ"]);
        await typed(["commit", "ㅠ"], ["ime", "ㅠ"]);
        await typed(["commit", "ㅠ"]);
        await expectReceived(
          "ㅋㅋ ㅠㅠ",
          "lone vowels typed after lone consonants were lost",
        );

        await typed(["ime", "ㅎ"]);
        await typed(["ime", "하"]);
        await typed(["ime", "한"]);
        await typed(["commit", "한"], ["ime", "ㄱ"]);
        await typed(["ime", "그"]);
        await typed(["ime", "글"]);
        await typed(["commit", "글"]);
        await expectReceived("한글", "ordinary syllables changed");

        await js(
          "(()=>{const box=terminalSessions.get(selected).term.textarea;box.setSelectionRange(box.value.length-1,box.value.length-1)})()",
        );
        await typed(["ime", "ㄴ"]);
        await typed(["ime", "나"]);
        await typed(["commit", "나"]);
        await expectReceived(
          "나",
          "a syllable typed after the input method moved the caret back sent an earlier syllable again",
        );
        assert(
          (await resets()) === 0,
          "ordinary typing was taken for a broken input method",
        );

        const keys = [..."ㅇㅣㄹㅓㅎㄱㅔ"];
        await typed(["ime", keys[0]]);
        for (let i = 1; i < keys.length; i++)
          await typed(["commit", keys[i - 1]], ["ime", keys[i]]);
        await typed(["commit", keys.at(-1)]);
        await expectReceived(
          keys.join(""),
          "noticing a broken input method lost text or reported a focus change to the CLI",
        );
        assert(
          await js(
            "document.activeElement === terminalSessions.get(selected).term.textarea",
          ),
          "noticing a broken input method moved the focus",
        );
        await pause(5200);
        const shortcut = {
          windowsVirtualKeyCode: 85,
          nativeVirtualKeyCode: 85,
          key: "ㅕ",
          code: "KeyU",
          modifiers: 2,
        };
        await send("Input.dispatchKeyEvent", {
          type: "rawKeyDown",
          ...shortcut,
        });
        await send("Input.dispatchKeyEvent", { type: "keyUp", ...shortcut });
        await expectReceived(
          "\x15",
          "Ctrl+U pressed in the Hangul layout did not reach the CLI as Ctrl+U",
        );
        assert(
          (await resets()) === 0,
          "a shortcut pressed in the Hangul layout was taken for a broken input method",
        );
        const bare = {
          windowsVirtualKeyCode: 68,
          nativeVirtualKeyCode: 68,
          key: "ㅇ",
          code: "KeyD",
        };
        await send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...bare });
        await send("Input.dispatchKeyEvent", { type: "keyUp", ...bare });
        await expectReceived(
          "ㅇ",
          "a jamo that went past the input method was lost or sent twice",
        );
        assert(
          (await resets()) === 1,
          "a jamo that went past the input method did not make the terminal take its input again",
        );
        assert(
          await js(
            "document.activeElement === terminalSessions.get(selected).term.textarea",
          ),
          "noticing a jamo that went past the input method moved the focus",
        );

        assert(
          await js(`(async()=>{
            await new Promise(r=>setTimeout(r,3200));
            const textarea=terminalSessions.get(selected).term.textarea;textarea.focus();
            const other=document.createElement('input');document.body.append(other);
            dispatchEvent(new FocusEvent('focus'));other.focus();
            await new Promise(r=>setTimeout(r,600));
            const kept=document.activeElement===other;other.remove();textarea.focus();return kept;
          })()`),
          "the terminal took the focus back from a box the person moved to right after the window came back",
        );
        console.log(
          JSON.stringify({
            result: "pass",
            checks: [
              "a lone consonant and a lone vowel each committed with an arrow key both reach the CLI, with the arrows, for all four arrows",
              "ㅋㅋ, a space and ㅠㅠ reach the CLI whole and are not taken for a broken input method",
              "ordinary syllables reach the CLI unchanged",
              "a syllable typed after an arrow key left the hidden input's caret before its end reaches the CLI as typed",
              "when every key is committed as its own jamo, every jamo reaches the CLI, the CLI gets no focus report and the focus stays in the terminal",
              "Ctrl+U pressed in the Hangul layout reaches the CLI and is not taken for a broken input method",
              "when the window comes back the terminal refreshes its input once, without taking the focus from a box the person moved to",
              "a jamo that arrives as a plain key, past the input method, is sent once and makes the terminal take its input again, without a focus report reaching the CLI",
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
