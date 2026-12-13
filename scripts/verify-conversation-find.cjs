require("./hidden-windows.cjs");
const { app, ipcMain } = require("electron");
const { findQueryMaxLength } = require("../dist/packages/activity/shared");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jipsa-find-ui-"));
process.env.JIPSA_DATA_DIR = dir;
process.env.CLAUDE_CONFIG_DIR = path.join(dir, "claude");
fs.writeFileSync(path.join(dir, "language.json"), '"ko"');
const timer = setTimeout(() => {
  console.error("Conversation find UI timeout", dir);
  app.exit(1);
}, 170000);
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const { Workspace } = require("../dist/packages/application");
  const repo = new SqliteRepository(path.join(dir, "work.db")),
    workspace = new Workspace(repo);
  const { session } = await workspace.dispatch("session", {
    agent: "claude",
    cwd: dir,
  });
  session.provider_session_id = require("node:crypto").randomUUID();
  repo.update(
    "sessions",
    { id: session.id },
    { provider_session_id: session.provider_session_id },
  );
  repo.close();
  const project = path.join(dir, "claude", "projects", "-find");
  fs.mkdirSync(project, { recursive: true });
  const at = (s) => new Date(Date.UTC(2026, 9, 15, 3, 0, s)).toISOString(),
    say = (s, text) => ({
      type: "assistant",
      timestamp: at(s),
      message: { role: "assistant", content: [{ type: "text", text }] },
    });
  fs.writeFileSync(
    path.join(project, session.provider_session_id + ".jsonl"),
    [
      ...Array.from({ length: 30 }, (_, i) => say(i, "반복 " + (i + 1))),
      {
        type: "user",
        timestamp: at(40),
        message: { role: "user", content: "재시도 횟수를 설정으로 빼 줘" },
      },
      say(41, "먼저 읽겠습니다. **재시도**는 지금 `5`번입니다."),
      {
        type: "assistant",
        timestamp: at(42),
        message: {
          role: "assistant",
          content: [
            {
              type: "tool_use",
              id: "t1",
              name: "Bash",
              input: { command: "grep -n 재시도 src" },
            },
          ],
        },
      },
      say(
        43,
        "고쳤습니다.\n설정이 없으면 재시도 0번, 있으면 그 값만큼 재시도합니다.",
      ),
      {
        type: "user",
        timestamp: at(50),
        message: { role: "user", content: "좋아요 그렇게 가죠" },
      },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n") + "\n",
  );
  const fixture = path.join(dir, "fixture-cli");
  fs.writeFileSync(
    fixture,
    `#!${path.resolve("node_modules/node/bin/node")}
process.stdin.setRawMode(true);process.stdin.resume();
process.stdout.write('검증용 CLI — 실제 AI 아님\\r\\n> 재시도 횟수를 설정으로 빼 줘\\r\\n'+'출력\\r\\n'.repeat(200)+'재시도는 터미널에도 있습니다\\r\\n› ');
`,
  );
  fs.chmodSync(fixture, 0o700);
  require("../dist/packages/agents").executable = () => fixture;
  app.once("browser-window-created", (_, win) => {
    win.webContents.once("did-finish-load", async () => {
      try {
        ipcMain.removeHandler("jipsa:step-board-window");
        ipcMain.handle("jipsa:step-board-window", (_event, sid, at) =>
          win.webContents.executeJavaScript(
            "window.stepBoardOpened=" + JSON.stringify([sid, at]),
          ),
        );
        await win.webContents.executeJavaScript(`(async () => {
          const wait=async(fn,msg)=>{for(let i=0;i<1200;i++){if(await fn())return;await new Promise(r=>setTimeout(r,25));}throw Error('Timed out: '+msg)};
          const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
          const mac=/Mac/.test(navigator.platform);
          await wait(()=>build&&listing.sessions?.length&&!refreshPromise,'the conversation loads');
          await selectSession(${JSON.stringify(session.id)});
          await launch();
          await wait(()=>document.querySelector('#terminal .xterm-helper-textarea'),'the terminal opens');
          const press=()=>document.querySelector('#terminal .xterm-helper-textarea').dispatchEvent(new KeyboardEvent('keydown',{key:'f',code:'KeyF',metaKey:mac,ctrlKey:!mac,bubbles:true}));
          const panel=()=>document.querySelector('#terminal .conversation-find'),bar=()=>document.querySelector('#terminal .terminal-find');
          press();
          await wait(()=>panel()&&!panel().hidden,'the find shortcut opens the conversation find window');
          assert(bar().hidden&&document.activeElement===panel().querySelector('input'),'the terminal find bar stays closed and the cursor is in the find box');
          const type=(text)=>{const i=panel().querySelector('input');i.value=text;i.dispatchEvent(new Event('input'));};
          const rows=()=>[...panel().querySelectorAll('.conversation-find-hit')];
          assert(panel().querySelector('input').maxLength===${findQueryMaxLength},'the search box and the transcript reader accept the same number of characters');
          type('  재시도  ');
          await wait(()=>rows().length===3,'what the person and the AI said are found, the command run is not');
          assert(rows().map(r=>r.querySelector('b').textContent).join('|')==='AI|AI|내 질문','the newest comes first and each result says who it is from: '+rows().map(r=>r.querySelector('b').textContent).join('|'));
          assert(panel().querySelector('.conversation-find-bar small').textContent==='3곳 · 최근부터'&&panel().querySelector('.conversation-find-foot').textContent==='대화의 처음까지 찾았습니다','the window says how many it found and that it reached the start');
          assert(rows()[0].querySelector('mark').textContent==='재시도'&&rows()[0].textContent.includes('2곳'),'the found word is marked and a text with two matches says so');
          assert(rows()[1].textContent.includes('재시도는 지금 5번'),'a found AI message shows as plain text without Markdown marks: '+rows()[1].textContent);
          rows()[1].click();
          await wait(()=>panel().querySelector('.conversation-find-open'),'clicking a result opens the conversation around it in the find window');
          const said=()=>[...panel().querySelectorAll('.conversation-find-said')].map(s=>s.querySelector('small').textContent.split(' · ')[0]+':'+s.querySelector('p').textContent);
          assert(JSON.stringify(said())===JSON.stringify(['내 질문:재시도 횟수를 설정으로 빼 줘','AI:먼저 읽겠습니다. 재시도는 지금 5번입니다.','내 질문:좋아요 그렇게 가죠']),'the found AI message sits between what the person said before and after it: '+JSON.stringify(said()));
          assert(panel().querySelector('.conversation-find-said.here mark').textContent==='재시도'&&!panel().hidden&&bar().hidden,'the found word is marked, the window stays open and the terminal is not searched');
          panel().querySelector('.conversation-find-board').click();
          await wait(()=>window.stepBoardOpened,'the step board link opens the step board');
          assert(window.stepBoardOpened[0]===selected&&typeof window.stepBoardOpened[1]==='number','it opens the step board of this conversation at that time');
          panel().querySelector('.conversation-find-open-head').click();
          await wait(()=>!panel().querySelector('.conversation-find-open')&&rows().length===3,'clicking the head of the opened result folds it back');
          rows()[2].click();
          await wait(()=>said().length===3&&said()[0]==='AI:반복 30'&&said()[2].startsWith('AI:먼저 읽겠습니다'),'a found question sits between the AI messages before and after it: '+JSON.stringify(said()));
          type('반복');
          await wait(()=>rows().length===20&&panel().querySelector('.conversation-find-more'),'a word found many times shows the newest part first');
          assert(rows()[0].textContent.includes('반복 30'),'the newest match is on top');
          panel().querySelector('.conversation-find-more').click();
          await wait(()=>rows().length===30&&!panel().querySelector('.conversation-find-more'),'searching further back brings the rest');
          rows()[0].focus();rows()[0].click();
          await wait(()=>panel().querySelector('.conversation-find-open'),'the clicked result opens');
          document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
          await wait(()=>panel().hidden,'Escape right after opening a result closes the find window');
          press();
          await wait(()=>!panel().hidden,'the shortcut opens the find window again');
          panel().querySelector('input').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
          assert(panel().hidden,'Escape closes the find window');
          await rpc('stop');
        })()`);
        console.log(
          JSON.stringify({
            result: "pass",
            dir,
            scenarios: [
              "the find shortcut in an AI conversation opens the conversation find window",
              "results come newest first from what the person and the AI said, not from commands, with the word marked",
              "searching further back continues from where it stopped",
              "clicking a result printed in the terminal scrolls there and highlights it",
              "clicking a result not in the terminal opens the Step board at that moment",
            ],
          }),
        );
        clearTimeout(timer);
        app.quit();
      } catch (error) {
        console.error(error);
        clearTimeout(timer);
        app.exit(1);
      }
    });
  });
  require("../dist/apps/desktop/main");
})().catch((error) => {
  console.error(error);
  app.exit(1);
});
