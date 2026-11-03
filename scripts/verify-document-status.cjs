require("./hidden-windows.cjs");
const { app } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jipsa-status-ui-"));
process.env.JIPSA_DATA_DIR = dir;
const timer = setTimeout(() => {
  console.error("status UI timeout", dir);
  app.exit(1);
}, 170000);
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const { Workspace, WorkDocuments } = require("../dist/packages/application");
  const db = path.join(dir, "work.db"),
    repo = new SqliteRepository(db);
  const { work } = await new Workspace(repo).dispatch("create_work", {
    title: "문서 AI 상태 관리",
    brief: "문서와 구현 완료 구분",
    references: [],
  });
  const file = path.join(dir, "제품 기획.md");
  fs.writeFileSync(file, "# 제품 기획\n\nAI 매크로 키보드와 관리자 다이어리");
  const plan = new WorkDocuments(repo).register(work.id, "plan", file);
  const spec = new WorkDocuments(repo).register(work.id, "spec", file);
  repo.close();
  const cli = (...args) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [path.resolve("dist/apps/cli/index.js"), db, work.id, ...args],
        {
          encoding: "utf8",
          env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
        },
      ),
    );
  app.once("browser-window-created", (_, win) => {
    win.webContents.on("did-finish-load", async () => {
      try {
        if (
          await win.webContents.executeJavaScript(
            "window.jipsa.language!=='ko'",
          )
        ) {
          await win.webContents.executeJavaScript(
            "window.jipsa.setLanguage('ko')",
          );
          win.webContents.reload();
          return;
        }
        await win.webContents.executeJavaScript(`(async()=>{
      const wait=async(f)=>{for(let i=0;i<900;i++){if(f())return;await new Promise(r=>setTimeout(r,40));}throw Error('UI timeout')};
      await wait(()=>build&&listing.works?.length&&!refreshPromise);
      chooseWork('${work.id}');collapsedWorks.delete('${work.id}');draw();await refreshDocuments();await readWorkDocument('${work.id}','${plan.document_id}',1);
    })()`);
        await win.webContents.executeJavaScript(`(async()=>{
      error(Error('band check'));
      await new Promise(r=>setTimeout(r,3200));
      if($('alert').hidden)throw Error('alert band hid while a document was open');
      $('alert').click();
      if(!$('alert').hidden)throw Error('alert band did not hide on click');
      documentView('conversation');
      activateTerminalLink({metaKey:true},'jipsa://doc/${plan.document_id}');
      for(let i=0;i<100&&!(selectedDocument?.document_id==='${plan.document_id}'&&$('document-split').dataset.view!=='conversation');i++)await new Promise(r=>setTimeout(r,40));
      if(selectedDocument?.document_id!=='${plan.document_id}')throw Error('document link did not open the document');
    })()`);
        cli(
          "status",
          plan.document_id,
          "1",
          "review",
          "--reason",
          "기준 변경 내용을 검토해 주세요",
          "--revision",
          "0",
        );
        await win.webContents.executeJavaScript(`(async()=>{
      for(let i=0;i<720;i++){if($('document-status').textContent.includes('검토 필요')&&document.querySelector('.document-row[data-document="${plan.document_id}"] .state-badge').title.includes('AI·CLI'))break;await new Promise(r=>setTimeout(r,50));}
      if(!document.querySelector('#document-status button').title.includes('AI·CLI'))throw Error('CLI update not reflected in open document');
      if(!document.querySelector('[data-document="${plan.document_id}"]').textContent.includes('검토 필요'))throw Error('list status missing');
      document.querySelector('#document-status button.document-status-button').click();
      if($('document-status-evidence').value!=='기준 변경 내용을 검토해 주세요')throw Error('evidence missing');
    })()`);
        cli(
          "status",
          plan.document_id,
          "1",
          "draft",
          "--reason",
          "AI가 추가 자료를 반영 중",
          "--revision",
          "1",
        );
        await win.webContents.executeJavaScript(`(async()=>{
      const wait=async(f)=>{for(let i=0;i<900;i++){if(f())return;await new Promise(r=>setTimeout(r,40));}throw Error('UI timeout')};
      $('document-status-choice').value='ready';$('document-status-evidence').value='사용자 검토 완료';
      document.querySelector('.document-status-dialog form').requestSubmit();
      await wait(()=>document.querySelector('.document-status-dialog .dialog-error'));
      if(!document.querySelector('.document-status-dialog').open)throw Error('conflict dismissed user edit');
      const original=window.confirm;window.confirm=()=>true;document.querySelector('.document-status-dialog button[type=button]').click();window.confirm=original;
      await wait(()=>!document.querySelector('.document-status-dialog'));
      await refreshDocuments();document.querySelector('#document-status button.document-status-button').click();
      if(!document.querySelector('.document-state-history').textContent.includes('기준 변경'))throw Error('history missing');
      $('document-status-choice').value='ready';$('document-status-evidence').value='목표·범위·성공 기준 확인';
      document.querySelector('.document-status-dialog form').requestSubmit();
      await wait(()=>!document.querySelector('.document-status-dialog'));
      await wait(()=>$('document-status').textContent.includes('작성 완료')&&document.querySelector('#document-status button').title.includes('사용자'));
      document.querySelector('#document-status button.document-status-button').click();
      $('document-status-choice').value='adopted';$('document-status-evidence').value='';
      document.querySelector('.document-status-dialog form').requestSubmit();
      await wait(()=>!document.querySelector('.document-status-dialog'));
      await wait(()=>document.querySelector('#document-status .document-status-button.adopted')?.textContent.includes('채택됨'));
    })()`);
        const current = cli("status", plan.document_id, "1");
        assert.equal(current.state.status, "adopted");
        assert.equal(current.history.length, 4);
        assert.throws(
          () =>
            cli(
              "status",
              plan.document_id,
              "1",
              "review",
              "--reason",
              "AI가 다시 보려 함",
              "--revision",
              "4",
            ),
          (error) => error.stdout.includes("record again with their answer"),
        );
        cli(
          "status",
          spec.document_id,
          "1",
          "ready",
          "--reason",
          "Spec 문서 작성 완료",
          "--revision",
          "0",
        );
        assert.throws(
          () =>
            cli(
              "status",
              spec.document_id,
              "1",
              "implementation",
              "doing",
              "--reason",
              "구현은 진행 중",
              "--revision",
              "0",
            ),
          (error) =>
            error.stdout.includes("status DOCUMENT_ID VERSION STATE --reason"),
        );
        await win.webContents.executeJavaScript(
          `(async()=>{await refreshDocuments();await readWorkDocument('${work.id}','${spec.document_id}',1)})()`,
        );
        const text = await win.webContents.executeJavaScript(
          "$('document-status').textContent",
        );
        assert.ok(text.includes("작성 완료") && !text.includes("구현"));
        assert.equal(
          await win.webContents.executeJavaScript(
            `document.querySelector('.document-row[data-document="${spec.document_id}"] .state-badge').textContent`,
          ),
          "작성 완료 · AI",
        );
        for (const width of [1200, 700]) {
          win.setSize(width, 850);
          await win.webContents.executeJavaScript(
            "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))",
          );
          const overflow = await win.webContents.executeJavaScript(
            "document.documentElement.scrollWidth>innerWidth",
          );
          assert.equal(overflow, false);
          fs.writeFileSync(
            path.join(dir, "status-" + width + ".png"),
            (await win.webContents.capturePage()).toPNG(),
          );
        }
        fs.writeFileSync(file, "# 제품 기획\n\n새 범위");
        cli("save", "plan", file, "--document", plan.document_id);
        await win.webContents.executeJavaScript(
          `(async()=>{await refreshDocuments();await readWorkDocument('${work.id}','${plan.document_id}',2);if(!$('document-status').textContent.includes('재확인')||!document.querySelector('#document-status .document-status-button.unrecorded'))throw Error('completion copied to new version')})()`,
        );
        console.log(
          "PASS: external CLI updates visible in list and open document, human edit conflict protection, history, document status only with AI-recorded badges, new-version recheck, 1200/700px",
          dir,
        );
        clearTimeout(timer);
        if (process.argv.includes("--keep-open")) {
          win.setSize(1200, 850);
          await win.webContents.executeJavaScript(
            `(async()=>{await refreshDocuments();await readWorkDocument('${work.id}','${spec.document_id}',1)})()`,
          );
          console.log("NATIVE", dir);
          return;
        }
        app.exit(0);
      } catch (e) {
        console.error(e);
        app.exit(1);
      }
    });
  });
  require("../dist/apps/desktop/main");
})().catch((e) => {
  console.error(e);
  app.exit(1);
});
