require("./hidden-windows.cjs");
const { app, shell } = require("electron");
const external = [];
shell.openExternal = async (url) => {
  external.push(url);
};
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jipsa-board-ask-ui-"));
process.env.JIPSA_DATA_DIR = dir;
process.env.CLAUDE_CONFIG_DIR = path.join(dir, "claude");
const timer = setTimeout(() => {
  console.error("Board ask UI timeout", dir);
  app.exit(1);
}, 170000);
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const { Workspace } = require("../dist/packages/application");
  const repo = new SqliteRepository(path.join(dir, "work.db")),
    workspace = new Workspace(repo);
  const { work } = await workspace.dispatch("create_work", {
    title: "기보 질문 검증",
    brief: "b",
    references: [],
  });
  const { session } = await workspace.dispatch("session", {
    agent: "claude",
    cwd: dir,
    work_id: work.id,
  });
  session.provider_session_id = require("node:crypto").randomUUID();
  repo.update(
    "sessions",
    { id: session.id },
    { provider_session_id: session.provider_session_id },
  );
  repo.close();
  const project = path.join(dir, "claude", "projects", "-board-ask");
  fs.mkdirSync(project, { recursive: true });
  const transcript = path.join(project, session.provider_session_id + ".jsonl");
  const t0 = Date.UTC(2026, 9, 15, 3, 0, 0);
  const at = (s) => new Date(t0 + s * 1000).toISOString();
  const read = path.join(dir, "a.ts");
  fs.writeFileSync(
    transcript,
    [
      {
        type: "user",
        timestamp: at(0),
        message: { role: "user", content: "보드를 고쳐 주세요" },
      },
      {
        type: "assistant",
        timestamp: at(2),
        message: {
          role: "assistant",
          content: [
            {
              type: "tool_use",
              id: "r1",
              name: "Read",
              input: { file_path: read },
            },
          ],
        },
      },
      {
        type: "user",
        timestamp: at(3),
        message: {
          role: "user",
          content: [{ type: "tool_result", tool_use_id: "r1", content: "x" }],
        },
        toolUseResult: { file: { content: "x", startLine: 1, totalLines: 1 } },
      },
      {
        type: "assistant",
        timestamp: at(5),
        message: {
          role: "assistant",
          stop_reason: "end_turn",
          content: [{ type: "text", text: "고쳤습니다" }],
        },
      },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n") + "\n",
  );
  const fixture = path.join(dir, "fixture-cli"),
    seen = path.join(dir, "seen.jsonl");
  fs.writeFileSync(
    fixture,
    `#!${path.resolve("node_modules/node/bin/node")}
let input = "";
if (!process.argv.includes("--print")) {
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdout.write("> 보드를 고쳐 주세요\\r\\n" + "출력\\r\\n".repeat(200));
} else process.stdin.on("data", (d) => (input += d)).on("end", () => {
  require("node:fs").appendFileSync(${JSON.stringify(seen)}, JSON.stringify({ args: process.argv.slice(2), input }) + "\\n");
  process.stdout.write("복제본 답: **a.ts를 읽었습니다**");
});
`,
  );
  fs.chmodSync(fixture, 0o700);
  require("../dist/packages/agents").executable = () => fixture;
  const asked = () =>
    fs
      .readFileSync(seen, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
  const check = (ok, message) => {
    if (!ok) throw Error(message);
  };
  app.once("browser-window-created", (_, win) => {
    const js = (code, target = win) =>
      target.webContents.executeJavaScript(code);
    const wait = `const wait=async(fn)=>{for(let i=0;i<1200;i++){if(await fn())return;await new Promise(r=>setTimeout(r,25));}throw Error('Timed out '+($('alert')?.textContent||''))};const assert=(ok,msg)=>{if(!ok)throw Error(msg)};`;
    win.webContents.once("did-finish-load", async () => {
      try {
        await js(
          `(async()=>{${wait} await wait(()=>build&&listing.sessions?.length&&!refreshPromise)})()`,
        );
        await js("window.jipsa.setLanguage('ko')");
        await new Promise((resolve) => {
          win.webContents.once("did-finish-load", resolve);
          win.webContents.reload();
        });
        await js(
          `(async()=>{${wait} await wait(()=>build&&listing.sessions?.length&&!refreshPromise)})()`,
        );
        await js(`(async()=>{${wait}
          await selectSession(${JSON.stringify(session.id)});
          document.querySelector('#dock-pane .side-switch [data-side="step-board"]').click();
          await wait(()=>stepBoardState.session===selected&&stepBoardState.boards.length===1);
          assert($('document-split').dataset.pane==='step-board'&&$('conversation-dock').getAttribute('aria-pressed')==='true','the side pane switch opens the board');
          const road=$('step-board-svg').querySelector('.step-board-road'),stroke=getComputedStyle(road).stroke;
          document.documentElement.dataset.theme='latte';
          assert(getComputedStyle(road).stroke!==stroke,'board drawing follows the theme');
          document.documentElement.dataset.theme='github';
          await wait(()=>!$('step-board-ask').hidden&&$('step-board-ask-label').textContent.includes('1판 전체'));
          $('step-board-ask-text').value='판 전체에 쓰던 질문';
          $('step-board-ask-text').dispatchEvent(new Event('input'));
          stepBoardSeekStep(0);
          await wait(()=>$('step-board-ask-label').textContent.includes('1번째 단계'));
          assert($('step-board-ask-text').value==='','a question written for one board shows on another step');
          $('step-board-ask-send').click();
          await new Promise(r=>setTimeout(r,400));
          assert(!$('step-board-ask-answer').childElementCount&&!$('step-board-ask-send').disabled,'asking with an empty box added a question line: '+$('step-board-ask-answer').textContent);
          $('step-board-ask-text').value='왜 a.ts를 읽었나요';
          $('step-board-ask-send').click();
          await wait(()=>$('step-board-ask-send').disabled);
          await wait(()=>$('step-board-ask-answer').textContent.includes('a.ts를 읽었습니다'));
          assert($('step-board-ask-answer').querySelector('strong'),'markdown answer');
          assert(!$('step-board-ask-send').disabled,'send stays disabled');
          assert($('step-board-ask-text').value==='','the sent question stays in the box');
          $('step-board-ask-text').value='그다음은 무엇을 했나요';
          $('step-board-ask-send').click();
          await wait(()=>$('step-board-ask-answer').querySelectorAll('.step-board-answer').length===2);
          assert($('step-board-ask-answer').textContent.includes('왜 a.ts를 읽었나요'),'asking again removed the first question and answer');
          await launch();
          await wait(()=>terminal.buffer.active.length>200&&!document.querySelector('#terminal .terminal-find:not([hidden])'));
          await wait(()=>document.querySelector('.step-board-chick.wave'));
          await new Promise(r=>setTimeout(r,1000));
          const board=$('step-board-svg'),chick=board.querySelector('.step-board-chick .bw').getBoundingClientRect();
          const turn=board.querySelector('.step-board-tile.turn'),labels=[...turn.querySelectorAll('text')].map(t=>t.getBoundingClientRect());
          assert(chick.top>=labels[0].bottom&&chick.bottom<=labels[1].top,'the waiting chick fits between the turn heading and its label');
          assert(board.querySelector('.step-board-tile.read')?.textContent.includes('파일 읽기')&&board.textContent.includes('1번 · '),'the file action and ordinal are visible on the board');
          assert(!board.textContent.includes($('step-board-talk').querySelector('.step-board-question').textContent),'the board does not repeat the question above the path');
          assert($('step-board-talk').querySelector('.step-board-me')&&![...$('step-board-talk').querySelectorAll('button')].some(b=>/터미널/.test(b.textContent)),'the step board question has no show-in-terminal link');
          await rpc('stop');
        })()`);
        await js(`(async()=>{${wait}
          const {stepBoardDraw}=await import('./step-board/index.js');
          const {stepBoardKinds,stepBoardClock}=await import('./step-board/model.js');
          const saved={...stepBoardState},board=$('step-board-svg'),rows=$('step-board-steps'),detail=$('step-board-detail');
          const command=(id,started,ended,ok)=>({id,kind:'command',title:'echo '+id,started,ended,ok});
          const replay=(record,time,pick=null)=>{
            Object.assign(stepBoardState,{boards:[record],index:0,time,pick,state:null,playing:false});
            stepBoardDraw();
          };
          const record={asked:0,question:'Replay',answered:12,answer:'Done',steps:[command('A',1,9,true),command('B',2,3,true)]};
          stepBoardState.details=new Map([['A',{text:'output A'}]]);
          replay(record,1.5);
          assert(rows.children[1].textContent.includes('시작 전')&&!rows.textContent.includes('✅'),'commands do not show a result before starting');
          replay(record,4,{tile:1});
          assert(board.querySelector('.step-board-tile.run')?.textContent.includes('2개'),'a short parallel command cannot finish the tile while the first command runs');
          assert(rows.children[0].textContent.includes('실행 중')&&rows.children[1].textContent.includes('실행함'),'the list follows each command at the replay cursor');
          assert(detail.querySelector('h4').textContent.split(stepBoardKinds.command.icon).length===2,'the expanded group shows its command icon once');
          assert(detail.querySelector('li')?.textContent.includes('실행 중')&&detail.querySelector('.step-board-times').textContent.includes('3초'),'the expanded group counts overlapping time once');
          replay(record,4,{tile:1,item:0});
          assert(detail.querySelector('.step-board-pill.run')&&!detail.textContent.includes('output A'),'the picked step is running and its result is still hidden');
          const band=stepBoardKinds.command.band;
          stepBoardKinds.command.band=['실행 확인','Verified'];
          replay(record,9,{tile:1,item:0});
          assert(board.querySelector('.step-board-tile.win')?.textContent.includes(stepBoardKinds.command.band[0])&&detail.textContent.includes('output A'),'the final command ends at its own time and uses the command label');
          stepBoardKinds.command.band=band;
          for(const [codexFormat,field,wrong] of [['app-server','aggregatedOutput','aggregated_output'],['transcript','aggregated_output','aggregatedOutput']]){
            replay({...record,codexFormat},9,{tile:1,item:0});
            detail.querySelector('.step-board-more').click();
            const footer=$('step-board-viewer-foot').textContent;
            assert(footer.includes(codexFormat)&&footer.includes(field)&&!footer.includes(wrong),'the viewer identifies the source of the recorded command: '+footer);
            $('step-board-viewer').close();
          }
          replay(record,9,{tile:1});
          assert(detail.querySelector('.step-board-times').textContent.includes(stepBoardClock(9))&&detail.querySelector('.step-board-times').textContent.includes('8초'),'the group ends at the last result');
          replay(record,2,{tile:1,item:0});
          assert(board.querySelector('.step-board-tile.run')&&!detail.textContent.includes('output A'),'seeking backwards restores the running state and hides the result');
          const failed={...record,steps:[command('A',1,9,false),record.steps[1]]};
          replay(failed,4);
          assert(board.querySelector('.step-board-tile.run')&&!rows.querySelector('.bad')&&$('step-board-segments').firstChild.title.includes('실행 중'),'replay does not reveal a future failure');
          replay(failed,9);
          assert(board.querySelector('.step-board-tile.fail')&&rows.querySelector('.bad'),'a failed command marks the finished group');
          replay({...record,steps:[{...command('C',1,7,false),kind:'edit',place:'README.md'}]},9);
          assert(board.querySelector('.step-board-tile.fail')&&rows.querySelector('.bad')&&$('step-board-segments').firstChild.dataset.progress==='fail','a failed file edit marks the tile, row and replay bar');
          replay(record,12);
          assert(board.textContent.includes('답변 완료')&&!board.textContent.includes('답 없음'),'a real answer is not labelled as missing');
          replay({...record,answer:null},12);
          assert(!board.querySelector('.step-board-tile.turn')&&!$('step-board-talk').querySelector('.step-board-reply')&&!$('step-board-chips').textContent.includes('✓'),'a cancelled prompt has no answer turn or completion mark');
          Object.assign(stepBoardState,saved);
          stepBoardDraw();
        })()`);
        const first = asked()[0];
        check(
          JSON.stringify(first.args.slice(0, 5)) ===
            JSON.stringify([
              "--resume",
              session.provider_session_id,
              "--fork-session",
              "--print",
              "--no-session-persistence",
            ]),
          "fork arguments " + JSON.stringify(first.args),
        );
        for (const part of [
          '1판("보드를 고쳐 주세요")',
          "- 1번째 단계 · 읽기 · " + read,
          "질문: 왜 a.ts를 읽었나요",
          transcript,
          "읽기만 하고 파일은 바꾸지 마세요",
        ])
          check(first.input.includes(part), "prompt lacks " + part);
        for (const part of [
          "질문: 왜 a.ts를 읽었나요",
          "답: 복제본 답: **a.ts를 읽었습니다**",
          "질문: 그다음은 무엇을 했나요",
        ])
          check(
            asked()[1].input.includes(part),
            "follow-up prompt lacks " + part,
          );
        const opened = new Promise((resolve) =>
          app.once("browser-window-created", (_, w) => resolve(w)),
        );
        await js("$('step-board-window').click()");
        const stepBoardWin = await opened;
        await new Promise((resolve) =>
          stepBoardWin.webContents.once("did-finish-load", resolve),
        );
        await js(
          `(async()=>{${wait}
          await wait(()=>stepBoardState.boards.length===1&&!$('step-board-ask').hidden);
          assert(!document.querySelector('.step-board-terminal'),'the separate board window has no terminal link');
          $('step-board-ask-text').value='이 판에서 무엇을 했나요';
          $('step-board-ask-send').click();
          await wait(()=>$('step-board-ask-answer').textContent.includes('a.ts를 읽었습니다'));
        })()`,
          stepBoardWin,
        );
        check(
          asked()[2].input.includes("질문: 이 판에서 무엇을 했나요"),
          "board window question",
        );
        const memo = await js(
          "rpc('memo_save',{content:'기보에서 연 메모'}).then(r=>r.note.id)",
        );
        check(
          (await js(
            `window.jipsa.open('jipsa://work/${memo}').then(()=>'sent',()=>'refused')`,
            stepBoardWin,
          )) === "refused",
          "the board window passes on only document, Task and note links",
        );
        check(
          (await js(
            "window.jipsa.open('https://example.test/board').then(()=>'sent',()=>'refused')",
            stepBoardWin,
          )) === "sent" && external.includes("https://example.test/board"),
          "the board window opens a web link in the browser",
        );
        await js(`window.jipsa.open('jipsa://memo/${memo}')`, stepBoardWin);
        await js(
          `(async()=>{${wait}
          await wait(()=>$('memos-dialog').open&&document.querySelector('#memos-dialog').textContent.includes('기보에서 연 메모'));
          $('memos-dialog').close();
        })()`,
        );
        stepBoardWin.close();
        fs.appendFileSync(
          transcript,
          [
            {
              type: "user",
              timestamp: at(10),
              message: { role: "user", content: "목록을 정리해 주세요" },
            },
            {
              type: "assistant",
              timestamp: at(11),
              message: {
                role: "assistant",
                content: [
                  {
                    type: "tool_use",
                    id: "r2",
                    name: "Read",
                    input: { file_path: path.join(dir, "b.ts") },
                  },
                ],
              },
            },
            {
              type: "user",
              timestamp: at(12),
              message: {
                role: "user",
                content: [
                  { type: "tool_result", tool_use_id: "r2", content: "y" },
                ],
              },
              toolUseResult: {
                file: { content: "y", startLine: 1, totalLines: 1 },
              },
            },
            {
              type: "assistant",
              timestamp: at(13),
              message: {
                role: "assistant",
                content: [
                  {
                    type: "tool_use",
                    id: "c2",
                    name: "Bash",
                    input: { command: "ls", description: "목록 보기" },
                  },
                ],
              },
            },
            {
              type: "user",
              timestamp: at(14),
              message: {
                role: "user",
                content: [
                  { type: "tool_result", tool_use_id: "c2", content: "a.ts" },
                ],
              },
              toolUseResult: { stdout: "a.ts", stderr: "", interrupted: false },
            },
            {
              type: "assistant",
              timestamp: at(15),
              message: {
                role: "assistant",
                stop_reason: "end_turn",
                content: [{ type: "text", text: "정리했습니다" }],
              },
            },
          ]
            .map((line) => JSON.stringify(line))
            .join("\n") + "\n",
        );
        const finds = `const tab=k=>document.querySelector('#step-board-finds [data-find="'+k+'"]'),rows=()=>[...$('step-board-found').querySelectorAll('.step-board-found-row')],marks=()=>[...$('step-board-steps').querySelectorAll('.step-board-mark')],show=async k=>{if(tab(k).getAttribute('aria-pressed')!=='true')tab(k).click();await wait(()=>!$('step-board-found').hidden&&$('step-board-found').dataset.find===k)},papers=()=>[...$('step-board-shelf').querySelectorAll('.step-board-note')],chip=()=>document.querySelector('#step-board-chips .selected'),type=async text=>{await wait(()=>document.activeElement?.classList.contains('step-board-note-field'));document.activeElement.value=text;document.activeElement.blur();await wait(()=>!document.querySelector('.step-board-note-field'))},starred=()=>[...$('step-board-svg').querySelectorAll('.step-board-tile')].filter(g=>[...g.querySelectorAll('text')].some(t=>t.textContent==='★')).length;`;
        win.setSize(1500, 940);
        win.webContents.debugger.attach("1.3");
        await win.webContents.debugger.sendCommand(
          "Emulation.setFocusEmulationEnabled",
          { enabled: true },
        );
        await js(`(async()=>{${wait}${finds}
          document.querySelector('#dock-pane .side-switch [data-side="step-board"]').click();
          await wait(()=>stepBoardState.boards.length===2&&tab('questions')?.textContent==='내 질문2');
          assert(tab('favorites').textContent==='즐겨찾기0'&&tab('notes').textContent==='메모0'&&$('step-board-found').hidden,'questions, favorites and notes sit on one line with their counts, also when empty: '+$('step-board-finds').textContent);
          await show('questions');
          assert(rows().map(b=>b.textContent).join('|')==='1판 · 보드를 고쳐 주세요|2판 · 목록을 정리해 주세요','my questions list '+rows().map(b=>b.textContent).join('|'));
          const chips=$('step-board-chips'),inView=()=>{const box=chips.getBoundingClientRect(),chip=chips.querySelector('.selected').getBoundingClientRect();return chip.left>=box.left-1&&chip.right<=box.right+1;};
          chips.style.width='min-content';
          chips.style.width=Math.round(chips.querySelector('button').getBoundingClientRect().width*1.5)+'px';
          rows()[0].click();
          await wait(()=>stepBoardState.index===0&&chip()?.textContent.startsWith('1판'));
          assert(chips.scrollWidth>chips.clientWidth&&inView(),'the row of boards moves to the chosen board when it is not the last one');
          rows()[1].click();
          await wait(()=>stepBoardState.index===-1&&marks().length===2);
          assert(inView(),'and back to the last board');
          chips.style.width='';
          assert(marks().every(m=>m.textContent==='☆'&&m.getAttribute('aria-pressed')==='false')&&!starred(),'no favorites yet');
          marks()[1].click();
          await wait(()=>tab('favorites').textContent==='즐겨찾기1'&&starred()===1);
          assert(marks()[1].textContent==='★'&&marks()[1].getAttribute('aria-pressed')==='true','the favorite step shows a filled star in the list and on its tile');
          const star=()=>document.querySelector('#step-board-finds .step-board-star');
          assert(star().textContent==='☆ 2판 즐겨찾기'&&!chip().textContent.includes('★'),'a whole board can be a favorite too: '+star().textContent);
          star().click();
          await wait(()=>tab('favorites').textContent==='즐겨찾기2'&&star().textContent==='★ 2판 즐겨찾기'&&star().getAttribute('aria-pressed')==='true'&&chip().querySelector('b').textContent.endsWith('★'));
          await show('favorites');
          assert(rows().length===2&&rows()[0].textContent.startsWith('★2판 전체')&&rows()[1].textContent.includes('목록 보기')&&rows()[1].textContent.includes('2판 · 목록을 정리해 주세요'),'favorites list the board and the step: '+rows().map(b=>b.textContent).join('|'));
          await show('questions');
          rows()[0].click();
          await wait(()=>stepBoardState.index===0&&$('step-board-finds').textContent.includes('☆ 1판 즐겨찾기'));
          await show('favorites');
          rows()[1].click();
          await wait(()=>stepBoardState.index===-1&&$('step-board-steps').querySelector('li:nth-child(2) > button.selected'));
          const command=$('step-board-detail'),cboxes=()=>[...command.querySelectorAll('.step-board-box')].map(b=>[b.querySelector('small').textContent,b.querySelector('pre').textContent]);
          await wait(()=>cboxes().length===2);
          assert(JSON.stringify([command.querySelector('.step-board-who h4').textContent,command.querySelector('.step-board-who small').textContent,...cboxes()])===JSON.stringify(['명령 실행함','목록 보기',['명령','ls'],['결과','a.ts']]),'the favorite opens its step, a command with its description, the command and its result: '+command.textContent);
          assert(/^앞 단계 끝 \\d\\d:\\d\\d:12 → 💭 1초 생각 → \\d\\d:\\d\\d:13 시작$/.test(command.querySelector('.step-board-meta').textContent),'a later step says when the step before it ended: '+command.querySelector('.step-board-meta').textContent);
          const pop=()=>[...$('step-board-pop').querySelectorAll('button')];
          await wait(()=>{if($('step-board-pop').hidden)return false;const under=$('step-board-pop').getBoundingClientRect(),tile=$('step-board-svg').querySelector('.step-board-tile.selected')?.getBoundingClientRect();return tile&&pop().map(b=>b.textContent).join('|')==='★ 즐겨찾기|+ 메모'&&under.top>=tile.bottom&&under.top<tile.bottom+20&&Math.abs(under.left+under.width/2-tile.left-tile.width/2)<3;});
          const actionBox=$('step-board-pop').getBoundingClientRect(), boardBox=$('step-board-svg').getBoundingClientRect();
          assert(actionBox.left>=boardBox.left&&actionBox.right<=boardBox.right&&actionBox.bottom<=boardBox.bottom,'the actions under a tile stay on the board and clear of replay controls');
          $('step-board-play').click();
          await wait(()=>stepBoardState.playing&&$('step-board-pop').hidden);
          $('step-board-live').click();
          await wait(()=>!stepBoardState.playing&&!$('step-board-pop').hidden);
          assert($('step-board-shelf').hidden&&!chip().querySelector('.step-board-piece'),'no notes yet, so the board keeps its full width');
          document.querySelector('#step-board-finds .step-board-add').click();
          await type('판 전체 메모');
          await wait(()=>papers().length===1&&tab('notes').textContent==='메모1');
          assert(papers()[0].textContent.includes('2판 전체')&&papers()[0].textContent.includes('판 전체 메모')&&chip().querySelectorAll('.step-board-piece').length===1,'a note on the board sticks beside it and a paper piece shows on the row of boards: '+papers()[0].textContent);
          pop()[1].click();
          await type('단계 메모');
          await wait(()=>papers().length===2&&$('step-board-svg').querySelectorAll('.step-board-tile-note').length===1);
          assert(papers()[1].querySelector('.step-board-n').textContent==='2'&&papers()[1].textContent.includes('목록 보기')&&papers()[1].textContent.includes('단계 메모'),'a note on a step carries the step number and name, and its tile gets a paper mark: '+papers()[1].textContent);
          const scene=document.querySelector('.step-board-scene'),beside=()=>{const s=$('step-board-shelf').getBoundingClientRect(),v=$('step-board-svg').getBoundingClientRect();return scene.clientWidth>=880?s.left>=v.right-1&&s.top<v.bottom:s.bottom<=v.top+1;};
          assert(scene.clientWidth<880&&beside(),'in the narrow side pane the notes sit above the board: '+scene.clientWidth);
          $('step-board-expand').click();
          await wait(()=>scene.clientWidth>=880&&beside(),'when wide the notes sit in the margin to the right of the board');
          $('step-board-expand').click();
          await wait(()=>scene.clientWidth<880);
          papers()[0].click();
          await type('고친 메모');
          await wait(()=>papers()[0].textContent.includes('고친 메모'),'pressing a note edits it in place');
          papers()[0].dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
          await wait(()=>papers()[0].querySelector('.step-board-note-tools [data-color="sky"]'));
          papers()[0].querySelector('.step-board-note-tools [data-color="sky"]').click();
          await wait(()=>papers()[0].dataset.color==='sky'&&chip().querySelector('.step-board-piece[data-color="sky"]'),'a right click changes the colour');
          await show('notes');
          const all=()=>[...$('step-board-found').querySelectorAll('.step-board-note')];
          assert(all().length===2&&$('step-board-found').querySelector('h5').textContent.startsWith('2판')&&all()[0].textContent.includes('고친 메모'),'the notes of the conversation are gathered by board: '+$('step-board-found').textContent);
          await show('questions');
          rows()[0].click();
          await wait(()=>stepBoardState.index===0&&$('step-board-shelf').hidden);
          await show('notes');
          all()[1].click();
          await wait(()=>stepBoardState.index===-1&&$('step-board-steps').querySelector('li:nth-child(2) > button.selected'),'a gathered note goes to its board and step');
          assert(!document.querySelector('.conversation-memo'),'step board notes do not float over the conversation');
          const kept=(await rpc('memo_list')).notes.filter(n=>n.board!==null);
          assert(kept.length===2&&kept.some(n=>n.place==='2판 · 목록을 정리해 주세요'&&n.step===null)&&kept.some(n=>n.place.startsWith('2판 · 목록을 정리해 주세요 · 2. ')&&n.step),'each note is an ordinary memo that keeps its board, step and a readable place: '+kept.map(n=>n.place).join('|'));
        })()`);
        await new Promise((resolve) => {
          win.webContents.once("did-finish-load", resolve);
          win.webContents.reload();
        });
        await js(`(async()=>{${wait}${finds}
          await wait(()=>build&&listing.sessions?.length&&!refreshPromise);
          await selectSession(${JSON.stringify(session.id)});
          document.querySelector('#dock-pane .side-switch [data-side="step-board"]').click();
          await wait(()=>stepBoardState.boards.length===2&&tab('favorites')?.textContent==='즐겨찾기2'&&papers().length===2);
          assert(starred()===1&&chip().querySelector('b').textContent.endsWith('★')&&papers()[0].dataset.color==='sky','favorites and notes stay after the app reloads');
          const kept=JSON.parse(localStorage.getItem('jipsa.stepBoard.answers')||'[]');
          assert(kept.some(([key,items])=>key.startsWith(${JSON.stringify(session.id)}+'/')&&items.length>=2&&items[0].question==='왜 a.ts를 읽었나요'&&items.every(i=>i.answer)),'questions asked on the step board and their answers stay after the app reloads: '+JSON.stringify(kept).slice(0,200));
          marks()[1].click();
          await wait(()=>marks()[1].textContent==='☆'&&tab('favorites').textContent==='즐겨찾기1'&&!starred());
          window.confirm=()=>true;
          papers()[1].dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
          await wait(()=>papers()[1].querySelector('.step-board-note-tools button:last-child'));
          papers()[1].querySelector('.step-board-note-tools button:last-child').click();
          await wait(()=>papers().length===1&&tab('notes').textContent==='메모1'&&!$('step-board-svg').querySelector('.step-board-tile-note'),'a note can be removed from its right-click row');
        })()`);
        const press = async (selector) => {
          const at = await js(
            `(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`,
          );
          for (const type of ["mouseMoved", "mousePressed", "mouseReleased"])
            await win.webContents.debugger.sendCommand(
              "Input.dispatchMouseEvent",
              {
                type,
                ...at,
                button: type === "mouseMoved" ? "none" : "left",
                clickCount: type === "mouseMoved" ? 0 : 1,
              },
            );
        };
        const editing = `const field=()=>document.querySelector('#step-board-shelf .step-board-note-field'),row=()=>[...document.querySelectorAll('#step-board-shelf .step-board-note-tools button')].map(b=>b.dataset.color||b.textContent).join('|');`;
        await press("#step-board-shelf .step-board-note");
        await js(`(async()=>{${wait}${finds}${editing}
          await wait(()=>document.activeElement===field()&&row()==='yellow|pink|sky|green|purple|지우기');
          field().value='색 바꾼 메모';
        })()`);
        fs.writeFileSync(
          path.join(dir, "note-tools.png"),
          Buffer.from(
            (
              await win.webContents.debugger.sendCommand(
                "Page.captureScreenshot",
              )
            ).data,
            "base64",
          ),
        );
        await press(
          '#step-board-shelf .step-board-note-tools [data-color="green"]',
        );
        await js(`(async()=>{${wait}${finds}${editing}
          await wait(async()=>(await rpc('memo_list')).notes.some(n=>n.board!==null&&n.color==='green'));
          assert(document.activeElement===field()&&field().value==='색 바꾼 메모'&&papers()[0].dataset.color==='green','picking a colour while editing keeps the note open with what was typed');
          field().blur();
          await wait(()=>!field()&&papers()[0].textContent.includes('색 바꾼 메모')&&papers()[0].dataset.color==='green');
        })()`);
        await press("#step-board-shelf .step-board-note");
        await js(`(async()=>{${wait}${finds}${editing}
          await wait(()=>document.activeElement===field());
          const area=field();
          area.value='돌아와서 고친 메모';
          area.blur();
          area.focus();
          await wait(async()=>(await rpc('memo_list')).notes.some(n=>n.content==='돌아와서 고친 메모'));
          await new Promise(r=>setTimeout(r,300));
          if(area.isConnected){area.value='또 고친 메모';area.blur();await new Promise(r=>setTimeout(r,300));}
          assert($('alert').hidden&&!field()&&papers()[0].textContent.includes('돌아와서 고친 메모'),'a note whose field gets the focus back after its save ends its edit, so the next blur raises no conflict: '+$('alert').textContent);
        })()`);
        await press("#step-board-shelf .step-board-note");
        await js(
          `(async()=>{${wait}${editing} await wait(()=>document.activeElement===field()); window.confirm=()=>true;})()`,
        );
        await press(
          "#step-board-shelf .step-board-note-tools button:last-child",
        );
        await js(`(async()=>{${wait}${finds}${editing}
          await wait(async()=>!papers().length&&!(await rpc('memo_list')).notes.some(n=>n.board!==null));
          document.querySelector('#step-board-finds .step-board-add').click();
          await wait(()=>document.activeElement===field()&&row()==='yellow|pink|sky|green|purple|취소');
          field().value='버릴 메모';
        })()`);
        await press(
          '#step-board-shelf .step-board-note-tools [data-color="pink"]',
        );
        await js(`(async()=>{${wait}${finds}${editing}
          assert(document.activeElement===field()&&papers()[0].dataset.color==='pink','a new note takes the picked colour while it is written');
        })()`);
        await press(
          "#step-board-shelf .step-board-note-tools button:last-child",
        );
        await js(`(async()=>{${wait}${finds}${editing}
          await wait(()=>!field()&&!papers().length);
          await new Promise(r=>setTimeout(r,300));
          assert(!(await rpc('memo_list')).notes.some(n=>n.board!==null),'취소 drops the new note without saving it');
        })()`);
        const agents = path.join(
          project,
          session.provider_session_id,
          "subagents",
        );
        fs.mkdirSync(agents, { recursive: true });
        fs.writeFileSync(
          path.join(agents, "agent-a1.meta.json"),
          JSON.stringify({ toolUseId: "g1" }),
        );
        const prompt =
          "Read a.ts\nList the gaps\nKeep it short\nNo edits\nReport back";
        fs.writeFileSync(
          path.join(agents, "agent-a1.jsonl"),
          [
            {
              isSidechain: true,
              type: "user",
              timestamp: at(21),
              message: {
                role: "user",
                content: `<teammate-message teammate_id="team-lead" summary="Find gaps">\n${prompt}\n</teammate-message>`,
              },
            },
            {
              isSidechain: true,
              type: "assistant",
              timestamp: at(24),
              message: {
                role: "assistant",
                content: [
                  {
                    type: "tool_use",
                    id: "back",
                    name: "SubagentHandback",
                    input: { message: "No gaps" },
                  },
                ],
              },
            },
          ]
            .map((line) => JSON.stringify(line))
            .join("\n") + "\n",
        );
        fs.appendFileSync(
          transcript,
          [
            {
              type: "user",
              timestamp: at(20),
              message: { role: "user", content: "나눠서 맡겨 주세요" },
            },
            {
              type: "assistant",
              timestamp: at(21),
              message: {
                role: "assistant",
                content: [
                  {
                    type: "tool_use",
                    id: "g1",
                    name: "Agent",
                    input: {
                      name: "fixtures-a",
                      description: "Find gaps",
                      prompt,
                    },
                  },
                ],
              },
            },
            {
              type: "user",
              timestamp: at(22),
              message: {
                role: "user",
                content: [
                  { type: "tool_result", tool_use_id: "g1", content: "ok" },
                ],
              },
              toolUseResult: { isAsync: true, agentId: "a1" },
            },
            {
              type: "assistant",
              timestamp: at(26),
              message: {
                role: "assistant",
                stop_reason: "end_turn",
                content: [{ type: "text", text: "맡겼습니다" }],
              },
            },
          ]
            .map((line) => JSON.stringify(line))
            .join("\n") + "\n",
        );
        await js(`(async()=>{${wait}
          await refresh();
          await wait(()=>stepBoardState.boards.length===3&&stepBoardState.boards[2].steps[0]?.agent?.state==='done');
          stepBoardSeekStep(0);
          const detail=$('step-board-detail'),boxes=()=>[...detail.querySelectorAll('.step-board-box')].map(b=>[b.querySelector('small').textContent,b.querySelector('pre').textContent]);
          await wait(()=>detail.textContent.includes('Find gaps'));
          assert(JSON.stringify(boxes())===JSON.stringify([['시킨 일','Read a.ts\\nList the gaps\\nKeep it short\\nNo edits']]),'the detail shows the first lines of the prompt it was given: '+JSON.stringify(boxes()));
          const more=detail.querySelector('.step-board-box + .step-board-more');
          assert(more?.textContent==='전체 보기 · 5줄','the prompt opens in full: '+more?.textContent);
          const tile=[...$('step-board-svg').querySelectorAll('.step-board-tile.agent text')].map(t=>t.textContent);
          assert(tile.includes('fixtures-a')&&tile.includes('Find gaps'),'a delegated step draws the agent name and its description on two lines: '+tile.join('|'));
          const head=[detail.querySelector('.step-board-who h4').textContent,detail.querySelector('.step-board-who small').textContent,detail.querySelector('.step-board-pill').textContent];
          assert(JSON.stringify(head)===JSON.stringify(['fixtures-a에게 맡김','Find gaps','끝남 · 3초']),'the detail names who got the work, what it was and the agent own time: '+JSON.stringify(head));
          assert(/^질문 \\d\\d:\\d\\d:20 → 💭 1초 생각 → \\d\\d:\\d\\d:21 시작 · 단계 0개$/.test(detail.querySelector('.step-board-meta').textContent),'the first step says when it was asked, how long the AI thought and when it started: '+detail.querySelector('.step-board-meta').textContent);
          assert(detail.querySelector('.step-board-open')?.textContent==='🤖 fixtures-a 기보 보기 →'&&!detail.textContent.includes('가져오는 곳')&&!detail.querySelector('.step-board-times'),'the agent record opens from one button, without the source line or time boxes: '+detail.querySelector('.step-board-actions')?.textContent);
          assert(getComputedStyle($('step-board-svg')).zoom==='1','the board draws at full size');
          more.click();
          await wait(()=>$('step-board-viewer').open&&$('step-board-viewer-body').textContent.includes('Report back'));
          assert($('step-board-viewer-title').textContent==='🤖 fixtures-a에게 맡김','the full prompt view is headed by who got the work: '+$('step-board-viewer-title').textContent);
          $('step-board-viewer').close();
          detail.querySelector('.step-board-open').click();
          const me=()=>$('step-board-talk').querySelector('.step-board-me');
          await wait(()=>stepBoardState.agent?.id==='a1'&&me()?.querySelector('.step-board-question')?.textContent.startsWith('Read a.ts'));
          const record=[...me().querySelectorAll('small')].map(s=>s.textContent);
          assert(record[0].endsWith('에서 맡김 · fixtures-a · Find gaps')&&record[1]==='받은 지시','the agent record says who handed it over and labels the instruction it received: '+record.join('|'));
          assert(me().querySelector('.step-board-question').textContent==='Read a.ts\\nList the gaps\\nKeep it short\\nNo edits'&&me().querySelector('.step-board-more')?.textContent==='전체 보기 · 5줄','the agent record shows the instruction, not the agent name: '+me().textContent);
        })()`);
        console.log(
          JSON.stringify({
            result: "pass",
            dir,
            checks: [
              "board drawing follows the theme",
              "replay keeps overlapping commands running until the last result and distinguishes a cancelled prompt from an answer",
              "ask box follows the board and the picked step",
              "fork runs read-only without saving the copy",
              "prompt carries the board, step, question and transcript",
              "answer rendered as markdown",
              "asking again keeps earlier answers and passes them along",
              "each board and step keeps its own question draft",
              "neither step board window shows a terminal link",
              "separate board window asks too",
              "a web link in the separate board window opens in the browser",
              "my questions list jumps to its board; favorite steps and boards are listed, jump to their place and stay after a reload",
              "notes stick to a board or a step, beside the board when wide and above it when narrow, are gathered by board, and are ordinary memos",
              "questions and answers asked on the step board stay after a reload",
              "a delegated step shows the agent's name and description on its tile, and who got it, its own time and the prompt in its detail",
              "a command step shows its description, the command and its result, and the thinking time between the shown clock times",
              "an agent's record starts with who handed it over and the instruction it received",
              "the board draws at full size",
              "the bubble over the waiting chick sits below the time line",
              "while a note is edited its colours and 지우기 show under the text, a new note shows 취소, and real clicks on them work",
              "a note whose field gets the focus back after its save ends its edit, so the next blur raises no conflict",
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
