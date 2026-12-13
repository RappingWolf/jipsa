require("./hidden-windows.cjs");
const { app } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jipsa-notes-ui-"));
process.env.JIPSA_DATA_DIR = dir;
fs.writeFileSync(path.join(dir, "language.json"), '"ko"');
let win;
const timeout = setTimeout(() => {
  console.error("notes UI timeout", dir);
  app.exit(1);
}, 170000);
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence"),
    { Workspace, WorkDocuments } = require("../dist/packages/application");
  const repo = new SqliteRepository(path.join(dir, "work.db")),
    service = new Workspace(repo),
    docs = new WorkDocuments(repo);
  const { work } = await service.dispatch("create_work", {
    title: "문서 메모 검증",
    brief: "기획과 Spec에 남긴 메모 전달",
    references: [],
  });
  const { work: other } = await service.dispatch("create_work", {
    title: "다른 업무",
    brief: "격리 확인",
    references: [],
  });
  const { session } = await service.dispatch("session", {
    agent: "claude",
    cwd: dir,
    work_id: work.id,
  });
  const file = path.join(dir, "Jipsa 기획.md");
  fs.writeFileSync(
    file,
    "# Jipsa 기획\n\n기존 **약속**을 유지합니다.\n\n문서에 메모를 쓰고 AI에게 전달합니다.",
  );
  const first = docs.register(work.id, "plan", file),
    second = docs.register(work.id, "spec", file);
  fs.writeFileSync(
    file,
    "# Jipsa 기획\n\n두 번째 버전입니다.\n\n여러 문서와 메모를 업무별로 관리합니다.",
  );
  docs.register(work.id, "plan", file);
  const htmlFile = path.join(dir, "보고.html");
  fs.writeFileSync(htmlFile, "<h1>보고</h1><p>HTML 안 문장입니다.</p>");
  const htmlDoc = docs.register(work.id, "report", htmlFile);
  const findFile = path.join(dir, "찾기 검증.md"),
    findPage = path.join(dir, "찾기 검증.html");
  fs.writeFileSync(
    findFile,
    "# 찾기 검증\n\nApple 하나와 apple 둘.\n\n**APPLE** 셋은 굵게 씁니다.\n\n배포 **검토** 후 결정. 납**품기**한.\n\nİstanbul 현장 단가조정.",
  );
  fs.writeFileSync(
    findPage,
    "<!doctype html><title>찾기</title><h1>Apple</h1><p>apple and APPLE</p><p>배포 <strong>검토</strong> 후 결정</p><p>İstanbul 현장 단가조정</p><p hidden>숨김자료 apple</p>",
  );
  const findDoc = docs.register(work.id, "plan", findFile),
    findHtml = docs.register(work.id, "report", findPage);
  const linesFile = path.join(dir, "목록과 표.md");
  fs.writeFileSync(
    linesFile,
    "- 항목\n  - 하위 항목\n\n| 이름 | 값 |\n|---|---|\n| 가 | 1 |",
  );
  const linesDoc = docs.register(work.id, "review", linesFile);
  repo.close();
  const fixture = path.join(dir, "fixture-cli"),
    capture = path.join(dir, "input.bin");
  fs.writeFileSync(
    fixture,
    `#!${path.resolve("node_modules/node/bin/node")}\n` +
      `
const fs=require('node:fs');process.stdin.setRawMode(true);process.stdin.resume();
process.stdout.write('검증용 CLI — 실제 AI 아님\\r\\n› ');
process.stdin.on('data',data=>{fs.appendFileSync(${JSON.stringify(capture)},data);process.stdout.write(data)});
`,
  );
  fs.chmodSync(fixture, 0o700);
  require("../dist/packages/agents").executable = () => fixture;
  app.once("browser-window-created", (_, window) => {
    win = window;
    win.webContents.on("did-finish-load", async () => {
      try {
        if (
          await win.webContents.executeJavaScript(
            "window.jipsa.language !== 'ko'",
          )
        ) {
          await win.webContents.executeJavaScript(
            "window.jipsa.setLanguage('ko')",
          );
          win.webContents.reload();
          return;
        }
        const result = await win.webContents.executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async(test,label)=>{for(let i=0;i<1080;i++){if(test())return;await wait(40)}throw Error(label+' '+$('alert').textContent)};
          const assert=(test,label)=>{if(!test)throw Error(label)};
          await until(()=>build&&listing.sessions.length&&!refreshPromise,'bootstrap');
          await selectSession('${session.id}'); await launch(); await refresh();
          await until(()=>terminalSessions.get(selected)?.ready,'terminal ready');
          await readWorkDocument('${work.id}','${first.document_id}',1);
          const blocks=$('document-content').querySelectorAll('[data-source-line]'),across=document.createRange();across.setStart(blocks[0],0);across.setEnd(blocks[2],blocks[2].childNodes.length);
          window.getSelection().removeAllRanges();window.getSelection().addRange(across);updateDocumentQuote();
          assert(JSON.stringify(documentQuote.split(/\\n+/))===JSON.stringify(['Jipsa 기획','기존 약속을 유지합니다.','문서에 메모를 쓰고 AI에게 전달합니다.']),'a selection across blocks keeps the blocks apart in the quote: '+JSON.stringify(documentQuote));
          const p=$('document-content').querySelector('p'), range=document.createRange();range.selectNodeContents(p);
          window.getSelection().removeAllRanges();window.getSelection().addRange(range);updateDocumentQuote();
          assert(documentQuote==='기존 약속을 유지합니다.','rendered selection');
          $('document-note-add').click();
          assert($('document-note-dialog').open,'note editor');
          assert($('document-note-dialog').querySelector('blockquote').textContent===documentQuote,'captured quote');
          $('document-note-text').value='이 약속을 Spec에도 명시해주세요.';$('document-note-text').dispatchEvent(new Event('input'));
          $('document-note-save').click();await until(()=>documentNotes.length===1&&!$('document-note-dialog').open,'save quoted note');
          const quoted=documentNotes[0];assert(quoted.version===1&&quoted.line_start===3&&quoted.line_end===3,'version and line anchor');assert(p.classList.contains('has-document-note'),'highlight missing');
          window.getSelection().removeAllRanges();updateDocumentQuote();
          openDocumentNote(selectedDocument,quoted);
          $('document-note-text').value='EDITED quoted request';$('document-note-text').dispatchEvent(new Event('input'));$('document-note-save').click();
          await until(()=>documentNotes[0]?.text==='EDITED quoted request','edit note');
          $('document-note-add').click();assert(!$('document-note-dialog').querySelector('blockquote'),'whole document note');
          $('document-note-text').value='전체 범위를 조금 줄여주세요.\\n기획과 Spec의 영향도 알려주세요.';$('document-note-text').dispatchEvent(new Event('input'));$('document-note-save').click();
          await until(()=>documentNotes.length===2&&!$('document-note-dialog').open,'save whole note');
          const checks=$('document-notes').querySelectorAll('input[type=checkbox]');checks[0].click();
          assert(noteSelection.size===1,'selected notes only');
          $('document-notes-send').click();await until(()=>$('macros-dialog').open,'preview');
          assert($('macro-prompt').value.includes('전체 범위를'),'note in preview');
          assert(!$('macro-prompt').value.includes('EDITED quoted request'),'unchecked note leaked');
          assert($('macro-prompt').value.includes('read ${first.document_id} 1'),'exact version read command');
          assert($('macro-prompt').value.includes('과거 버전 기준'),'older version warning');
          $('macro-prompt').value+='\\n사용자가 확인한 추가 지시';$('macro-prompt').dispatchEvent(new Event('input'));
          const exact=$('macro-prompt').value;
          $('macro-insert').click();await until(()=>!$('macros-dialog').open,'insert');
          await until(()=>!noteSelection.size&&documentNotes.filter(n=>n.sent).length===1&&$('document-notes').textContent.includes('보냄 · '),'sent mark');
          assert(documentNotes.length===2,'insertion erased notes');
          await wait(100);
          return {exact};
        })()`);
        for (
          let i = 0;
          i < 100 &&
          (!fs.existsSync(capture) ||
            !fs.readFileSync(capture, "utf8").includes(result.exact));
          i++
        )
          await new Promise((r) => setTimeout(r, 20));
        assert.equal(
          fs.readFileSync(capture, "utf8"),
          "\x1b[200~" + result.exact + "\x1b[201~",
        );
        await win.webContents.executeJavaScript(
          "sendInput(terminalSessions.get(selected),'\\r')",
        );
        for (
          let i = 0;
          i < 100 && !fs.readFileSync(capture, "utf8").endsWith("\r");
          i++
        )
          await new Promise((r) => setTimeout(r, 20));
        assert.equal(
          fs.readFileSync(capture, "utf8"),
          "\x1b[200~" + result.exact + "\x1b[201~\r",
        );
        {
          const replyRepo = new SqliteRepository(path.join(dir, "work.db")),
            replyDocs = new WorkDocuments(replyRepo);
          replyDocs.replyNote(
            work.id,
            replyDocs.notes(work.id, first.document_id)[0].id,
            "인용한 문장을 고쳤습니다",
          );
          replyRepo.close();
        }
        await win.webContents.executeJavaScript(`(async()=>{
          for(let i=0;i<200&&!$('document-notes').querySelector('.note-reply');i++)await new Promise(r=>setTimeout(r,30));
          if(!$('document-notes').querySelector('.note-reply')?.textContent.endsWith('인용한 문장을 고쳤습니다'))throw Error('a response the AI writes shows in the open document without reopening it');
        })()`);
        const moved = await win.webContents.executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const assert=(test,label)=>{if(!test)throw Error(label)};
          await readWorkDocument('${work.id}','${first.document_id}',2);
          assert(documentNotes.length===2,'notes lost across versions');assert(!$('document-content').querySelector('.has-document-note'),'old note highlighted a new version');
          assert($('document-notes').textContent.includes('과거 기준'),'older version label');
          const compare=$('document-notes').querySelector('.note-compare');assert(compare,'request comparison action');compare.click();
          for(let i=0;i<100&&!$('document-diff').querySelector('.document-request-context');i++)await wait(30);
          assert(documentDiffMode&&$('document-diff-base').value==='1'&&selectedDocument.version===2,'exact request basis to latest');
          assert($('document-diff').querySelector('.document-request-context').textContent.includes('EDITED quoted request'),'request beside diff');
          $('documents-title').click();
          assert(!documentDiffMode&&$('document-diff').hidden,'the document name returns from the comparison to the document');
          compare.isConnected?compare.click():$('document-notes').querySelector('.note-compare').click();
          for(let i=0;i<100&&!$('document-diff').querySelector('.document-request-context');i++)await wait(30);
          $('document-diff').querySelector('.document-request-context button').click();
          assert(!documentDiffMode&&$('document-diff').hidden,'the request box has a way back to the document');
          const openCount=()=>$('document-notes').querySelectorAll('.document-note').length,before=openCount(),badge=()=>$('document-notes-toggle').querySelector('.note-count')?.textContent;
          const answered=$('document-notes').querySelector('.document-note .note-reply');
          assert(answered&&answered.closest('.document-note')===$('document-notes').querySelector('.document-note')&&answered.textContent.endsWith('인용한 문장을 고쳤습니다')&&answered.querySelector('small').textContent.startsWith('AI 대응 · ')&&$('document-notes').querySelectorAll('.note-reply').length===1,'the response the AI wrote shows under its request only');
          $('document-notes').querySelector('.note-resolve').click();
          for(let i=0;i<100&&openCount()!==before-1;i++)await wait(30);
          const done=$('document-notes').querySelector('.notes-resolved');
          assert(done.querySelector('.note-resolved .note-reply')?.textContent.endsWith('인용한 문장을 고쳤습니다'),'a resolved request keeps its response');
          assert(openCount()===before-1&&done&&!done.open&&done.querySelector('summary').textContent==='해결된 요청 · 1'&&(badge()??'0')===String(before-1),'a resolved request leaves the list for a folded group and the count: '+done?.querySelector('summary').textContent);
          done.querySelector('.note-resolved button').click();
          for(let i=0;i<100&&openCount()!==before;i++)await wait(30);
          assert(openCount()===before&&!$('document-notes').querySelector('.notes-resolved'),'reopening brings the request back');
          $('document-notes').querySelector('.note-compare').click();
          for(let i=0;i<100&&!$('document-diff').querySelector('.document-request-context');i++)await wait(30);
          $('document-compare').click();assert(!documentDiffMode,'return to requests');
          const checkbox=$('document-notes').querySelector('input');checkbox.click();
          $('document-notes-send').click();for(let i=0;i<100&&!$('macros-dialog').open;i++)await wait(30);
          chooseWork('${other.id}');const chosen=$('macro-prompt').value;$('macro-insert').click();
          for(let i=0;i<100&&$('macros-dialog').open;i++)await wait(30);
          assert(!$('macros-dialog').open&&selected==='${session.id}'&&!selectedWork,'insert did not go to the chosen conversation');
          chooseWork('${work.id}');
          await readWorkDocument('${work.id}','${second.document_id}',1);
          assert(documentNotes.length===0,'notes crossed documents');
          chooseWork('${other.id}');await refreshDocuments();
          assert(!$('document-note-tools').children.length&&$('document-notes').hidden,'notes crossed Work');
          await selectSession('${session.id}');await refreshDocuments();
          await readWorkDocument('${work.id}','${first.document_id}',2);
          const block=$('document-content').querySelector('[data-source-line="3"]');
          block.querySelector('.note-anchor').click();assert($('document-note-dialog').open,'gutter editor');
          $('document-note-text').value='문단 바로 옆에서 작성';$('document-note-text').dispatchEvent(new Event('input'));$('document-note-save').click();
          for(let i=0;i<100&&documentNotes.length!==3;i++)await wait(25);
          assert(block.classList.contains('has-document-note'),'gutter note highlight');assert(noteSelection.size===1,'hidden notes retained in line selection');
          block.querySelector('.note-anchor').click();assert(noteLineFilter===3&&$('document-notes').querySelectorAll('[data-note]').length===1,'line thread filtering');
          assert($('document-notes').textContent.includes('문단 바로 옆에서 작성'),'wrong line note');
          return chosen;
        })()`);
        assert.ok(
          fs
            .readFileSync(capture, "utf8")
            .endsWith("\r\x1b[200~" + moved + "\x1b[201~"),
        );
        for (const width of [1200, 700]) {
          win.setSize(width, 850);
          await win.webContents.executeJavaScript(
            `new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`,
          );
          await win.webContents.executeJavaScript(
            `(()=>{if(document.documentElement.scrollWidth>innerWidth)throw Error('page overflow');if($('terminal-area').getBoundingClientRect().height<100)throw Error('terminal collapsed');if($('document-notes').scrollWidth>$('document-notes').clientWidth)throw Error('notes overflow');openDocumentNote(selectedDocument,null);const b=$('document-note-save').getBoundingClientRect();if(b.bottom>innerHeight||b.right>innerWidth)throw Error('note save clipped');$('document-note-dialog').close()})()`,
          );
        }
        win.setSize(1200, 850);
        await win.webContents.executeJavaScript(`(async()=>{
          await readWorkDocument('${work.id}','${htmlDoc.document_id}',1);
          for(let i=0;i<100&&!$('document-content').querySelector('.document-html iframe');i++)await new Promise(r=>setTimeout(r,50));
        })()`);
        let page = null;
        for (let i = 0; i < 100 && !page; i++) {
          page = win.webContents.mainFrame.framesInSubtree.find((frame) =>
            frame.url.startsWith("jipsa-doc://"),
          );
          if (
            page &&
            !(await page.executeJavaScript("!!document.querySelector('p')"))
          )
            page = null;
          if (!page) await new Promise((r) => setTimeout(r, 50));
        }
        assert.ok(page, "the HTML document frame loaded");
        await page.executeJavaScript(
          "const r=document.createRange();r.selectNodeContents(document.querySelector('p'));getSelection().removeAllRanges();getSelection().addRange(r);",
        );
        await win.webContents.executeJavaScript(`(async()=>{
          const until=async(test,label)=>{for(let i=0;i<720;i++){if(test())return;await new Promise(r=>setTimeout(r,40))}throw Error(label+' '+$('alert').textContent)};
          await until(()=>documentQuote==='HTML 안 문장입니다.','a sentence chosen inside an HTML document becomes the quote');
          $('document-note-add').click();
          if($('document-note-dialog').querySelector('blockquote')?.textContent!=='HTML 안 문장입니다.')throw Error('the HTML quote reaches the note editor');
          $('document-note-text').value='이 문장을 고쳐 주세요.';$('document-note-text').dispatchEvent(new Event('input'));
          $('document-note-save').click();
          await until(()=>documentNotes.some(n=>n.quote==='HTML 안 문장입니다.'&&n.text==='이 문장을 고쳐 주세요.')&&!$('document-note-dialog').open,'save a note quoted from an HTML document');
        })()`);
        const opened = new Promise((resolve) =>
          app.once("browser-window-created", (_, w) =>
            w.webContents.once("did-finish-load", () => resolve(w)),
          ),
        );
        await win.webContents.executeJavaScript(
          `window.jipsa.openDocumentWindow('${work.id}','${first.document_id}',2,selected)`,
        );
        const side = await opened;
        const sent = await side.webContents.executeJavaScript(`(async()=>{
          const until=async(test,label)=>{for(let i=0;i<1200;i++){if(test())return;await new Promise(r=>setTimeout(r,40))}throw Error(label+' '+$('alert').textContent)};
          await until(()=>selectedDocument?.document_id==='${first.document_id}'&&documentNotes.some(n=>n.text==='문단 바로 옆에서 작성'),'the document window opens the document with its requests');
          if(selected!=='${session.id}'||terminalSessions.size)throw Error('the document window keeps the main conversation as its target without opening a terminal: '+selected+' '+terminalSessions.size);
          if(!$('document-notes-send'))$('document-notes-toggle').click();
          await until(()=>$('document-notes-send'),'request list in the document window');
          noteSelection.clear();const note=[...$('document-notes').querySelectorAll('.document-note')].find(n=>n.textContent.includes('문단 바로 옆에서 작성'));note.querySelector('input[type=checkbox]').click();
          await until(()=>noteSelection.size===1&&!$('document-notes-send').disabled,'choose the request in the document window');
          $('document-notes-send').click();await until(()=>$('macros-dialog').open,'send preview in the document window');
          $('macro-target').value='${session.id}';$('macro-target').dispatchEvent(new Event('change'));
          const prompt=$('macro-prompt').value;$('macro-insert').click();
          await until(()=>!$('macros-dialog').open,'the document window hands the request over');
          await until(()=>documentNotes.find(n=>n.text==='문단 바로 옆에서 작성')?.sent,'the request is marked sent in the document window');
          return prompt;
        })()`);
        for (
          let i = 0;
          i < 100 &&
          !fs
            .readFileSync(capture, "utf8")
            .endsWith("\x1b[200~" + sent + "\x1b[201~");
          i++
        )
          await new Promise((r) => setTimeout(r, 50));
        assert.ok(
          fs
            .readFileSync(capture, "utf8")
            .endsWith("\x1b[200~" + sent + "\x1b[201~"),
          "a request sent from the document window goes into the conversation in the main window",
        );
        const person = async (wc) => {
          const cdp = wc.debugger;
          cdp.attach("1.3");
          await cdp.sendCommand("Emulation.setFocusEmulationEnabled", {
            enabled: true,
          });
          const send = (method, params) => cdp.sendCommand(method, params);
          return {
            click: async (selector, inset) => {
              const at = await wc.executeJavaScript(
                `(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return ${inset ? "{x:r.x+40,y:r.y+20}" : "{x:r.x+r.width/2,y:r.y+r.height/2}"}})()`,
              );
              for (const type of [
                "mouseMoved",
                "mousePressed",
                "mouseReleased",
              ])
                await send("Input.dispatchMouseEvent", {
                  type,
                  ...at,
                  button: type === "mouseMoved" ? "none" : "left",
                  clickCount: type === "mouseMoved" ? 0 : 1,
                });
            },
            key: async (key, code, modifiers = 0, text) => {
              for (const type of [text ? "keyDown" : "rawKeyDown", "keyUp"])
                await send("Input.dispatchKeyEvent", {
                  type,
                  key,
                  code,
                  modifiers,
                  windowsVirtualKeyCode: { Enter: 13, Escape: 27, KeyF: 70 }[
                    code
                  ],
                  text: type === "keyUp" ? undefined : text,
                });
            },
            type: (text) => send("Input.insertText", { text }),
          };
        };
        const command = process.platform === "darwin" ? 4 : 2,
          until = `const assert=(test,label)=>{if(!test)throw Error(label)};const until=async(test,label)=>{for(let i=0;i<900;i++){if(await test())return;await new Promise(r=>setTimeout(r,40))}throw Error(label+' · '+$('alert').textContent)};const bar=document.querySelector('.document-find'),count=()=>bar.querySelector('.document-find-count').textContent,marks=name=>CSS.highlights.get(name)?.size??0;`;
        const sideUser = await person(side.webContents);
        await sideUser.click("#document-content p");
        await sideUser.key("f", "KeyF", command);
        await sideUser.type("문서");
        await side.webContents.executeJavaScript(`(async()=>{${until}
          await until(()=>!bar.hidden&&count()==='1/1'&&marks('document-find')===1,'find in the document window: '+count());
        })()`);
        side.close();
        const user = await person(win.webContents);
        await win.webContents.executeJavaScript(`(async()=>{${until}
          await readWorkDocument('${work.id}','${findDoc.document_id}',1);
          await until(()=>$('document-content').querySelector('.document-reading p'),'the find document opens');
        })()`);
        await user.click("#document-content .document-reading p");
        await user.key("f", "KeyF", command);
        await win.webContents.executeJavaScript(`(async()=>{${until}
          await until(()=>!bar.hidden&&document.activeElement===bar.querySelector('input')&&document.querySelector('.terminal-find').hidden,'Command-F over a Markdown document opens the document find bar, not the terminal one');
          assert(count()==='','an empty query shows no count');
        })()`);
        await user.type("apple");
        await win.webContents.executeJavaScript(`(async()=>{${until}
          await until(()=>count()==='1/3'&&marks('document-find')===3&&marks('document-find-now')===1,'typing finds every match in any case: '+count());
        })()`);
        await user.key("Enter", "Enter", 0, "\r");
        await win.webContents.executeJavaScript(`(async()=>{${until}
          await until(()=>count()==='2/3','Enter goes to the next match: '+count());
        })()`);
        await user.key("Enter", "Enter", 8, "\r");
        await user.key("Enter", "Enter", 8, "\r");
        await win.webContents.executeJavaScript(`(async()=>{${until}
          await until(()=>count()==='3/3'&&[...CSS.highlights.get('document-find-now')][0].toString()==='APPLE','Shift+Enter goes back and wraps to the last match: '+count());
          assert(!$('document-content').querySelector('mark')&&$('document-content').querySelector('strong').textContent==='APPLE','find leaves the document DOM as it was');
        })()`);
        for (const [query, found] of [
          ["배포 검토", "1/1"],
          ["납품기한", "1/1"],
          ["단가조정", "1/1"],
          ["셋은 굵게", "1/1"],
          ["둘. apple", "0/0"],
          ["apple", "1/3"],
        ])
          await win.webContents.executeJavaScript(`(async()=>{${until}
            const input=bar.querySelector('input');input.value=${JSON.stringify(query)};input.dispatchEvent(new Event('input'));
            await until(()=>count()===${JSON.stringify(found)},'find across formatting, beside a letter whose lowercase is longer, and not across paragraphs: '+${JSON.stringify(query)}+' '+count());
          })()`);
        await win.webContents.executeJavaScript(
          `document.querySelector('.document-find button').focus()`,
        );
        await user.key("Escape", "Escape");
        await win.webContents.executeJavaScript(`(async()=>{${until}
          await until(()=>bar.hidden&&!marks('document-find')&&!marks('document-find-now'),'Esc on a button of the bar closes it and clears the highlights');
          assert(document.activeElement!==bar.querySelector('input'),'Esc gives focus back');
        })()`);
        await win.webContents.executeJavaScript(`(async()=>{${until}
          $('open-memos').click();
          await until(()=>$('memos-dialog').open,'the note pad opens over the document');
          $('memos-dialog').querySelector('.memo-add').click();
          await until(()=>document.activeElement?.id==='new-memo-content','the new note takes the focus');
        })()`);
        await user.key("f", "KeyF", command);
        await win.webContents.executeJavaScript(`(async()=>{${until}
          await new Promise(r=>setTimeout(r,200));
          assert(bar.hidden&&document.activeElement?.id==='new-memo-content','the find shortcut pressed while writing a note went to the document behind it');
          $('memos-dialog').querySelector('.memo-compose .memo-more').click();
          $('memos-dialog').close();
        })()`);
        await user.click("#terminal .xterm-screen");
        await user.key("f", "KeyF", command);
        await win.webContents.executeJavaScript(`(async()=>{${until}
          await until(()=>document.querySelector('.conversation-find:not([hidden])'),'Command-F in a conversation opens the conversation find');
          assert(bar.hidden,'the document find stays closed while the terminal has focus');
        })()`);
        await user.key("Escape", "Escape");
        await user.click("#document-content .document-reading p");
        await user.key("f", "KeyF", command);
        await win.webContents.executeJavaScript(`(async()=>{${until}
          await until(()=>!document.querySelector('.conversation-find:not([hidden])')&&!bar.hidden&&count()==='1/3','reopening finds the last query again: '+count());
          await readWorkDocument('${work.id}','${findHtml.document_id}',1);
          assert(bar.hidden&&!bar.querySelector('input').value&&!marks('document-find'),'opening another document resets find');
          await until(()=>$('document-content').querySelector('.document-html iframe'),'the HTML document opens');
        })()`);
        let findFrame = null;
        for (let i = 0; i < 100 && !findFrame; i++) {
          findFrame = win.webContents.mainFrame.framesInSubtree.find((frame) =>
            frame.url.includes(findHtml.document_id),
          );
          if (
            findFrame &&
            !(await findFrame.executeJavaScript(
              "!!document.querySelector('p')",
            ))
          )
            findFrame = null;
          if (!findFrame) await new Promise((r) => setTimeout(r, 50));
        }
        assert.ok(findFrame, "the HTML find document frame loaded");
        const frameMarks = () =>
          findFrame.executeJavaScript(
            "[CSS.highlights.get('document-find')?.size??0,CSS.highlights.get('document-find-now')?.size??0]",
          );
        await user.click("#document-content .document-html iframe", true);
        await user.key("f", "KeyF", command);
        await win.webContents.executeJavaScript(`(async()=>{${until}
          await until(()=>!bar.hidden&&document.activeElement===bar.querySelector('input'),'Command-F inside an HTML document opens the find bar');
        })()`);
        await user.type("apple");
        await win.webContents.executeJavaScript(`(async()=>{${until}
          await until(()=>!bar.hidden&&count()==='1/3','Command-F inside an HTML document opens find and the frame reports its matches: '+count());
        })()`);
        assert.deepEqual(await frameMarks(), [3, 1]);
        const highlightColors = `(()=>{
          const style=name=>getComputedStyle(document.documentElement,"::highlight("+name+")");
          return [style("document-find").backgroundColor,style("document-find-now").backgroundColor,style("document-find-now").color]
        })()`;
        const theme = await win.webContents.executeJavaScript(
          "document.documentElement.dataset.theme",
        );
        for (const name of [theme, "latte", theme]) {
          await win.webContents.executeJavaScript(
            "document.documentElement.dataset.theme=" + JSON.stringify(name),
          );
          const wanted =
            await win.webContents.executeJavaScript(highlightColors);
          let actual = await findFrame.executeJavaScript(highlightColors);
          for (let i = 0; i < 50 && String(actual) !== String(wanted); i++) {
            await new Promise((r) => setTimeout(r, 20));
            actual = await findFrame.executeJavaScript(highlightColors);
          }
          assert.deepEqual(
            actual,
            wanted,
            "HTML matches follow the active document theme",
          );
        }
        await user.key("Enter", "Enter", 0, "\r");
        await win.webContents.executeJavaScript(`(async()=>{${until}
          await until(()=>count()==='2/3','Enter in an HTML document: '+count());
        })()`);
        await user.key("Enter", "Enter", 8, "\r");
        await win.webContents.executeJavaScript(`(async()=>{${until}
          await until(()=>count()==='1/3','Shift+Enter in an HTML document: '+count());
        })()`);
        for (const [query, found] of [
          ["배포 검토", "1/1"],
          ["단가조정", "1/1"],
          ["숨김자료", "0/0"],
          ["apple", "1/3"],
        ])
          await win.webContents.executeJavaScript(`(async()=>{${until}
            const input=bar.querySelector('input');input.value=${JSON.stringify(query)};input.dispatchEvent(new Event('input'));
            await until(()=>count()===${JSON.stringify(found)},'find in an HTML document across formatting, beside a letter whose lowercase is longer, and not in hidden text: '+${JSON.stringify(query)}+' '+count());
          })()`);
        await user.key("Escape", "Escape");
        await win.webContents.executeJavaScript(`(async()=>{${until}
          await until(()=>bar.hidden&&document.activeElement===$('document-content').querySelector('iframe'),'Esc closes find and gives focus back to the document');
        })()`);
        assert.deepEqual(await frameMarks(), [0, 0]);
        await user.key("f", "KeyF", command);
        await win.webContents.executeJavaScript(`(async()=>{${until}
          await until(()=>!bar.hidden&&document.activeElement===bar.querySelector('input'),'Command-F inside an HTML document opens the find bar');
        })()`);
        await user.type("parent");
        await win.webContents.executeJavaScript(`(async()=>{${until}
          await until(()=>!bar.hidden&&count()==='0/0','the script Jipsa adds to an HTML document is not searched: '+count());
        })()`);
        await user.key("Escape", "Escape");
        await win.webContents.executeJavaScript(`(async()=>{${until}
          await until(()=>bar.hidden&&document.activeElement===$('document-content').querySelector('iframe'),'the cursor is inside the HTML document');
          await new Promise(r=>setTimeout(r,900));
        })()`);
        await user.key("[", "BracketLeft", command);
        await win.webContents.executeJavaScript(`(async()=>{${until}
          await until(()=>selectedDocument?.document_id!=='${findHtml.document_id}','the back key pressed inside an HTML document does not go back');
        })()`);
        await win.webContents.executeJavaScript(`(async()=>{${until}
          await readWorkDocument('${work.id}','${linesDoc.document_id}',1);
          const lines=()=>JSON.stringify([...$('document-content').querySelectorAll('[data-source-line]')].map(block=>block.dataset.noteQuote+'|'+block.querySelectorAll('.note-anchor').length));
          const drawn=lines();
          $('document-notes-toggle').click();$('document-notes-toggle').click();
          assert(drawn===JSON.stringify(['항목|2','하위 항목|1','이름 값|1','가 1|1'])&&lines()===drawn,'a line quote is the text of its own line, with table cells apart, and stays so when the requests are drawn again: '+drawn+' '+lines());
        })()`);
        const checkRepo = new SqliteRepository(
            path.join(dir, "work.db"),
            false,
          ),
          checkDocs = new WorkDocuments(checkRepo);
        assert.deepEqual(
          checkDocs
            .notes(work.id, first.document_id)
            .map((n) => [n.text, !!n.sent])
            .sort(),
          [
            ["EDITED quoted request", true],
            ["문단 바로 옆에서 작성", true],
            [
              "전체 범위를 조금 줄여주세요.\n기획과 Spec의 영향도 알려주세요.",
              true,
            ],
          ],
        );
        assert.equal(
          checkDocs.read(work.id, first.document_id, 1).sha256,
          first.sha256,
        );
        checkRepo.close();
        console.log(
          "PASS: find in Markdown and HTML documents and in the document window (count, next/previous, Esc, reset on another document, the terminal keeps its own find), a request sent from the document window reaches the main window's conversation, HTML document selection note, gutter note, line highlight/count/filter, exact source version/range, selection/whole note, edit, versions, exact editable handoff, sent mark, manual Enter, explicit conversation target, document/Work isolation, persistence, desktop/narrow layout",
        );
        clearTimeout(timeout);
        if (process.argv.includes("--keep-open")) {
          console.log("READY_FOR_NATIVE_REVIEW", dir);
          return;
        }
        await win.webContents.executeJavaScript("rpc('stop')");
        app.quit();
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
