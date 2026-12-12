require("./hidden-windows.cjs");
const { app, shell, nativeImage } = require("electron");
const {
  mkdtempSync,
  writeFileSync,
  chmodSync,
  readFileSync,
} = require("node:fs");
const opened = [];
shell.openPath = async (path) => {
  opened.push(path);
  return "";
};
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-panel-ui-"));
process.env.JIPSA_DATA_DIR = dataDir;
const timeout = setTimeout(() => {
  console.error("UI verification timed out", dataDir);
  app.exit(1);
}, 170000);
(async () => {
  const picture =
    "data:image/png;base64," +
    nativeImage
      .createFromBitmap(
        Buffer.alloc(1600 * 400 * 4, Buffer.from([0x99, 0x66, 0x33, 0xff])),
        {
          width: 1600,
          height: 400,
        },
      )
      .toPNG()
      .toString("base64");
  const { SqliteRepository } = require("../dist/packages/persistence");
  const {
    Workspace,
    WorkDocuments,
    DocumentStatus,
  } = require("../dist/packages/application");
  const repo = new SqliteRepository(join(dataDir, "work.db")),
    workspace = new Workspace(repo),
    docs = new WorkDocuments(repo);
  const { work } = await workspace.dispatch("create_work", {
    title: "Jipsa 문서 패널 검증",
    brief: "격리된 시연 데이터",
    references: [],
  });
  const { work: other } = await workspace.dispatch("create_work", {
    title: "별도 업무",
    brief: "다른 업무",
    references: [],
  });
  const { session } = await workspace.dispatch("session", {
    agent: "claude",
    cwd: dataDir,
    work_id: work.id,
  });
  const columns = Array.from({ length: 24 }, (_, i) => i + 1),
    wideTable = [
      "| " + columns.map((n) => "열" + n).join(" | ") + " |",
      "|" + columns.map(() => "---").join("|") + "|",
      "| " + columns.map((n) => "값 " + n).join(" | ") + " |",
    ].join("\n");
  const spec = join(dataDir, "문서 관리 Spec.md"),
    terminal = join(dataDir, "터미널 입력 Spec.md");
  writeFileSync(spec, "# 문서 관리\n\n이전 요구");
  const first = docs.register(work.id, "spec", spec);
  writeFileSync(
    spec,
    "# 문서 관리\n\n## 목적\n여러 문서를 이름으로 구분합니다.\n\n- 대화 옆에서 열기\n- 문서별 버전 보존\n- 확대와 닫기\n\n| 대상 | 동작 |\n| --- | --- |\n| Spec | 독립 문서 |",
  );
  docs.register(work.id, "spec", spec);
  new DocumentStatus(repo).record(
    work.id,
    first.document_id,
    1,
    "ready",
    "v1 검토 확인",
    0,
    "user",
  );
  writeFileSync(
    terminal,
    "# 터미널 입력\n\n출력 중 입력 증상은 별도 진단 중입니다.\n\n카드 jipsa://task/2 참고\n\n주소 https://example.com/a/b을 뒤, 「https://example.com/c」 https://en.wikipedia.org/wiki/Foo_(bar)에서\n\n" +
      wideTable +
      "\n\n```mermaid\nflowchart LR\n  입력[키 입력] --> 터미널 --> 화면[화면에 표시]\n```\n\n```mermaid\nflowchart LR\n  깨진 -->\n```\n\n![넓은 그림](" +
      picture +
      ")",
  );
  const notes = docs.register(work.id, "spec", terminal);
  const page = join(dataDir, "흐름 보고서.html");
  writeFileSync(page, "<!doctype html><title>흐름</title><h1>첫 판</h1>");
  docs.register(work.id, "report", page);
  writeFileSync(
    page,
    '<!doctype html><title>흐름</title><a href="https://example.com/clicked" style="display:block;padding:40px">링크</a><h1>둘째 판</h1><img alt="넓은 그림" style="display:block;width:240px" src="' +
      picture +
      '"><a id="card" href="jipsa://task/2" style="display:block;padding:20px">카드</a><script>parent.postMessage({jipsaLink:"https://example.com/by-script"},"*");parent.postMessage({jipsaImage:{src:document.querySelector("img").src,alt:""}},"*")</script>',
  );
  const html = docs.register(work.id, "report", page);
  repo.close();
  writeFileSync(join(dataDir, "last-open.json"), JSON.stringify([session.id]));
  const fixture = join(dataDir, "test-cli");
  writeFileSync(
    fixture,
    '#!/bin/sh\nprintf "검증용 PTY — 실제 AI 아님\\r\\n› "\nwhile IFS= read -r line; do printf "입력 확인: %s\\r\\n› " "$line"; done\n',
  );
  chmodSync(fixture, 0o700);
  require("../dist/packages/agents").executable = () => fixture;
  app.once("browser-window-created", (_, win) => {
    win.webContents.on("console-message", (event) =>
      console.log("renderer:", event.message),
    );
    win.webContents.once("did-finish-load", async () => {
      try {
        await win.webContents.executeJavaScript(`(async()=>{
      const wait=async(p)=>{for(let i=0;i<720;i++){if(await p())return;await new Promise(r=>setTimeout(r,25));}throw Error('UI wait timed out')};
      const assert=(v,m)=>{if(!v)throw Error(m)};
      await wait(()=>build && listing.sessions.length === 1 && !refreshPromise);
      collapsedWorks.delete(${JSON.stringify(work.id)});await selectSession(${JSON.stringify(session.id)});await launch();await refreshDocuments();
      assert(document.querySelectorAll('#work-document-list button.item[data-document]').length===3,'independent document list');
      assert(!document.getElementById('workflow-summary')&&!document.getElementById('document-tools'),'retired UI');
      document.querySelector('#documents-pane button[data-side="documents"]').click();
      await wait(()=>document.querySelectorAll('#document-empty .document-pick').length===3);
      [...document.querySelectorAll('#document-empty .document-pick')].find(b=>b.querySelector('.document-pick-name').textContent===${JSON.stringify(first.name)}).click();
      await wait(()=>document.getElementById('document-content').textContent.includes('여러 문서'));
      document.querySelector('button.item[data-document="${first.document_id}"]').click();
      await wait(()=>document.getElementById('document-content').textContent.includes('여러 문서'));
      assert(document.getElementById('document-versions').options.length===2,'independent history');
      await wait(()=>!document.getElementById('document-status').hidden);
      const badge=document.querySelector('#document-status button');assert(badge.title.includes('v1') && /재확인|Review this version/.test(badge.title),'new version does not inherit completion');
      document.querySelector('#document-status button').click();
      document.getElementById('document-status-choice').value='ready';
      document.querySelector('.document-status-dialog form').requestSubmit();
      await wait(()=>document.querySelector('.document-status-dialog .dialog-error'));
      assert(document.querySelector('.document-status-dialog').open,'missing evidence closed editor');
      document.getElementById('document-status-evidence').value='src/document.ts 구현, 회귀 검사 통과\\n수동 확인 포함';
      document.querySelector('.document-status-dialog form').requestSubmit();
      await wait(()=>!document.querySelector('.document-status-dialog') && document.querySelector('#document-status .ready'));
      document.querySelector('#document-status button').click();
      assert(document.getElementById('document-status-evidence').value.includes('수동 확인'),'evidence reopening');
      document.querySelector('.document-status-dialog button[type=button]').click();
      const originalTerminal=terminal;
      document.getElementById('conversation-new').click();
      assert(document.getElementById('new-dialog').open && document.getElementById('session-work').value===${JSON.stringify(work.id)},'header new uses current Work');
      document.getElementById('cancel').click();assert(terminal===originalTerminal,'new-dialog must not recreate terminal');

      document.getElementById('document-versions').value='1';document.getElementById('document-versions').dispatchEvent(new Event('change'));
      await wait(()=>document.getElementById('document-content').textContent.includes('이전 요구'));
      document.getElementById('document-expand').click();assert(document.getElementById('document-split').dataset.view==='document','expand');
      document.getElementById('document-expand').click();assert(document.getElementById('document-split').dataset.view==='both','restore');
      document.getElementById('document-close').click();assert(getComputedStyle(document.getElementById('documents-pane')).display==='none','close');
      document.querySelector('button.item[data-document="${first.document_id}"]').click();await wait(()=>selectedDocument?.version===2);
      await rpc('input',{session:${JSON.stringify(session.id)},text:'한글 입력 확인\\r'});
      await wait(()=>{const b=terminalSessions.get(${JSON.stringify(session.id)}).term.buffer.active;return Array.from({length:b.length},(_,i)=>b.getLine(i)?.translateToString()).join('\\n').includes('입력 확인: 한글 입력 확인')});
      chooseWork(${JSON.stringify(other.id)});await refreshDocuments();
      assert(document.getElementById('document-content').textContent==='','work isolation');
      await selectSession(${JSON.stringify(session.id)});await refreshDocuments();
      await wait(()=>selectedDocument?.document_id===${JSON.stringify(first.document_id)}&&selectedDocument.version===2&&document.getElementById('document-split').dataset.view==='both');
      stepBoardOpen();await wait(()=>document.getElementById('document-split').dataset.pane==='step-board');stepBoardClose();
      chooseWork(${JSON.stringify(other.id)});await refreshDocuments();
      await selectSession(${JSON.stringify(session.id)});await refreshDocuments();
      await wait(()=>selectedDocument?.document_id===${JSON.stringify(first.document_id)}&&document.getElementById('document-split').dataset.view==='both');
      stepBoardOpen();await wait(()=>document.getElementById('document-split').dataset.pane==='step-board');
      document.getElementById('step-board-close').click();
      assert(document.getElementById('document-split').dataset.view==='conversation','the step board collapse button collapses the side panel instead of switching to the open document');
      document.getElementById('document-close').click();
      chooseWork(${JSON.stringify(other.id)});await refreshDocuments();
      await selectSession(${JSON.stringify(session.id)});await refreshDocuments();
      assert(document.getElementById('document-split').dataset.view==='conversation','a closed document stays closed after another Work');
      document.querySelector('button.item[data-document="${first.document_id}"]').click();await wait(()=>selectedDocument?.version===2);
      const {session:next}=await rpc('session',{agent:'claude',cwd:${JSON.stringify(dataDir)},work_id:${JSON.stringify(work.id)}});await refresh();
      await selectSession(next.id);await refreshDocuments();
      assert(!selectedDocument&&document.getElementById('document-content').textContent==='','another conversation of the same Work shows the first conversation\\'s document');
      document.querySelector('button.item[data-document="${notes.document_id}"]').click();await wait(()=>selectedDocument?.document_id===${JSON.stringify(notes.document_id)});
      await selectSession(${JSON.stringify(session.id)});await refreshDocuments();
      await wait(()=>selectedDocument?.document_id===${JSON.stringify(first.document_id)}&&selectedDocument.version===2&&document.getElementById('document-split').dataset.view==='both');
      await selectSession(next.id);await refreshDocuments();
      await wait(()=>selectedDocument?.document_id===${JSON.stringify(notes.document_id)}&&document.getElementById('document-split').dataset.view==='both');
      await selectSession(${JSON.stringify(session.id)});await refreshDocuments();
      await wait(()=>selectedDocument?.document_id===${JSON.stringify(first.document_id)});
    })()`);
        for (const width of [1200, 700]) {
          win.setSize(width, 850);
          await win.webContents.executeJavaScript(
            `new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`,
          );
          await win.webContents.executeJavaScript(
            `(()=>{const t=document.getElementById('terminal-area').getBoundingClientRect(),p=document.getElementById('documents-pane').getBoundingClientRect();if(t.height<100||p.height<100)throw Error('collapsed panel');if(document.documentElement.scrollWidth>innerWidth)throw Error('horizontal overflow');const viewport=document.querySelector('.xterm-viewport');if(getComputedStyle(viewport).backgroundColor!==getComputedStyle(document.getElementById('terminal-area')).backgroundColor)throw Error('terminal viewport theme mismatch');})()`,
          );
        }
        for (const width of [1200, 700]) {
          win.setSize(width, 850);
          await win.webContents.executeJavaScript(
            `new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`,
          );
          writeFileSync(
            join(dataDir, "layout-" + width + ".png"),
            (await win.webContents.capturePage()).toPNG(),
          );
        }
        win.setSize(1200, 850);
        await win.webContents.executeJavaScript(`(async()=>{
      const wait=async(p)=>{for(let i=0;i<2400;i++){if(await p())return;await new Promise(r=>setTimeout(r,25));}throw Error('diagram wait timed out')};
      document.querySelector('button.item[data-document="${notes.document_id}"]').click();
      await wait(()=>document.querySelector('#document-content .document-diagram svg')&&document.querySelector('#document-content .document-diagram-error'));
      const sources=document.querySelectorAll('#document-content .document-diagram-source');
      if(document.querySelectorAll('#document-content .document-diagram svg').length!==1||sources[0].open||!sources[1].open)throw Error('diagram or source state');
      const failure=document.querySelector('#document-content .document-diagram-error').textContent,detail=document.querySelector('#document-content .document-diagram-error-detail').textContent;
      if(!failure.includes('2') || !failure.includes('깨진 -->')||!detail.includes('Parse error on line')||detail.split('\\n').length<3||!sources[1].querySelectorAll('.document-code-line')[1].classList.contains('document-diagram-error-line'))throw Error('diagram error detail: '+failure+' / '+detail);
      if(!document.querySelector('#document-content .document-diagram svg').textContent.includes('키 입력'))throw Error('diagram text');
      const svg=document.querySelector('#document-content .document-diagram svg'),natural=svg.viewBox.baseVal.width;
      if(svg.style.minWidth!==Math.round(natural*0.75)+'px')throw Error('diagram shrinks below three quarters');
      svg.closest('.document-diagram').click();
      await wait(()=>document.querySelector('dialog.document-diagram-dialog[open] svg'));
      if(Math.abs(document.querySelector('dialog.document-diagram-dialog svg').getBoundingClientRect().width-natural)>1)throw Error('enlarged diagram size');
    })()`);
        writeFileSync(
          join(dataDir, "diagram-large-1200.png"),
          (await win.webContents.capturePage()).toPNG(),
        );
        await win.webContents.executeJavaScript(`(async()=>{
      const wait=async(p)=>{for(let i=0;i<600;i++){if(await p())return;await new Promise(r=>setTimeout(r,25));}throw Error('enlarged diagram not removed')};
      document.querySelector('dialog.document-diagram-dialog').close();
      await wait(()=>!document.querySelector('dialog.document-diagram-dialog'));
      const picture=document.querySelector('#document-content .document-reading img'),shown=picture.getBoundingClientRect().width,large=()=>document.querySelector('dialog.document-image-dialog[open] img');
      picture.scrollIntoView({block:'center'});
      picture.click();
      await wait(large);
      const box=large().closest('dialog');
      if(large().getBoundingClientRect().width<shown*1.5||large().alt!=='넓은 그림'||box.scrollWidth>box.clientWidth)throw Error('a clicked picture in a Markdown document is not shown larger and whole: '+shown+' -> '+large().getBoundingClientRect().width+', '+box.scrollWidth+'/'+box.clientWidth);
    })()`);
        writeFileSync(
          join(dataDir, "picture-large-1200.png"),
          (await win.webContents.capturePage()).toPNG(),
        );
        await win.webContents.executeJavaScript(`(async()=>{
      const wait=async(p)=>{for(let i=0;i<600;i++){if(await p())return;await new Promise(r=>setTimeout(r,25));}throw Error('enlarged picture not removed')};
      document.querySelector('dialog.document-image-dialog img').click();
      await wait(()=>!document.querySelector('dialog.document-image-dialog'));
    })()`);
        writeFileSync(
          join(dataDir, "picture-1200.png"),
          (await win.webContents.capturePage()).toPNG(),
        );
        writeFileSync(
          join(dataDir, "diagram-1200.png"),
          (await win.webContents.capturePage()).toPNG(),
        );
        const link = await win.webContents.executeJavaScript(`(async()=>{
      const wait=async(p)=>{for(let i=0;i<600;i++){if(await p())return;await new Promise(r=>setTimeout(r,25));}throw Error('HTML document wait timed out')};
      window.__opened=[];window.activateTerminalLink=(event,href)=>window.__opened.push(href);
      [...document.querySelectorAll('#document-content a.document-link')].find(a=>a.textContent==='jipsa://task/2').click();
      if(window.__opened.join()!=='jipsa://task/'+${JSON.stringify(work.id)}+'/2')throw Error('a card link without a Work in a Markdown document does not point at the card of the document Work: '+window.__opened);
      window.__opened=[];
      {const links=[...document.querySelectorAll('#document-content a.document-link')].map(a=>a.textContent).filter(text=>text.startsWith('https://'));
      if(links.join()!=='https://example.com/a/b,https://example.com/c,https://en.wikipedia.org/wiki/Foo_(bar)')throw Error('a web address in a Markdown document does not end where the address ends, before a Korean particle or closing mark: '+links);}
      {const scroll=document.querySelector('#document-content .document-table'),pane=document.getElementById('documents-pane'),cell=document.querySelector('#document-content th:nth-child(12)');
      if(!scroll||scroll.scrollWidth<scroll.clientWidth+100||scroll.getBoundingClientRect().right>pane.getBoundingClientRect().right+1||pane.scrollWidth>pane.clientWidth||cell.getBoundingClientRect().height>60)throw Error('a table wider than the page does not scroll sideways in its own box with whole words: '+(scroll?[scroll.clientWidth,scroll.scrollWidth,pane.clientWidth,pane.scrollWidth,Math.round(cell.getBoundingClientRect().height)]:'no box, header cell '+Math.round(cell.getBoundingClientRect().height)+'px high'));}
      document.querySelector('button.item[data-document="${html.document_id}"]').click();
      await wait(()=>selectedDocument?.version===2&&document.querySelector('#document-content .document-html iframe')&&!document.getElementById('document-open').hidden);
      await new Promise(r=>setTimeout(r,600));
      if(window.__opened.length)throw Error('a script inside an HTML document opened a link without a click: '+window.__opened);
      if(document.querySelector('dialog.document-image-dialog'))throw Error('a script inside an HTML document enlarged a picture without a click');
      const frame=document.querySelector('#document-content .document-html iframe').getBoundingClientRect();
      return {x:Math.round(frame.left+60),y:Math.round(frame.top+50)};
    })()`);
        win.webContents.debugger.attach("1.3");
        await win.webContents.debugger.sendCommand(
          "Emulation.setFocusEmulationEnabled",
          { enabled: true },
        );
        for (const type of ["mousePressed", "mouseReleased"])
          await win.webContents.debugger.sendCommand(
            "Input.dispatchMouseEvent",
            { type, ...link, button: "left", clickCount: 1 },
          );
        await win.webContents.executeJavaScript(`(async()=>{
      for(let i=0;i<600&&window.__opened.join()!=='https://example.com/clicked';i++)await new Promise(r=>setTimeout(r,25));
      if(window.__opened.join()!=='https://example.com/clicked')throw Error('a clicked link inside an HTML document did not open: '+window.__opened);
      if(document.querySelector('dialog.document-image-dialog'))throw Error('clicking a link enlarged a picture');
    })()`);
        const card = await win.webContents.mainFrame.framesInSubtree
          .find((f) => f.url.startsWith("jipsa-doc://"))
          .executeJavaScript(
            "(()=>{const b=document.getElementById('card').getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()",
          );
        for (const type of ["mousePressed", "mouseReleased"])
          await win.webContents.debugger.sendCommand(
            "Input.dispatchMouseEvent",
            {
              type,
              x: Math.round(link.x - 60 + card.x),
              y: Math.round(link.y - 50 + card.y),
              button: "left",
              clickCount: 1,
            },
          );
        await win.webContents.executeJavaScript(`(async()=>{
      const wanted='jipsa://task/'+${JSON.stringify(work.id)}+'/2';
      for(let i=0;i<600&&window.__opened.at(-1)!==wanted;i++)await new Promise(r=>setTimeout(r,25));
      if(window.__opened.at(-1)!==wanted)throw Error('a card link without a Work in an HTML document does not point at the card of the document Work: '+window.__opened);
    })()`);
        const spot = await win.webContents.mainFrame.framesInSubtree
          .find((f) => f.url.startsWith("jipsa-doc://"))
          .executeJavaScript(
            "(()=>{const b=document.querySelector('img').getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()",
          );
        for (const type of ["mousePressed", "mouseReleased"])
          await win.webContents.debugger.sendCommand(
            "Input.dispatchMouseEvent",
            {
              type,
              x: Math.round(link.x - 60 + spot.x),
              y: Math.round(link.y - 50 + spot.y),
              button: "left",
              clickCount: 1,
            },
          );
        await win.webContents.executeJavaScript(`(async()=>{
      const large=()=>document.querySelector('dialog.document-image-dialog[open] img');
      for(let i=0;i<600&&!large();i++)await new Promise(r=>setTimeout(r,25));
      if(!large()||large().getBoundingClientRect().width<360||large().alt!=='넓은 그림')throw Error('a clicked picture inside an HTML document is not shown larger');
    })()`);
        writeFileSync(
          join(dataDir, "html-picture-large-1200.png"),
          (await win.webContents.capturePage()).toPNG(),
        );
        await win.webContents.debugger.sendCommand("Input.dispatchKeyEvent", {
          type: "rawKeyDown",
          key: "Escape",
          code: "Escape",
          windowsVirtualKeyCode: 27,
        });
        win.webContents.debugger.detach();
        await win.webContents.executeJavaScript(`(async()=>{
      const wait=async(p)=>{for(let i=0;i<600;i++){if(await p())return;await new Promise(r=>setTimeout(r,25));}throw Error('HTML document wait timed out')};
      await wait(()=>!document.querySelector('dialog.document-image-dialog')).catch(()=>{throw Error('Esc did not close the enlarged picture')});
      if(document.getElementById('document-content').textContent.includes('둘째 판'))throw Error('HTML drawn as text');
      for(const view of ['both','document']){
        if(document.getElementById('document-split').dataset.view!==view)document.getElementById('document-expand').click();
        const pane=document.getElementById('documents-pane').getBoundingClientRect(),frame=document.querySelector('#document-content .document-html iframe').getBoundingClientRect();
        if(pane.bottom-frame.bottom>12||pane.width-frame.width>40)throw Error('HTML document leaves empty space in the '+view+' view: '+Math.round(pane.bottom-frame.bottom)+'px below, '+Math.round(pane.width-frame.width)+'px beside');
      }
      document.getElementById('document-expand').click();
      document.getElementById('document-open').click();
      document.getElementById('document-versions').value='1';document.getElementById('document-versions').dispatchEvent(new Event('change'));
      await wait(()=>selectedDocument?.version===1&&document.querySelector('#document-content .document-html iframe'));
      document.getElementById('document-open').click();
    })()`);
        for (let i = 0; i < 100 && opened.length < 2; i++)
          await new Promise((r) => setTimeout(r, 25));
        if (
          opened.length !== 2 ||
          !readFileSync(opened[0], "utf8").includes("둘째 판") ||
          !readFileSync(opened[1], "utf8").includes("첫 판")
        )
          throw Error("HTML versions did not open: " + JSON.stringify(opened));
        const frame = () =>
          win.webContents.mainFrame.framesInSubtree.find((f) =>
            f.url.startsWith("jipsa-doc://"),
          );
        const heading = () =>
          frame()
            ?.executeJavaScript("document.querySelector('h1')?.textContent")
            .catch(() => "");
        for (let i = 0; i < 100 && (await heading()) !== "첫 판"; i++)
          await new Promise((r) => setTimeout(r, 25));
        if ((await heading()) !== "첫 판")
          throw Error("HTML version 1 is not shown inside the document pane");
        if (
          (await frame().executeJavaScript(
            "(()=>{try{return typeof window.parent.jipsa}catch{return 'blocked'}})()",
          )) !== "blocked"
        )
          throw Error("an HTML document can reach the Jipsa window");
        if (
          (await frame().executeJavaScript(
            "new Promise((r)=>{document.addEventListener('securitypolicyviolation',(e)=>r(e.effectiveDirective),{once:true});setTimeout(()=>r('allowed'),2000);new Image().src='https://example.com/leak.png'})",
          )) !== "img-src"
        )
          throw Error("an HTML document can send its content to the web");
        writeFileSync(
          join(dataDir, "html-document-1200.png"),
          (await win.webContents.capturePage()).toPNG(),
        );
        win.setSize(900, 600);
        await win.webContents.executeJavaScript(`(async()=>{
      const wait=async(p)=>{for(let i=0;i<600;i++){if(await p())return;await new Promise(r=>setTimeout(r,25));}throw Error('narrow side panel wait timed out')};
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      document.querySelector('button.item[data-document="${notes.document_id}"]').click();
      await wait(()=>selectedDocument?.document_id===${JSON.stringify(notes.document_id)}&&document.querySelector('#document-content .document-reading'));
      const box=el=>el.getBoundingClientRect(),pane=box(document.getElementById('documents-pane')),title=box(document.getElementById('documents-title'));
      if(title.height>30)throw Error('the document title in a narrow side panel is not one line: '+Math.round(title.height)+'px high');
      document.body.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyF',key:'f',metaKey:true,ctrlKey:true,bubbles:true,cancelable:true}));
      const bar=document.querySelector('.document-find');
      await wait(()=>!bar.hidden);
      const found=box(bar),typed=box(bar.querySelector('input'));
      if(found.left<pane.left||found.right>pane.right||typed.width<60)throw Error('the find bar does not sit inside a narrow side panel: bar '+Math.round(found.left)+'-'+Math.round(found.right)+', pane '+Math.round(pane.left)+'-'+Math.round(pane.right)+', input '+Math.round(typed.width));
      bar.querySelector('.document-find-close').click();
    })()`);
        win.setSize(1200, 850);
        const shown = `JSON.stringify([selectedDocument?.document_id,selectedDocument?.version,document.getElementById('document-split').dataset.view])`;
        const before = await win.webContents.executeJavaScript(shown);
        await new Promise((resolve) => {
          win.webContents.once("did-finish-load", resolve);
          win.webContents.reload();
        });
        await win.webContents.executeJavaScript(`(async()=>{
      for(let i=0;i<2400;i++){if(${shown}===${JSON.stringify(before)})return;await new Promise(r=>setTimeout(r,25));}
      throw Error('open document not reopened after reload: '+${shown});
    })()`);
        console.log(
          JSON.stringify({
            result: "pass",
            dataDir,
            checks: [
              "document selection",
              "a document picked in the side pane when none is open",
              "version selection",
              "expand/restore/close",
              "work isolation",
              "open document kept across another Work and after the step board opens and closes, a closed one stays closed, and each conversation of a Work keeps its own",
              "real PTY input/output fixture",
              "desktop/narrow layout",
              "a card link without a Work in a Markdown or HTML document points at the card of the document's Work",
              "a table wider than the page scrolls sideways in its own box with whole words; in a narrow side panel the title is one line and the find bar stays inside",
              "mermaid diagram drawn no smaller than three quarters, opens large on click, broken one shows the whole error, the wrong line and its source",
              "HTML document fills the side and expanded panes and opens the chosen version in the browser instead of showing its source",
              "open document reopened after the window reloads, with conversations left open at the last quit",
            ],
          }),
        );
        clearTimeout(timeout);
        if (!process.argv.includes("--keep-open")) {
          await win.webContents.executeJavaScript(
            `rpc("stop", { session: ${JSON.stringify(session.id)} })`,
          );
          app.quit();
        }
      } catch (e) {
        console.error(e);
        clearTimeout(timeout);
        app.exit(1);
      }
    });
  });
  require("../dist/apps/desktop/main");
})().catch((e) => {
  console.error(e);
  app.exit(1);
});
