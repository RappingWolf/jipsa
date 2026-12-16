require("./hidden-windows.cjs");
const { app } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jipsa-first-message-ui-"));
process.env.JIPSA_DATA_DIR = dir;
const timer = setTimeout(() => {
  console.error("first message timeout", dir);
  app.exit(1);
}, 170000);
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const { Workspace } = require("../dist/packages/application");
  const repo = new SqliteRepository(path.join(dir, "work.db")),
    workspace = new Workspace(repo);
  const { work } = await workspace.dispatch("create_work", {
    title: "첫 메시지 검증",
    brief: "기존 업무 요청 보존",
    references: [],
  });
  const { work: other } = await workspace.dispatch("create_work", {
    title: "다른 업무",
    brief: "다른 요청",
    references: [],
  });
  repo.close();
  const launches = path.join(dir, "launches.jsonl"),
    fixture = path.join(dir, "fixture-cli");
  fs.writeFileSync(
    fixture,
    `#!${path.resolve("node_modules/node/bin/node")}\nrequire('node:fs').appendFileSync(${JSON.stringify(launches)},JSON.stringify(process.argv.slice(2))+'\\n');process.stdin.setRawMode(true);process.stdin.resume();process.stdout.write('검증용 CLI\\r\\n');\n`,
  );
  fs.chmodSync(fixture, 0o700);
  require("../dist/packages/agents").executable = (agent) =>
    agent === "shell" ? "/bin/sh" : fixture;
  app.once("browser-window-created", (_, win) => {
    win.webContents.once("did-finish-load", async () => {
      try {
        const result = await win.webContents.executeJavaScript(`(async()=>{
      const wait=async(fn)=>{for(let i=0;i<900;i++){if(fn())return;await new Promise(r=>setTimeout(r,30));}throw Error('timeout '+$('alert').textContent)};
      const assert=(x,m)=>{if(!x)throw Error(m)};
      const ready=()=>{const b=terminal?.buffer.active;return b&&Array.from({length:b.length},(_,i)=>b.getLine(i)?.translateToString()).join('').includes('검증용 CLI')};
      await wait(()=>build&&!refreshPromise&&listing.works?.length===2);
      $('conversation-terminal').click();
      await wait(()=>dock.term&&listing.sessions.find(s=>s.id===dock.sid)?.runtime==='running');
      assert($('alert').hidden&&listing.sessions.find(s=>s.id===dock.sid).cwd===(await window.jipsa.bootstrap()).home,'the first terminal of a new install is not in the home folder');
      await rpc('stop',{session:dock.sid});$('dock-close').click();
      openNew('${work.id}');
      assert($('work-prompt').disabled,'generation must disable editing');
      await wait(()=>!$('start').disabled);
      assert($('cwd').value==='','first run suggests a folder nobody chose');
      assert(getComputedStyle($('cwd').closest('label'),'::before').content==='"* "','required folder has no marker');
      $('start').click();
      assert($('new-dialog').open&&$('cwd').validationMessage===t('이 칸을 채우세요.'),'required message not in the app language: '+$('cwd').validationMessage);
      $('cwd').value='x';$('cwd').dispatchEvent(new Event('input',{bubbles:true}));
      assert($('cwd').validity.valid,'typing kept the required message');
      $('cwd').value='';
      const dialog=$('new-dialog');$('work-prompt').style.height='2000px';dialog.scrollTop=0;
      const box=dialog.getBoundingClientRect(),start=$('start').getBoundingClientRect();
      assert(dialog.scrollHeight>dialog.clientHeight&&start.top>=box.top&&start.bottom<=box.bottom+1,'start button scrolled out of a tall dialog');
      $('work-prompt').style.height='';
      assert(!$('work-prompt').readOnly&&!$('work-prompt').disabled,'first message is not editable');
      const guide=$('work-guide').textContent;
      assert(!$('work-guide-box').hidden&&!$('work-guide-box').open&&guide.includes('jipsa board')&&!$('work-prompt').value.includes(guide),'jipsa guide not folded out of the first message');
      $('agent').value='codex';$('agent').dispatchEvent(new Event('change'));
      $('session-work').value='${other.id}';$('session-work').dispatchEvent(new Event('change'));
      assert($('agent').value==='codex'&&[...$('permission').options].some(o=>o.value===$('permission').value),'choosing a Work replaced the AI the person picked: '+$('agent').value);
      $('session-work').value='${work.id}';$('session-work').dispatchEvent(new Event('change'));
      await wait(()=>!$('start').disabled);
      const first='  직접 수정한 메시지\\n사용법은 접힌 채 붙습니다.\\n';
      $('work-prompt').value=first;$('work-prompt').dispatchEvent(new Event('input'));
      const originalConfirm=window.confirm;window.confirm=()=>false;
      $('session-work').value='${other.id}';$('session-work').dispatchEvent(new Event('change'));
      assert($('session-work').value==='${work.id}'&&$('work-prompt').value===first,'cancelled Work change discarded edit');
      $('cancel').click();assert($('new-dialog').open,'cancel discarded edit');
      window.confirm=originalConfirm;
      $('agent').value='codex';$('cwd').value=${JSON.stringify(fs.realpathSync(dir))};
      $('new-session-title').value='  배포 준비 대화  ';
      $('start').click();await wait(()=>selected&&terminalSessions.get(selected)?.ready&&ready()&&!sessionSubmitting);await refresh();
      const source=selected;
      assert(listing.sessions.find(s=>s.id===source).initial_prompt===first,'stored first message is not what the person typed');
      assert(listing.sessions.find(s=>s.id===source).title==='배포 준비 대화'&&$('agent-label').textContent==='배포 준비 대화','the name typed in the new conversation dialog was not used');
      await openHandoff();
      $('handoff-content').value='기존 결정과 남은 일';$('handoff-content').dispatchEvent(new Event('input'));
      await wait(()=>sessionHandoff.preview.includes('기존 결정'));
      $('handoff-reviewed').click();
      const next='인계 검토 후 전체 메시지 수정\\n이 지시만 전달하세요.\\n';
      $('work-prompt').value=next;$('work-prompt').dispatchEvent(new Event('input'));
      assert(!$('handoff-reviewed').checked&&$('start').disabled,'full edit did not reset review');
      window.confirm=()=>false;
      $('handoff-content').value='바뀐 인계';$('handoff-content').dispatchEvent(new Event('input'));
      assert($('handoff-content').value==='기존 결정과 남은 일'&&$('work-prompt').value===next,'cancelled handoff overwrite lost edit');
      window.confirm=originalConfirm;
      $('handoff-reviewed').click();$('start').click();
      await wait(()=>selected!==source&&terminalSessions.get(selected)?.ready&&ready()&&!sessionSubmitting);await refresh();
      assert($('work-guide').textContent===guide,'handoff lost the folded guide');
      assert(listing.sessions.find(s=>s.id===selected).initial_prompt===next,'stored handoff message is not what the person typed');
      assert(listing.sessions.find(s=>s.id===selected).title===null,'a conversation started with the name left empty got a name');
      assert(listing.sessions.find(s=>s.id===source).runtime==='running','source stopped');
      openNew('${other.id}');await wait(()=>!$('start').disabled);
      assert($('cwd').value===${JSON.stringify(fs.realpathSync(dir))}&&$('agent').value==='codex','a Work without conversations ignored the last used folder');
      $('new-dialog').close();
      return { source, nextId:selected, first, next, guide, agents:[source,selected].map(id=>listing.sessions.find(s=>s.id===id).agent) };
    })()`);
        const argv = fs
          .readFileSync(launches, "utf8")
          .trim()
          .split("\n")
          .map(JSON.parse);
        assert.equal(argv.length, 2);
        const sent = (text, agent) =>
          agent === "claude" ? text + "\n\n" + result.guide : text;
        assert.equal(argv[0].at(-1), sent(result.first, result.agents[0]));
        assert.equal(argv[1].at(-1), sent(result.next, result.agents[1]));
        console.log(
          "PASS: editable new/handoff first messages equal the actual CLI arguments, with the folded jipsa guide attached once for Claude (Codex gets it as instructions); Work/handoff edit and cancellation protection; source session preserved; a name typed in the dialog names the conversation and an empty one leaves the default",
        );
        clearTimeout(timer);
        if (process.argv.includes("--keep-open")) {
          await win.webContents.executeJavaScript(`openNew('${work.id}')`);
          console.log("NATIVE", dir);
          return;
        }
        await win.webContents.executeJavaScript(
          `Promise.all([rpc('stop',{session:'${result.source}'}),rpc('stop',{session:'${result.nextId}'})])`,
        );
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
