require("./hidden-windows.cjs");
const { app } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jipsa-handoff-ui-"));
process.env.JIPSA_DATA_DIR = dir;
fs.writeFileSync(path.join(dir, "language.json"), '"ko"');
let win;
const timeout = setTimeout(() => {
  console.error("handoff UI timeout", dir);
  app.exit(1);
}, 170000);
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const {
    Workspace,
    WorkDocuments,
    workGuide,
  } = require("../dist/packages/application");
  const repo = new SqliteRepository(path.join(dir, "work.db"));
  const workspace = new Workspace(repo),
    docs = new WorkDocuments(repo);
  const { work } = await workspace.dispatch("create_work", {
    title: "이어가기 검증",
    brief: "매크로 키보드와 관리자 다이어리",
    references: [],
  });
  const { session } = await workspace.dispatch("session", {
    agent: "claude",
    cwd: dir,
    work_id: work.id,
  });
  repo.update("sessions", { id: session.id }, { title: "기존 대화 보존" });
  const file = path.join(dir, "업무 이어가기.md");
  fs.writeFileSync(
    file,
    "# 결정\n기존 문서를 유지합니다.\n# 완료\n첫 번째 검증\n",
  );
  const first = docs.register(work.id, "report", file);
  fs.writeFileSync(
    file,
    "# 결정과 이유\n강제 Workflow를 사용하지 않습니다.\n# 완료와 근거\n문서 저장 검사 통과\n# 남은 일\n실제 IME 확인\n# 필요한 문서\nSpec v2\n# 다음 행동\n좁은 창에서 디자인 확인\n",
  );
  docs.register(work.id, "report", file, [], first.document_id);
  repo.close();
  const fixture = path.join(dir, "fixture-cli"),
    capture = path.join(dir, "input.bin"),
    launches = path.join(dir, "launches.jsonl");
  fs.writeFileSync(
    fixture,
    `#!${path.resolve("node_modules/node/bin/node")}\nconst fs=require('node:fs');fs.appendFileSync(${JSON.stringify(launches)},JSON.stringify(process.argv.slice(2))+'\\n');process.stdin.setRawMode(true);process.stdin.resume();process.stdout.write('격리 검증 CLI — 실제 AI 아님\\r\\n› ');process.stdin.on('data',data=>{fs.appendFileSync(${JSON.stringify(capture)},data);process.stdout.write(data)});\n`,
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
        const result = await win.webContents.executeJavaScript(`(async () => {
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async(check,label)=>{for(let i=0;i<720;i++){if(check())return;await wait(50)}throw Error(label+' '+$('alert').textContent)};
          const assert=(condition,label)=>{if(!condition)throw Error(label)};
          const screen=()=>{const b=terminal.buffer.active;return Array.from({length:b.length},(_,i)=>b.getLine(i)?.translateToString()).join('\\n')};
          await until(()=>build&&listing.sessions.length&&!refreshPromise,'bootstrap');
          await selectSession('${session.id}');await launch();
          await until(()=>terminalSessions.get(selected)?.ready&&screen().includes('격리 검증 CLI'),'source running');await refresh();
          const sourceState=terminalSessions.get(selected), sourceTerminal=terminal;
          await openHandoff();
          assert($('session-work').disabled&&$('session-work').value==='${work.id}','Work origin not fixed');
          assert($('agent').value==='claude'&&$('cwd').value===${JSON.stringify(fs.realpathSync(dir))},'source provider/folder defaults');
          assert($('start').disabled&&!$('handoff-reviewed').checked,'empty context may start');
          $('handoff-request').click();await until(()=>$('macros-dialog').open&&$('macro-prompt').value.includes('현재 업무 상태'),'handoff macro preview');
          $('macro-insert').click();await until(()=>!$('macros-dialog').open,'handoff macro inserted');
          await wait(100);
          await openHandoff();await until(()=>$('handoff-document').options.length===2,'document list');
          assert($('handoff-document').options[1].textContent.includes('v2'),'latest source version not explicit');
          const originalRpc=rpc;
          let importReads=0, releaseImport;
          const importGate=new Promise(resolve=>{releaseImport=resolve});
          rpc=async(action,data)=>{if(action==='document_read'){importReads++;await importGate}return originalRpc(action,data)};
          $('handoff-document').value='${first.document_id}';$('handoff-document').dispatchEvent(new Event('change'));$('handoff-import').click();
          await until(()=>importReads===1,'pending document import');
          assert(sessionHandoff.loading&&$('handoff-document').disabled&&$('handoff-import').disabled,'pending import must lock selection and import');
          $('handoff-import').click();
          await importHandoffDocument(sessionHandoff);
          assert(importReads===1,'pending document import accepted a second read');
          releaseImport();
          await until(()=>sessionHandoff.preview.includes('문서 저장 검사 통과'),'saved report imported');
          assert(!$('handoff-document').disabled&&!sessionHandoff.loading,'document import failed to unlock');
          rpc=originalRpc;
          assert($('handoff-content').value.includes('v2')&&!$('handoff-reviewed').checked,'import must reset review');
          $('handoff-reviewed').click();assert(!$('start').disabled,'review failed to enable start');
          $('handoff-content').value+='\\n사용자 검토: 구현한 일과 계획을 구분합니다.\\n';$('handoff-content').dispatchEvent(new Event('input'));
          assert(!$('handoff-reviewed').checked&&$('start').disabled,'editing failed to invalidate review');
          await until(()=>sessionHandoff.preview.includes('사용자 검토'),'edited preview');
          const valid=$('handoff-content').value;
          $('handoff-content').value='x'.repeat(16001);$('handoff-content').dispatchEvent(new Event('input'));
          assert($('handoff-content').value.length===16001&&$('start').disabled&&!$('handoff-error').hidden,'long content truncated or accepted');
          $('handoff-content').value=valid;$('handoff-content').dispatchEvent(new Event('input'));
          await until(()=>sessionHandoff.preview.includes('사용자 검토'),'restored preview');
          $('handoff-reviewed').click();
          const guide=$('work-guide').textContent,preview=$('work-prompt').value+'\\n\\n'+guide;
          const expectedGuide=${JSON.stringify(workGuide().trim())};
          assert(guide.trim()===expectedGuide&&!$('work-prompt').value.includes(expectedGuide),'Work guide not folded under the preview');
          assert(!preview.includes('아직 구현을 시작하지 마세요'),'old first-discussion instruction conflicts with continuation');
          let sessionRequests=0, releaseSession;
          const sessionGate=new Promise(resolve=>{releaseSession=resolve});
          const sessionCount=listing.sessions.length;
          rpc=async(action,data)=>{if(action==='session'){sessionRequests++;await sessionGate}return originalRpc(action,data)};
          $('start').click();
          await until(()=>sessionSubmitting&&sessionRequests===1,'pending session creation');
          assert([...$('new-form').querySelectorAll('input,select,textarea,button')].every(control=>control.disabled),'pending create must lock all controls');
          const cancel=new Event('cancel',{cancelable:true});$('new-dialog').dispatchEvent(cancel);
          assert(cancel.defaultPrevented&&$('new-dialog').open,'pending create allowed dialog cancellation');
          await refreshHandoffPrompt();
          $('new-form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
          await wait(50);
          assert(sessionRequests===1,'duplicate submission created another session request');
          releaseSession();
          await until(()=>selected!=='${session.id}'&&terminalSessions.get(selected)?.ready&&screen().includes('격리 검증 CLI'),'new session launched');
          await until(()=>!sessionSubmitting,'session submission completion');
          rpc=originalRpc;await refresh();
          assert(listing.sessions.length===sessionCount+1,'duplicate submission created more than one session');
          const next=listing.sessions.find(s=>s.id===selected);
          assert(next.initial_prompt+'\\n\\n'+guide===preview,'actual prompt differs from reviewed preview');
          assert(next.work_id==='${work.id}'&&next.agent==='claude','new session scope changed');
          assert(listing.sessions.find(s=>s.id==='${session.id}').runtime==='running','original process was stopped');
          assert(terminalSessions.get('${session.id}')===sourceState&&sourceState.term===sourceTerminal,'source terminal was recreated');
          return { next:next.id, preview, initial: '${session.id}' };
        })()`);
        const bytes = fs.readFileSync(capture, "utf8");
        assert.ok(
          bytes.includes("\x1b[200~") && bytes.includes("\x1b[201~"),
          "macro must use paste boundaries",
        );
        assert.ok(!bytes.includes("\r"), "macro request must not send Enter");
        const argv = fs
          .readFileSync(launches, "utf8")
          .trim()
          .split("\n")
          .map(JSON.parse);
        assert.equal(argv.length, 2);
        assert.equal(argv[1].at(-1), result.preview);
        for (const [width, height] of [
          [1200, 900],
          [700, 700],
        ]) {
          win.setSize(width, height);
          await new Promise((r) => setTimeout(r, 200));
          const layout = await win.webContents.executeJavaScript(
            `(async()=>{await openHandoff();await new Promise(r=>setTimeout(r,100));const d=$('new-dialog'),r=d.getBoundingClientRect();return {inside:r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight,overflow:d.scrollWidth>d.clientWidth,textarea:$('handoff-content').clientWidth};})()`,
          );
          assert.ok(
            layout.inside && !layout.overflow && layout.textarea > 200,
            JSON.stringify(layout),
          );
          fs.writeFileSync(
            path.join(dir, "handoff-" + width + ".png"),
            (await win.webContents.capturePage()).toPNG(),
          );
          await win.webContents.executeJavaScript("$('new-dialog').close()");
        }
        console.log(
          "PASS: handoff macro paste without Enter, exact report version, review reset, no truncation, preview with the folded guide = CLI first prompt, original runtime preserved, pending import/create concurrency, wide/narrow dialog",
        );
        clearTimeout(timeout);
        if (process.argv.includes("--keep-open")) {
          win.setSize(1200, 900);
          await win.webContents.executeJavaScript(
            `selectSession('${session.id}').then(()=>openHandoff())`,
          );
          console.log("READY_FOR_NATIVE_REVIEW", dir);
          return;
        }
        await win.webContents.executeJavaScript(
          `Promise.all([rpc('stop',{session:'${session.id}'}),rpc('stop',{session:'${result.next}'})])`,
        );
        app.exit(0);
      } catch (e) {
        console.error(e);
        clearTimeout(timeout);
        app.exit(1);
      }
    });
  });
  require("../dist/apps/desktop/main/index.js");
})().catch((e) => {
  console.error(e);
  app.exit(1);
});
