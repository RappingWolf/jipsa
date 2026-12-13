require("./hidden-windows.cjs");
const { app } = require("electron");
const { mkdtempSync, writeFileSync, chmodSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-diff-ui-"));
process.env.JIPSA_DATA_DIR = dataDir;
const timeout = setTimeout(() => {
  console.error("UI verification timed out", dataDir);
  app.exit(1);
}, 170000);
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const { Workspace, WorkDocuments } = require("../dist/packages/application");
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
  const spec = join(dataDir, "문서 관리 Spec.md"),
    terminal = join(dataDir, "터미널 입력 Spec.md");
  writeFileSync(spec, "# 문서 관리\n\n이전 요구");
  const first = docs.register(work.id, "spec", spec);
  writeFileSync(
    spec,
    "# 문서 관리\n\n## 목적\n여러 문서를 이름으로 구분합니다.\n\n- 대화 옆에서 열기\n- 문서별 버전 보존\n- 확대와 닫기\n\n| 대상 | 동작 |\n| --- | --- |\n| Spec | 독립 문서 |",
  );
  docs.register(work.id, "spec", spec);
  writeFileSync(
    spec,
    "# 문서 관리\n\n세 번째 변경\n<script>globalThis.diffInjected=true</script>\n\n## 변경 제안\n```diff\n@@ 알림 분기 @@\n- const user = order.userId ?? return\n  if (isAppOrder) {\n+   const user = order.userId ?? return\n    sendAppPush(user)\n  }\n+ sendWebhookEvent()\n```\n\n## 동작 설명\n```pseudocode\n외부 연동 주문이면:\n  웹훅 이벤트를 보낸다\n앱 주문이면:\n  사용자 ID를 확인하고 앱 푸시를 보낸다\n```\n",
  );
  docs.register(work.id, "spec", spec);
  docs.saveNote(work.id, first.document_id, 3, "원문 메모 보존", "", "", {
    start: 3,
    end: 3,
  });
  writeFileSync(
    terminal,
    "# 터미널 입력\n\n출력 중 입력 증상은 별도 진단 중입니다.",
  );
  const terminalDoc = docs.register(work.id, "spec", terminal);
  writeFileSync(
    terminal,
    "# 터미널 입력\n\n출력 중 입력 증상은 진단을 마쳤습니다.",
  );
  docs.register(work.id, "spec", terminal);
  repo.close();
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
      assert(document.querySelectorAll('#work-document-list button.item[data-document]').length===2,'independent document list');
      document.querySelector('button.item[data-document="${first.document_id}"]').click();
      await wait(()=>selectedDocument?.version===3 && documentNotes.length===1);
      document.getElementById('document-compare').click();
      await wait(()=>document.querySelectorAll('.document-diff-row.add').length);
      assert(document.getElementById('document-diff-base').value==='2','default previous version');
      assert(document.getElementById('document-diff').textContent.includes('세 번째 변경'),'diff new content');
      assert(document.getElementById('document-diff').textContent.includes('<script>'),'raw markup visible');
      assert(!globalThis.diffInjected && !document.getElementById('document-diff').querySelector('script'),'safe text rendering');
      assert(getComputedStyle(document.getElementById('document-content')).display==='none','original hidden during diff');
      assert(getComputedStyle(document.getElementById('document-note-tools')).display==='none','notes hidden during diff');
      document.getElementById('document-diff-base').value='1';document.getElementById('document-diff-base').dispatchEvent(new Event('change'));
      await wait(()=>document.getElementById('document-diff').textContent.includes('이전 요구'));
      assert(document.querySelector('.document-diff-row.remove'),'removed row');
      document.getElementById('document-compare').click();
      assert(document.getElementById('document-diff').hidden,'back to original');
      assert(getComputedStyle(document.getElementById('document-note-tools')).display!=='none','original notes restored');
      assert(document.querySelector('#document-content .has-document-note'),'note anchor preserved');
      const removed=document.querySelector('#document-content .diff-remove');
      const added=document.querySelector('#document-content .diff-add');
      assert(removed && added,'fenced diff lines classified');
      const dangerSoft=document.body.appendChild(document.createElement('i'));dangerSoft.style.background='var(--danger-soft)';
      assert(getComputedStyle(removed).backgroundColor===getComputedStyle(dangerSoft).backgroundColor,'removed line red');dangerSoft.remove();
      assert(getComputedStyle(added).backgroundColor==='rgb(231, 240, 225)','added line green');
      assert(removed.dataset.sourceLine==='9','original source line retained');
      assert(document.querySelector('#document-content pre[data-language="pseudocode"]').textContent.includes('  웹훅 이벤트를 보낸다'),'pseudocode indentation retained');
      const sample=renderDocumentMarkdown(${JSON.stringify("````diff\n+ safe <img src=x onerror=alert(1)>\n```\n- still diff\n````\n```text\n+ plain\n```\n~~~diff\n- removed\n~~~")});
      assert(sample.querySelectorAll('.diff-add').length===1 && sample.querySelectorAll('.diff-remove').length===2,'fence length and tilde boundaries');
      assert(!sample.querySelector('img') && !sample.querySelector('pre[data-language="text"] .diff-add'),'safe text and no color outside diff');
      const nested=renderDocumentMarkdown(${JSON.stringify("- a\n  - a1\n    1. a1x\n  - a2\n- b\n1. c")});
      assert(nested.querySelectorAll(':scope>ul>li').length===2 && nested.querySelectorAll(':scope>ul>li:first-child>ul>li').length===2 && nested.querySelector('ul ul li ol li')?.textContent==='a1x' && nested.querySelector(':scope>ol>li')?.textContent==='c','indented list items nest under their parent item');
      const marks=renderDocumentMarkdown(${JSON.stringify("*기울임* _밑줄 기울임_ ***굵은 기울임*** ~~취소선~~ snake_case_name 2 * 3 * 4 <b>그대로</b>\n> 인용 *강조*\n> 둘째 줄\n- [ ] 할 일\n- [x] 한 일\n---\n끝")});
      const texts=(tag)=>JSON.stringify([...marks.querySelectorAll(tag)].map(node=>node.textContent));
      assert(texts('em')==='["기울임","밑줄 기울임","굵은 기울임","강조"]'&&marks.querySelector('strong > em')?.textContent==='굵은 기울임'&&texts('del')==='["취소선"]','emphasis, bold emphasis and strikethrough are drawn: '+texts('em')+texts('del'));
      assert(marks.querySelector('p').textContent==='기울임 밑줄 기울임 굵은 기울임 취소선 snake_case_name 2 * 3 * 4 <b>그대로</b>'&&!marks.querySelector('b'),'a name with underscores, a lone asterisk and HTML tags stay as written: '+marks.querySelector('p').textContent);
      assert(JSON.stringify([...marks.querySelectorAll('blockquote')].map(quote=>quote.dataset.sourceLine+quote.textContent))==='["2인용 강조","3둘째 줄"]','each quote line is a quote that keeps its source line');
      const todos=[...marks.querySelectorAll('li')].map(item=>[item.dataset.sourceLine,item.textContent,item.querySelector('input[type=checkbox]')?.checked,item.querySelector('input[type=checkbox]')?.disabled]);
      assert(JSON.stringify(todos)==='[["4","할 일",false,true],["5","한 일",true,true]]','to-do items show a box that is ticked or not: '+JSON.stringify(todos));
      assert(marks.querySelector('hr')?.dataset.sourceLine==='6'&&marks.lastElementChild.dataset.sourceLine==='7'&&marks.lastElementChild.textContent==='끝','a line of dashes is a rule and the lines after it keep their numbers');
      const crlf=renderDocumentMarkdown(${JSON.stringify("# 제목\r\n- 항목\r\n> 인용\r\n끝\r\n")});
      const crlfShown=JSON.stringify([...crlf.children].map(node=>node.localName+":"+node.textContent));
      assert(crlfShown==='["h1:제목","ul:항목","blockquote:인용","p:끝"]','a document saved with Windows line endings draws its headings, lists and quotes: '+crlfShown);

      document.getElementById('document-versions').value='1';document.getElementById('document-versions').dispatchEvent(new Event('change'));
      await wait(()=>selectedDocument?.version===1);
      document.getElementById('document-compare').click();
      await wait(()=>selectedDocument?.version===2&&document.getElementById('document-diff-base')?.value==='1'&&document.querySelector('.document-diff-row'));
      assert([...document.getElementById('document-diff-base').options].every(o=>Number(o.value)<2),'newer version offered as the base');
      document.getElementById('document-compare').click();
      document.getElementById('document-versions').value='3';document.getElementById('document-versions').dispatchEvent(new Event('change'));
      await wait(()=>selectedDocument?.version===3);
      document.getElementById('document-compare').click();await wait(()=>document.querySelector('.document-diff-row'));
      document.getElementById('document-versions').value='2';document.getElementById('document-versions').dispatchEvent(new Event('change'));
      await wait(()=>selectedDocument?.version===2 && document.getElementById('document-diff-base')?.value==='1' && document.querySelector('.document-diff-row'));
      assert(documentDiffMode,'version selection stays in diff');
      const originalRpc=rpc;let release;
      rpc=async(action,data)=>{const result=await originalRpc(action,data);if(action==='document_compare')await new Promise(resolve=>release=()=>resolve());return result};
      const pending=showDocumentDiff(3);await wait(()=>release);
      chooseWork(${JSON.stringify(other.id)});await refreshDocuments();release();await pending;rpc=originalRpc;
      assert(document.getElementById('document-diff').hidden && document.getElementById('document-diff').textContent==='','stale compare excluded after Work switch');
      await selectSession(${JSON.stringify(session.id)});await refreshDocuments();
      document.querySelector('button.item[data-document="${first.document_id}"]').click();await wait(()=>selectedDocument?.version===3 && documentNotes.length===1);
      document.getElementById('document-compare').click();await wait(()=>document.querySelector('.document-diff-row'));
      document.getElementById('document-close').click();
      assert(!documentDiffMode && getComputedStyle(document.getElementById('documents-pane')).display==='none','close resets diff');
      document.querySelector('button.item[data-document="${terminalDoc.document_id}"]').click();await wait(()=>selectedDocument?.document_id===${JSON.stringify(terminalDoc.document_id)} && selectedDocument.version===2);
      document.getElementById('document-compare').click();await wait(()=>document.querySelector('.document-diff-row.add .document-diff-change'));
      assert(document.querySelector('.document-diff-row.remove .document-diff-change').textContent==='별도 진단 중입'&&document.querySelector('.document-diff-row.add .document-diff-change').textContent==='진단을 마쳤습','only the changed part of a line is marked');
      document.getElementById('document-close').click();
      document.querySelector('button.item[data-document="${first.document_id}"]').click();await wait(()=>selectedDocument?.version===3 && documentNotes.length===1);
      document.getElementById('document-compare').click();await wait(()=>document.querySelector('.document-diff-row'));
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
            join(dataDir, "diff-" + width + ".png"),
            (await win.webContents.capturePage()).toPNG(),
          );
        }
        await win.webContents.executeJavaScript(
          "document.getElementById('document-compare').click()",
        );
        for (const width of [1200, 700]) {
          win.setSize(width, 850);
          await win.webContents.executeJavaScript(
            "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))",
          );
          writeFileSync(
            join(dataDir, "fenced-diff-" + width + ".png"),
            (await win.webContents.capturePage()).toPNG(),
          );
        }
        win.setSize(1200, 850);
        console.log(
          JSON.stringify({
            result: "pass",
            dataDir,
            checks: [
              "default and selectable comparison base",
              "version selection and original switching",
              "preserved note anchors",
              "safe raw text rendering",
              "fenced diff colors and source lines; pseudocode indentation",
              "stale Work response exclusion",
              "desktop/narrow layout",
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
