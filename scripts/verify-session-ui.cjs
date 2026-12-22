require("./hidden-windows.cjs");
const { app } = require("electron");
const {
  promptMaxLength,
  macroNameMaxLength,
  macroDescriptionMaxLength,
} = require("../dist/packages/contracts/shared");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jipsa-session-ui-"));
process.env.JIPSA_DATA_DIR = dir;
let win;
const timeout = setTimeout(
  () => finish(Error("UI verification timed out")),
  90000,
);
async function finish(error) {
  clearTimeout(timeout);
  if (error) console.error(error);
  if (!error && process.argv.includes("--keep-open")) {
    console.log("READY_FOR_NATIVE_REVIEW", dir);
    return;
  }
  try {
    await win?.webContents.executeJavaScript('rpc("stop")');
  } catch {}
  app.exit(error ? 1 : 0);
}
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence"),
    { Workspace } = require("../dist/packages/application");
  const repo = new SqliteRepository(path.join(dir, "work.db")),
    service = new Workspace(repo);
  const { work } = await service.dispatch("create_work", {
    title: "세션 연결 검증",
    brief: "대화별 재개와 숨김 확인",
    references: [],
  });
  const { session } = await service.dispatch("session", {
    agent: "claude",
    cwd: dir,
    work_id: work.id,
  });
  repo.update("sessions", { id: session.id }, { title: "원래 대화" });
  const { work: otherWork } = await service.dispatch("create_work", {
    title: "다른 업무",
    brief: "업무 경계 확인",
    references: [],
  });
  for (const workId of [otherWork.id, null]) {
    const { session: hidden } = await service.dispatch("session", {
      agent: "claude",
      cwd: dir,
      work_id: workId,
    });
    repo.update(
      "sessions",
      { id: hidden.id },
      {
        hidden: 1,
        title: workId ? "다른 업무의 숨긴 대화" : "업무 없는 숨긴 대화",
      },
    );
  }
  const { WorkDocuments } = require("../dist/packages/application");
  for (const [kind, name] of [
    ["goal", "목표.md"],
    ["plan", "기획.md"],
  ]) {
    fs.writeFileSync(path.join(dir, name), "# " + name + "\n");
    new WorkDocuments(repo).register(work.id, kind, path.join(dir, name));
  }
  repo.close();
  const fixture = path.join(dir, "fixture-cli");
  fs.writeFileSync(
    fixture,
    `#!${path.resolve("node_modules/node/bin/node")}
const {spawn}=require('node:child_process'),{randomUUID}=require('node:crypto');
const args=process.argv.slice(2),settings=JSON.parse(args[args.indexOf('--settings')+1]);
let id=args[args.indexOf('--session-id')+1]||args[args.indexOf('--resume')+1];
if(args.includes('--resume'))id=args[args.indexOf('--resume')+1];
const first=args.at(-1).startsWith('FAILED_FIRST'),failedOnce=${JSON.stringify(path.join(dir, "failed-once"))};
if(first&&!require('node:fs').existsSync(failedOnce)){require('node:fs').writeFileSync(failedOnce,'');process.exit(1)}
const hook=(event,source)=>new Promise(resolve=>{const child=spawn('/bin/sh',['-c',settings.hooks[event][0].hooks[0].command],{stdio:['pipe','ignore','ignore']});child.stdin.end(JSON.stringify({session_id:id,hook_event_name:event,source,cwd:process.cwd()}));child.on('exit',resolve)});
let line='',queue=Promise.resolve();process.stdin.setRawMode(true);process.stdin.resume();
const ready=()=>process.stdout.write('\\x1b[?2004h\\r\\n'+(first?'첫 메시지: '+args.at(-1).split('\\n')[0]+'\\r\\n':'')+'대화 ID: '+id+'\\r\\n› ');
process.stdin.on('data',data=>{for(const ch of data.toString()){if(ch==='\\r'){const command=line;require('node:fs').appendFileSync(${JSON.stringify(path.join(dir, "commands.jsonl"))},JSON.stringify({at:Date.now(),command})+'\\n');line='';queue=queue.then(async()=>{if(command==='/clear'){await hook('SessionEnd');id=randomUUID();await hook('SessionStart','clear');process.stdout.write('\\x1b[2J\\x1b[H');ready()}else if(command==='/exit'){await hook('SessionEnd');process.exit(0)}else if(command==='/cancelled'){await fetch(settings.hooks.UserPromptSubmit[0].hooks[0].url,{method:'POST',body:JSON.stringify({session_id:id,hook_event_name:'UserPromptSubmit',prompt:'잘못 보낸 말'})});process.stdout.write('\\x1b]0;◐ 대화\\x07');setTimeout(()=>process.stdout.write('\\x1b]0;✳ 대화\\x07'),1500)}else process.stdout.write('\\r\\n입력 확인: '+command+'\\r\\n› ')});}else if(ch==='\\x15')line='';else line+=ch}});
hook('SessionStart',args.includes('--resume')?'resume':'startup').then(()=>setTimeout(ready,require('node:fs').existsSync(${JSON.stringify(path.join(dir, "slow-start"))})?1500:0));
`,
  );
  fs.chmodSync(fixture, 0o700);
  require("../dist/packages/agents").executable = (agent) =>
    agent === "shell" ? "/bin/sh" : fixture;
  app.once("browser-window-created", (_, window) => {
    win = window;
    win.webContents.once("did-finish-load", async () => {
      try {
        const result = await win.webContents.executeJavaScript(`(async () => {
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async(check,label)=>{for(let i=0;i<960;i++){if(check())return;await wait(50)}throw Error(label+' '+JSON.stringify({selected, screen:screen().slice(-400), alert:$('alert').textContent}))};
          const assert=(condition,label)=>{if(!condition)throw Error(label+' '+JSON.stringify({selected, screen:screen().slice(-400), alert:$('alert').textContent}))};
          const screen=()=>{const b=terminal.buffer.active;return Array.from({length:b.length},(_,i)=>b.getLine(i)?.translateToString()).join('\\n')};
          await until(()=>build&&listing.sessions.length&&!refreshPromise,'bootstrap');
          collapsedWorks.add('${work.id}');draw();
          await selectSession('${session.id}');await launch();await until(()=>screen().includes('대화 ID:')&&terminalSessions.get(selected).ready,'fixture ready');await refresh();
          const workToggle=()=>document.querySelector('.work-row[data-work="${work.id}"] > button[aria-expanded]');
          assert(workToggle().getAttribute('aria-expanded')==='false','selecting a conversation unfolded its Work');
          document.querySelector('.work-row[data-work="${work.id}"] > .item').click();
          assert(workToggle().getAttribute('aria-expanded')==='false','clicking the Work name unfolded it');
          await openWorkBoard('${work.id}');
          assert(workToggle().getAttribute('aria-expanded')==='false','opening the Work board unfolded it');
          workToggle().click();
          assert(workToggle().getAttribute('aria-expanded')==='true','the fold button did not unfold');
          await selectSession('${session.id}');
          const dragCopies=[];navigator.clipboard.writeText=async text=>{dragCopies.push(text)};
          const drag=async()=>{const area=terminal.element.querySelector('.xterm-screen'),rect=area.getBoundingClientRect(),b=terminal.buffer.active,row=Array.from({length:terminal.rows},(_,i)=>i).find(i=>b.getLine(b.viewportY+i)?.translateToString().includes('대화 ID:')),at=x=>({bubbles:true,button:0,buttons:1,detail:1,clientX:rect.left+(x-0.5)*rect.width/terminal.cols,clientY:rect.top+(row+0.5)*rect.height/terminal.rows});area.dispatchEvent(new MouseEvent('mousedown',at(1)));document.dispatchEvent(new MouseEvent('mousemove',at(8)));document.dispatchEvent(new MouseEvent('mouseup',at(8)));await wait(50)};
          await drag();
          assert(terminal.getSelection().includes('대화')&&!dragCopies.length,'drag copied while copy on drag is off '+JSON.stringify(dragCopies));
          document.querySelector('[data-view="jipsa.view.dragCopy:on"]').click();
          assert(localStorage.getItem('jipsa.view.dragCopy')==='on','copy on drag choice not kept');
          await drag();
          assert(dragCopies.length===1&&dragCopies[0]===terminal.getSelection()&&dragCopies[0].includes('대화'),'drag did not copy with copy on drag on '+JSON.stringify(dragCopies));
          document.querySelector('[data-view="jipsa.view.dragCopy:off"]').click();terminal.clearSelection();
          const original=current.session, term=terminal, handle=terminalSessions.get(selected).runtimeId;
          const rowText=()=>document.querySelector('.session-row[data-session="'+original.id+'"]')?.textContent??'';
          sendInput(terminalSessions.get(selected),'/cancelled\\r');
          await until(()=>rowText().includes(t('생각하는 중')),'a sent message shows the conversation as thinking');
          await until(()=>rowText().includes(t('내 차례')),'a message cancelled right after sending goes back to my turn');
          sendInput(terminalSessions.get(selected),'/clear\\r');
          await until(()=>selected!==original.id&&listing.sessions.length===4,'clear creates and selects new item');
          const next=current.session;
          assert(terminal===term,'terminal recreated during clear');
          assert(terminalSessions.get(selected).runtimeId===handle,'terminal handle lost');
          assert(next.provider_session_id!==original.provider_session_id,'provider ID did not change');
          assert(listing.sessions.find(s=>s.id===original.id).runtime==='not_running','old conversation still owns process');
          sendInput(terminalSessions.get(selected),'한글 입력 MARK\\r');
          await until(()=>screen().includes('한글 입력 MARK'),'input after clear');
          await rpc('stop');await refresh();
          let row=Array.from(document.querySelectorAll('.session-row')).find(row=>row.querySelector('.selected'));
          row.querySelector('.session-more').click();
          const menu=row.querySelector('.session-menu');assert(menu.matches(':popover-open'),'menu did not open');[...menu.querySelectorAll('button')].find(b=>b.textContent===t('목록에서 숨기기')).click();
          await until(()=>listing.sessions.find(s=>s.id===next.id)?.hidden===1,'hide persisted');
          collapsedWorks.delete(${JSON.stringify(otherWork.id)});draw();
          let group=document.querySelector('.work-sessions[data-work="${work.id}"] > .hidden-sessions');
          assert(group?.querySelectorAll('.session-row').length===1,'hidden conversation lost Work context');
          assert(group.querySelector('summary').getAttribute('aria-label').includes('세션 연결 검증'),'hidden group missing accessible Work name');
          assert(document.querySelector('.work-sessions[data-work="${otherWork.id}"] > .hidden-sessions').querySelectorAll('.session-row').length===1,'other Work hidden conversations mixed');
          assert($('sessions').querySelector('.hidden-sessions').querySelectorAll('.session-row').length===1,'unlinked hidden conversations mixed');
          group.querySelector('summary').click();await wait(50);draw();
          group=document.querySelector('.work-sessions[data-work="${work.id}"] > .hidden-sessions');
          assert(group.open,'hidden group closed during refresh');
          row=group.querySelector('.session-row');row.querySelector('.session-more').click();[...row.querySelectorAll('.session-menu button')].find(b=>b.textContent===t('목록에 다시 표시')).click();
          await until(()=>listing.sessions.find(s=>s.id===next.id)?.hidden===0,'restore persisted');
          await selectSession(next.id);await launch();
          await until(()=>screen().includes(next.provider_session_id),'clear conversation resumed');
          await rpc('stop');await refresh();await selectSession(original.id);await launch();
          await until(()=>screen().includes(original.provider_session_id),'original conversation resumed');
          assert(!screen().includes(next.provider_session_id),'resumed output mixed');
          const liveTerminal=terminal, terminalHeight=$('terminal-area').getBoundingClientRect().height;
          assert(document.querySelector('.conversation-bar').getBoundingClientRect().height<50,'conversation header is too tall');
          $('conversation-more').click();await wait(150);
          assert($('resume').getBoundingClientRect().height>0&&$('location').textContent.length>0,'session controls inaccessible');
          conversationMenu.menu.hidePopover();await wait(150);
          assert(terminal===liveTerminal&&$('terminal-area').getBoundingClientRect().height===terminalHeight,'conversation menu disturbed terminal');
          const strip=$('conversation-strip'),bar=document.querySelector('.conversation-bar');
          assert(strip.hidden&&$('conversation-fold').previousElementSibling===conversationMenu.menu&&$('conversation-fold').getBoundingClientRect().width<34,'the small fold button sits after the conversation menu');
          $('conversation-fold').click();
          await until(()=>bar.hidden&&!strip.hidden&&$('terminal-area').getBoundingClientRect().height>terminalHeight,'folding hides the title and menu row and gives the room to the conversation');
          assert(Math.round(strip.getBoundingClientRect().height)===22&&$('strip-title').textContent===$('conversation-work').textContent+$('agent-label').textContent&&$('strip-activity').textContent===$('conversation-activity').textContent&&$('strip-activity').textContent.length>0,'the thin strip keeps the Work, the conversation name and the AI state: '+strip.textContent);
          assert(localStorage.getItem('jipsa.bar.folded')==='1'&&terminal===liveTerminal,'the fold is remembered and leaves the terminal alone');
          strip.click();
          await until(()=>!bar.hidden&&strip.hidden&&$('terminal-area').getBoundingClientRect().height===terminalHeight,'pressing the strip brings the row back');
          assert(localStorage.getItem('jipsa.bar.folded')==='0','unfolding is remembered');
          const usage = current.session.last_used_at;
          assert(usage>0,'launch/input usage missing');
          {const shown=()=>Number($('recent-sessions-count').textContent),clock=Date.now;await refresh();const now=shown();
          Date.now=()=>clock()+2*3600e3;try{await refresh();assert(now>0&&shown()===0,'a conversation leaves the recent list once its hour passes: '+[now,shown()]);}finally{Date.now=clock;await refresh();}}
          const sessionOrder=()=>[...document.querySelectorAll('.work-sessions[data-work="${work.id}"] > .session-row')].map(row=>row.dataset.session).join();
          const order=sessionOrder();
          let activeRow=document.querySelector('.session-row[data-session="'+selected+'"]');
          const menuItem=(label)=>[...document.querySelector('.session-row[data-session="'+selected+'"]').querySelectorAll('.session-menu button')].find(b=>b.textContent===t(label));
          assert(!menuItem('대화 종료').disabled&&menuItem('대화 지우기…').disabled&&menuItem('업무에서 빼기').nextElementSibling===menuItem('대화 종료')&&!menuItem('대화 ID 복사').hidden,'a running conversation offers ending under leaving the Work, and cannot be deleted');
          activeRow.querySelector('.session-more').click();menuItem('대화 종료').click();
          await until(()=>$('notice-dialog').open&&$('notice-text').textContent.includes('/exit')&&!$('confirm-notice').hidden,'ending from the list asks the same question as the stop button');
          $('close-notice').click();
          await until(()=>!$('notice-dialog').open,'closing the question');
          assert(listing.sessions.find(s=>s.id===selected).runtime==='running','closing the question ends nothing');
          activeRow=document.querySelector('.session-row[data-session="'+selected+'"]');
          activeRow.querySelector('.session-more').click();activeRow.querySelector('[data-mark="reference"]').click();
          await until(()=>listing.sessions.find(s=>s.id===selected)?.mark==='reference','reference marker missing');
          assert(listing.sessions.find(s=>s.id===selected).last_used_at===usage,'mark changed last use');
          activeRow=document.querySelector('.session-row[data-session="'+selected+'"]');
          assert(activeRow.querySelector('.session-badge.reference'),'reference badge missing');
          activeRow.querySelector('.session-more').click();activeRow.querySelector('[data-mark="unneeded"]').click();
          await until(()=>listing.sessions.find(s=>s.id===selected)?.mark==='unneeded','unneeded marker missing');
          assert(sessionOrder()===order,'marks moved the session');
          assert(terminal===liveTerminal,'marking recreated terminal');
          await rpc('mark_session',{mark:'reference'});await refresh();
          const older=document.querySelector('.work-sessions[data-work="${otherWork.id}"] .session-row > .item');
          assert(older&&older.title.includes('No last-use record'),'old session falsely claims last use');
          const olderSession=listing.sessions.find(s=>s.id===older.parentElement.dataset.session);
          assert(older.querySelector('small').textContent.startsWith(shortTime(olderSession.last_used_at||olderSession.launched_at||olderSession.created)),'a stopped conversation row does not show when it was last used');
          const workUsed=Math.max(...listing.sessions.filter(x=>x.work_id===${JSON.stringify(work.id)}&&!x.hidden&&x.agent!=='shell').map(x=>x.last_used_at||x.launched_at||x.created)),workRecent=document.querySelector('.work-row[data-work="${work.id}"] .work-recent');
          assert(workRecent&&workRecent.textContent==='· '+ago(workUsed)&&workRecent.title.includes(String(new Date(workUsed*1000).getFullYear())),'the Work line does not say how long ago its conversations were last used');
          assert(ago(Date.now()/1000-20)===(uiLanguage==='en'?'just now':'방금')&&ago(Date.now()/1000-3*3600)===(uiLanguage==='en'?'3 h ago':'3시간 전')&&ago(Date.now()/1000-2*86400)===(uiLanguage==='en'?'2 d ago':'2일 전')&&/^\\d{4}\\.\\d{2}\\.\\d{2}$/.test(ago(Date.now()/1000-40*86400)),'relative times read just now, hours and days ago, then the date');
          await openMacros();
          assert($('macros-dialog').open,'macro dialog not visible');
          const optionSizes=[...document.querySelectorAll('#macros-dialog .macro-options > button')].filter(b=>!b.hidden).map(b=>{const s=getComputedStyle(b);return [b.offsetHeight,s.fontSize,s.padding,s.borderRadius].join(' ')});
          assert(optionSizes.length===3&&new Set(optionSizes).size===1,'macro option buttons share one size, padding, font size and radius: '+JSON.stringify(optionSizes));
          assert(document.querySelectorAll('[data-macro]').length===(await rpc('macro_list',{language:document.documentElement.lang})).macros.filter(m=>!m.hidden).length,'macro catalog incomplete');
          $('macro-favorite').click();
          assert(document.querySelector('[data-macro-key="plan"]'),'favorite shortcut missing');
          $('macro-alias').value='기획';$('macro-alias').dispatchEvent(new Event('input'));
          $('macro-description').value='목표와 흐름 정리';$('macro-description').dispatchEvent(new Event('input'));
          assert(document.querySelector('[data-macro-key="plan"]').textContent.includes('기획'),'alias not applied');
          const favoriteKey=document.querySelector('[data-macro-key="plan"]');favoriteKey.dispatchEvent(new PointerEvent('pointerenter'));
          assert($('macro-tooltip').matches(':popover-open')&&$('macro-tooltip').textContent.includes('목표와 흐름 정리'),'hover description missing');
          await refresh();assert(document.querySelector('[data-macro-key="plan"]')===favoriteKey,'refresh replaced hovered button');$('terminal-area').dispatchEvent(new Event('scroll'));await wait(2700);assert($('macro-tooltip').matches(':popover-open'),'unrelated terminal scroll or periodic refresh hid description');
          favoriteKey.dispatchEvent(new PointerEvent('pointerleave'));
          const pref=JSON.parse(localStorage.getItem('jipsa.macros'));
          assert(pref.plan.favorite&&pref.plan.alias==='기획','preferences not persisted');
          $('macros-dialog').close();
          $('macro-pad-toggle').click();
          assert(document.querySelectorAll('[data-macro-key]').length===(await rpc('macro_list',{language:document.documentElement.lang})).macros.filter(m=>!m.hidden).length,'expanded keyboard incomplete');
          const manage=$('macro-manage'),keysBox=document.querySelector('#macro-keyboard .macro-keys').getBoundingClientRect(),manageBox=manage.getBoundingClientRect();
          assert(manageBox.left>=keysBox.right&&manageBox.right<=$('macro-keyboard').getBoundingClientRect().right,'the macro row has no manage button at its right end');
          manage.click();await wait(300);assert($('macros-dialog').open,'manage on the macro row did not open the macro window');$('macros-dialog').close();
          const keyOrder=()=>[...document.querySelectorAll('[data-macro-key]')].map(k=>k.dataset.macroKey);
          const shown=keyOrder(),moving=shown[2],source=document.querySelector('[data-macro-key="'+moving+'"]'),from=source.getBoundingClientRect(),onto=document.querySelector('[data-macro-key="'+shown[0]+'"]').getBoundingClientRect();
          source.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,clientX:from.x+5,clientY:from.y+5}));
          document.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:onto.x+3,clientY:onto.y+onto.height/2}));
          assert(document.querySelector('[data-macro-key="'+shown[0]+'"]').dataset.drop==='before'&&source.dataset.dragging,'macro drag marker missing');
          document.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:onto.x+3,clientY:onto.y+onto.height/2}));
          source.click();assert(!macroShortcutPending&&!source.dataset.dragged,'dragging a macro inserted it');
          assert(keyOrder().join()===[moving,...shown.filter(id=>id!==moving)].join()&&JSON.parse(localStorage.getItem('jipsa.macros.order'))[0]===moving,'macro drag did not reorder');
          assert($('terminal-area').clientHeight>200&&terminal===liveTerminal,'keyboard broke terminal');
          await openMacros();$('macro-add-command').click();await until(()=>$('macro-editor-dialog').open,'command editor');
          assert($('macro-editor-instruction').tagName==='INPUT'&&!$('macro-editor-context'),'the command editor is not one line without the Work option');
          $('macro-editor-name').value='상태';$('macro-editor-instruction').value='!git status';$('macro-editor-save').click();
          await until(()=>!$('macro-editor-dialog').open&&document.querySelector('.macro-command-choice'),'command saved and listed');
          const commandId=(await rpc('macro_list',{language:document.documentElement.lang})).macros.find(m=>m.command&&m.title==='상태')?.id;
          assert(commandId&&(await rpc('macro_prepare',{work_id:activeDocumentWork(),macro_id:commandId})).prompt==='!git status','the command does not insert its ! line, or a typed ! was doubled');
          const lined=(await rpc('macro_save',{title:'여러 줄',description:'',instruction:'!중요:\\n보드를 읽기',include_context:false})).macro?.id;
          assert(lined&&!(await rpc('macro_list',{language:document.documentElement.lang})).macros.find(m=>m.id===lined).command,'an AI macro of several lines that starts with ! is taken for a one-line command');
          await rpc('macro_delete',{id:lined});
          const groups=[...document.querySelectorAll('#macros-dialog .macro-choice-group, #macros-dialog [data-macro]')].map(e=>e.dataset.macro||'#');
          assert(groups.indexOf(commandId)>groups.lastIndexOf('#')&&groups.filter(x=>x==='#').length===2,'the command is not under its own group');
          $('macros-dialog').close();
          const commandKey=()=>document.querySelector('[data-macro-key="'+commandId+'"]');
          const commandRow=()=>[...document.querySelectorAll('#macro-keyboard .macro-keys > *')];
          assert(commandKey()?.classList.contains('macro-command')&&getComputedStyle(commandKey()).backgroundColor!==getComputedStyle(commandRow()[0]).backgroundColor,'the command key does not look different');
          const gap=commandRow().findIndex(e=>e.classList.contains('macro-key-gap'));assert(gap>=0&&commandRow().filter(e=>e.classList.contains('macro-key-gap')).length===1&&commandRow().slice(gap+1).includes(commandKey())&&commandRow().slice(gap+1).every(e=>e.classList.contains('macro-command')),'command keys are not after one divider');
          $('macro-pad-toggle').click();assert(commandKey(),'a new command is not a favorite');
          saveMacroPreference(commandId,{favorite:false});drawMacroKeyboard();assert(!commandKey()&&!document.querySelector('.macro-key-gap'),'an unstarred command stays in the favorites row');
          $('macro-pad-toggle').click();assert(commandKey(),'the full row lost the command');
          await openMacros();document.querySelector('#macros-dialog [data-macro]:not([data-macro="'+commandId+'"])').click();await wait(200);
          $('macro-references').value='https://example.com/ref';
          document.querySelector('[data-macro="'+commandId+'"]').click();await until(()=>$('macro-prompt').value==='!git status'&&!$('macro-insert').disabled,'command chosen after an AI macro with a reference');
          const realRpc=window.rpc,commandComposed=[];window.rpc=(action,data)=>{if(action!=='macro_compose')return realRpc(action,data);commandComposed.push(data);return Promise.reject(Error('held for the check'))};
          $('macro-insert').click();await until(()=>commandComposed.length,'command composed');await wait(100);window.rpc=realRpc;
          assert(commandComposed[0].references.length===0,'a command line carries the hidden references of the AI macro chosen before it');
          for(const open of document.querySelectorAll('dialog'))if(open.open)open.close();
          await openMacros();document.querySelector('[data-macro="'+commandId+'"]').click();await wait(100);const keepConfirm=window.confirm;window.confirm=()=>true;$('macro-delete').click();window.confirm=keepConfirm;await until(()=>!commandKey(),'the deleted command leaves the row');$('macros-dialog').close();
          const quickPrompt=(await rpc('macro_prepare',{work_id:activeDocumentWork(),macro_id:'plan',language:uiLanguage})).prompt;
          documentView('document');chooseWork('${work.id}');collapsedWorks.delete('${work.id}');draw();
          assert($('terminal-area').dataset.work==='${work.id}','board not shown before the shortcut');
                    document.querySelector('[data-macro-key="plan"]').click();
          await until(()=>!macroShortcutPending,'shortcut insertion');
          assert(!$('macros-dialog').open,'shortcut reopened macro dialog');
          assert($('document-split').dataset.view==='both'&&!$('terminal-area').dataset.work&&$('attachment-status').textContent.includes('Enter'),'shortcut left the conversation hidden');
          await wait(700);
          const rowsWithHint=terminal.rows;
          assert(Math.abs($('attachment-status').getBoundingClientRect().top-$('terminal-status').getBoundingClientRect().top)<2,'the insert hint sits on the status line');
          const quickEnterAt=Date.now();terminal.input('\\r');await wait(150);
          assert(!$('attachment-status').textContent,'Enter kept the insert hint');
          await wait(700);
          assert(terminal.rows===rowsWithHint,'the terminal kept its rows when the insert hint went away: '+[rowsWithHint,terminal.rows]);
          const originalWork=selectedWork, changed=insertMacroShortcut('plan');chooseWork('${otherWork.id}');
          let rejected=false;try{await changed}catch{rejected=true}finally{chooseWork(originalWork)}
          assert(rejected,'quick macro ignored a changed destination');
          $('macro-pad-toggle').click();
          assert(document.querySelectorAll('[data-macro-key]').length===1,'collapsed keyboard lost favorites');
          await openMacros();
          for(const item of document.querySelectorAll('[data-macro]:not(.macro-command-choice)')) {
            item.click();await until(()=>$('macro-prompt').value&&!$('macro-prompt').disabled,'macro preview');
            assert($('macro-prompt').value.includes('세션 연결 검증'),'wrong Work in prompt');
            assert($('macro-prompt').value.length<1600,'macro too long');
          }
          const lastMacro=[...document.querySelectorAll('[data-macro]:not(.macro-command-choice)')].at(-1).dataset.macro;
          const edited='MACRO_FIRST 한글\\nMACRO_SECOND edited';
          $('macro-prompt').value=edited;$('macro-prompt').dispatchEvent(new Event('input'));
          document.querySelector('[data-macro="plan"]').click();await until(()=>$('macro-prompt').value&&!$('macro-prompt').disabled,'switch macro');
          document.querySelector('[data-macro="'+lastMacro+'"]').click();await until(()=>$('macro-prompt').value===edited,'edited draft preserved');
          $('macro-insert').click();await until(()=>!$('macros-dialog').open,'macro inserted');await wait(150);
          const macroEnterAt=Date.now();
          sendInput(terminalSessions.get(selected),'\\r');
          await until(()=>screen().includes('MACRO_SECOND edited'),'manual Enter did not submit edited text');
          await openMacros();
          const oldId=selected;
          sendInput(terminalSessions.get(selected),'/clear\\r');await until(()=>selected!==oldId,'stale target setup');
          $('macro-insert').click();await until(()=>!!$('macros-dialog').querySelector('.dialog-error'),'stale macro target not blocked');
          assert($('macros-dialog').open,'stale macro closed as if sent');
          $('macros-dialog').close();
          await rpc('stop');await refresh();
          openSettings();
          await openMacros();
          document.querySelector('[data-macro="plan"]').click();await until(()=>$('macro-prompt').value&&!$('macro-prompt').disabled,'macro for a stopped conversation');
          assert($('macro-target').selectedOptions[0].textContent.endsWith(languageText('· 종료됨','· stopped'))&&$('macro-insert').textContent===languageText('대화 열고 넣기','Open conversation and insert'),'stopped conversation not offered for opening');
          $('macro-prompt').value='OPENED_INSERT';$('macro-prompt').dispatchEvent(new Event('input'));
          $('macro-insert').click();await until(()=>!$('macros-dialog').open,'open and insert');
          assert(!$('settings-dialog').open&&terminal.element.contains(document.activeElement),'a macro inserted from the settings screen leaves the settings over the conversation');
          assert(current.session.runtime==='running','conversation not opened');
          terminal.input('\\r');
          await until(()=>screen().includes('OPENED_INSERT'),'text inserted after opening');
          chooseWork('${otherWork.id}');collapsedWorks.delete('${otherWork.id}');draw();
          await openMacros();
          document.querySelector('[data-macro="plan"]').click();await until(()=>$('macro-prompt').value&&!$('macro-prompt').disabled,'macro without a conversation');
          assert(!$('macro-target').value&&$('macro-insert').textContent===languageText('복사','Copy'),'copy not offered without a conversation');
          const expected=$('macro-prompt').value,copied=[];navigator.clipboard.writeText=async text=>{copied.push(text)};
          $('macro-insert').click();await until(()=>!$('macros-dialog').open,'macro copied');
          assert(copied[0]===expected&&!$('alert').hidden,'macro text not copied');
          $('alert').click();
          const otherRow=()=>document.querySelector('.work-row[data-work="${otherWork.id}"]');
          otherRow().querySelector('.navigation-more').click();
          [...otherRow().querySelectorAll('[role=menuitem]')].find(b=>b.textContent===t('업무 이름 바꾸기')).click();
          assert($('work-rename-dialog').open&&$('work-rename-name').value==='다른 업무','rename did not start from the Work name');
          $('work-rename-name').value='이름 바꾼 업무';$('work-rename-form').requestSubmit();
          await until(()=>!$('work-rename-dialog').open&&otherRow().querySelector('.item').textContent==='이름 바꾼 업무'&&$('task-board-title').textContent==='이름 바꾼 업무','renamed Work not shown in the list and the board header');
          const before=selected;
          await selectSession('${session.id}');
          $('rename-session').click();
          assert($('rename-dialog').open&&$('session-title').value==='원래 대화','conversation rename did not start from its name');
          $('session-title').value='이름 바꾼 대화';$('rename-form').requestSubmit();
          await until(()=>!$('rename-dialog').open&&$('agent-label').textContent==='이름 바꾼 대화','renamed conversation not shown in the header');
          assert(terminal.element.contains(document.activeElement),'focus stayed on the pencil button after renaming');
          $('rename-session').click();
          $('session-title').value='사람이 친 이름';
          await rpc('rename_session',{session:'${session.id}',session_version:listing.sessions.find(s=>s.id==='${session.id}').version,title:'AI가 바꾼 대화'});
          $('rename-form').requestSubmit();
          await until(()=>$('rename-dialog').open&&$('session-title').value==='AI가 바꾼 대화 사람이 친 이름'&&/^(그 사이 대화 이름이 바뀌어|The conversation name changed meanwhile)/.test($('rename-dialog').querySelector('.dialog-error')?.textContent),'a rename refused because the AI renamed the conversation shows the new name with the typed name: '+$('session-title').value);
          $('session-title').value='이름 바꾼 대화';$('rename-form').requestSubmit();
          await until(()=>!$('rename-dialog').open&&$('agent-label').textContent==='이름 바꾼 대화','the next save after one refusal goes through');
          await rpc('rename_session',{session_version:listing.sessions.find(s=>s.id==='${session.id}').version,title:'원래 대화'});await refresh();
          if(before)await selectSession(before);
          chooseWork(null);
          return {conversation_rename:true,work_rename:true,copy_on_drag:true,clear_follows_same_terminal:true,ordered_input:true,hide_restore:true,work_scoped_hidden:true,compact_header:true,macro_preview_edit:true,macroEnterAt,quickEnterAt,quickPrompt,macro_manual_enter:true,macro_stale_target:true,open_and_insert:true,copy_without_conversation:true,exact_resume:true};
        })()`);
        const submitted = fs
          .readFileSync(path.join(dir, "commands.jsonl"), "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line))
          .filter((item) => item.command.includes("MACRO_FIRST"));
        if (
          submitted.length !== 1 ||
          submitted[0].at < result.macroEnterAt ||
          submitted[0].command !==
            "\x1b[200~MACRO_FIRST 한글\nMACRO_SECOND edited\x1b[201~"
        )
          throw Error("macro bytes changed or submitted before manual Enter");
        const quick = fs
          .readFileSync(path.join(dir, "commands.jsonl"), "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line))
          .filter((item) => item.command.includes(result.quickPrompt));
        if (
          quick.length !== 1 ||
          quick[0].at < result.quickEnterAt ||
          quick[0].command !== "\x1b[200~" + result.quickPrompt + "\x1b[201~"
        )
          throw Error("shortcut changed bytes or sent Enter automatically");
        delete result.quickPrompt;
        delete result.quickEnterAt;
        result.macro_direct_input = true;
        delete result.macroEnterAt;
        const codexHome = process.env.CODEX_HOME;
        process.env.CODEX_HOME = path.join(dir, "codex-models");
        fs.mkdirSync(process.env.CODEX_HOME);
        await win.webContents.executeJavaScript(`(async()=>{
          openNew();$('agent').value='codex';$('agent').dispatchEvent(new Event('change'));
          await new Promise(r=>setTimeout(r,500));
          if($('model').options.length!==1)throw Error('models are listed without a Codex model cache');
          $('new-dialog').close();
        })()`);
        fs.writeFileSync(
          path.join(process.env.CODEX_HOME, "models_cache.json"),
          JSON.stringify({
            models: [
              {
                slug: "model-a",
                display_name: "Model A",
                visibility: "list",
                supported_reasoning_levels: [{ effort: "high" }],
              },
            ],
          }),
        );
        await win.webContents.executeJavaScript(`(async()=>{
          openNew();$('agent').value='codex';$('agent').dispatchEvent(new Event('change'));
          for(let i=0;i<200&&$('model').options.length<2;i++)await new Promise(r=>setTimeout(r,50));
          const offered=[...$('model').options].map(o=>o.textContent).join();
          if(offered!==t('CLI 설정 따름')+',Model A')throw Error('a model cache that appeared after the app started is not offered in the new conversation dialog: '+offered);
          $('new-dialog').close();
        })()`);
        if (codexHome === undefined) delete process.env.CODEX_HOME;
        else process.env.CODEX_HOME = codexHome;
        const custom = await win.webContents.executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async(check,label)=>{for(let i=0;i<960;i++){if(check())return;await wait(50)}throw Error(label)};
          const assert=(ok,label)=>{if(!ok)throw Error(label)};
          const raw='CUSTOM_MACRO 원문\\n  두 번째 줄  ';
          await openMacros('spec');
          assert(!$('macro-edit-original').hidden,'builtin original editor missing');
          saveMacroPreference('spec',{favorite:true,alias:'Spec별칭',description:'별도 설명'});
          $('macro-edit-original').click();await until(()=>$('macro-editor-dialog').open,'builtin editor');
          assert($('macro-editor-name').value==='Spec별칭'&&$('macro-editor-description').value==='별도 설명','existing button settings missing from editor');
          assert($('macro-editor-instruction').value.includes('Read the plan and actual code')&&!$('macro-editor-instruction').value.includes('Work CLI'),'builtin definition must be localized raw instructions');
          $('macro-editor-name').value='내 개발 기준';$('macro-editor-description').value='원본 설명';
          $('macro-editor-instruction').value='BUILTIN_CHANGED 먼저 구현 확인';$('macro-editor-save').click();
          await until(()=>!$('macro-editor-dialog').open&&$('macro-prompt').value.includes('BUILTIN_CHANGED'),'builtin saved');
          assert(macroItems.length===(await rpc('macro_list',{language:document.documentElement.lang})).macros.length&&macroItems.filter(m=>m.id==='spec').length===1,'builtin edit duplicated macro');
          assert(!macroPreference('spec').alias&&!macroPreference('spec').description&&macroPreference('spec').favorite,'old alias hides edited name or favorite lost');
          assert(document.querySelector('[data-macro-key="spec"]').textContent.includes('내 개발 기준'),'saved title missing from shortcut');
          $('macros-dialog').close();await openMacros('spec');
          assert($('macro-prompt').value.includes('BUILTIN_CHANGED')&&$('macro-prompt').value.includes('세션 연결 검증')&&!$('macro-prompt').value.includes('save spec'),'an edited example keeps only its own text with the Work context');
          const resetConfirm=window.confirm;
          try {
            window.confirm=()=>false;$('macro-delete').click();await wait(50);assert(macroItems.some(m=>m.id==='spec'),'cancelled delete removed the example');
            window.confirm=()=>true;$('macro-delete').click();
            await until(()=>!macroItems.some(m=>m.id==='spec')&&!document.querySelector('[data-macro-key="spec"]'),'an example macro is deleted like any other');
          } finally {window.confirm=resetConfirm;}
          assert(!(await rpc('macro_list',{language:document.documentElement.lang})).macros.some(m=>m.id==='spec'),'a deleted example came back');
          $('macros-dialog').close();
          await openMacros();$('macro-add').click();
          await until(()=>$('macro-editor-dialog').open,'editor open');
          $('macro-editor-name').value='직접 추가';$('macro-editor-description').value='내 지시문';
          const instruction=$('macro-editor-instruction');
          assert(instruction.maxLength===${promptMaxLength}&&$('macro-editor-name').maxLength===${macroNameMaxLength}&&$('macro-editor-description').maxLength===${macroDescriptionMaxLength},'the editor uses the stored macro limits');
          instruction.value=raw;
          instruction.dispatchEvent(new Event('input'));
          assert($('macro-editor-dialog').textContent.includes(raw.length+' / '+instruction.maxLength),'the counter shows the same limit the editor enforces');
          $('macro-editor-save').click();$('macro-editor-save').click();
          await until(()=>!$('macro-editor-dialog').open&&macroItems.some(m=>m.title==='직접 추가'),'save custom');
          const mine=macroItems.find(m=>m.title==='직접 추가');
          assert(macroItems.filter(m=>m.title==='직접 추가').length===1,'duplicate save');
          assert(document.querySelector('[data-macro-key="'+mine.id+'"]'),'new macro not favorite');
          await until(()=>$('macro-prompt').value===raw,'custom preview exact');
          $('macros-dialog').close();
          const prefs=JSON.parse(JSON.stringify(macroPreferences));
          for(const macro of macroItems) saveMacroPreference(macro.id,{favorite:true});
          assert($('macro-pad-toggle').hidden,'identical lists still have toggle');
          for(const macro of macroItems) saveMacroPreference(macro.id,{favorite:false});
          assert($('macro-keyboard').hidden&&document.querySelectorAll('[data-macro-key]').length===0,'empty favorites still show the macro row');
          assert($('macro-pad-toggle').textContent==='Macros · Favorites','collapsed toggle label wrong');
          $('macro-pad-toggle').click();assert($('macro-pad-toggle').textContent==='Macros · All','expanded label wrong');
          $('macro-fold').click();assert($('macro-keyboard').hidden&&localStorage.getItem('jipsa.macros.folded')==='1','macro row did not fold');
          $('macro-fold').click();assert(!$('macro-keyboard').hidden&&localStorage.getItem('jipsa.macros.folded')==='0','macro row did not unfold');
          assert(document.querySelectorAll('[data-macro-key]').length===macroItems.filter(m=>!m.hidden).length&&document.querySelector('[data-macro-key="'+mine.id+'"]'),'custom missing from expanded keyboard');
          $('macro-pad-toggle').click();localStorage.setItem('jipsa.macros',JSON.stringify(prefs));readMacroPreferences();drawMacroKeyboard();
          document.querySelector('[data-macro-key="'+mine.id+'"]').click();
          await until(()=>!macroShortcutPending,'custom quick insert');assert(!$('macros-dialog').open,'custom quick opens preview');
          const enterAt=Date.now();sendInput(terminalSessions.get(selected),'\\r');await wait(150);
          await openMacros(mine.id);$('macro-edit-original').click();await until(()=>$('macro-editor-dialog').open,'edit original');
          $('macro-editor-name').value='수정된 이름';$('macro-editor-instruction').value='CUSTOM_CHANGED 변경 원문';
          $('macro-editor-context').checked=true;$('macro-editor-save').click();await until(()=>!$('macro-editor-dialog').open,'save original');
          await until(()=>$('macro-prompt').value.includes('CUSTOM_CHANGED'),'updated preview');
          assert($('macro-prompt').value.includes('세션 연결 검증'),'current Work context missing');
          $('macro-prompt').value='TEMPORARY_ONLY';$('macro-prompt').dispatchEvent(new Event('input'));
          $('macros-dialog').close();await openMacros(mine.id);
          assert(!$('macro-prompt').value.includes('TEMPORARY_ONLY'),'temporary edit persisted');
          const confirmSaved=window.confirm;
          try {
            window.confirm=()=>false;$('macro-delete').click();await wait(50);assert(macroItems.some(m=>m.id===mine.id),'cancelled delete removed macro');
            $('macro-edit-original').click();await until(()=>$('macro-editor-dialog').open,'editor cancel');$('macro-editor-name').value='미저장';
            $('macro-editor-dialog').dispatchEvent(new Event('cancel',{cancelable:true}));assert($('macro-editor-dialog').open,'discard cancel lost edit');
            window.confirm=()=>true;$('macro-editor-dialog').dispatchEvent(new Event('cancel',{cancelable:true}));assert(!$('macro-editor-dialog').open,'discard confirm did not close');
            $('macro-delete').click();await until(()=>!macroItems.some(m=>m.id===mine.id),'delete macro');
          } finally {window.confirm=confirmSaved;}
          assert(!document.querySelector('[data-macro-key="'+mine.id+'"]'),'deleted macro shortcut remains');
          document.querySelector('[data-macro="slice"]').click();await until(()=>$('macro-prompt').value&&!$('macro-prompt').disabled,'slice preview');
          $('macro-prompt').value='REFERENCE_MACRO 기존 Spec을 정리하세요';$('macro-prompt').dispatchEvent(new Event('input'));
          const refs=['https://example.atlassian.net/browse/DEV-1','https://example.slack.com/archives/C1/p123','https://github.com/example/repo','/tmp/기존 Spec.md'];
          $('macro-references').value=refs.join('\\n');
          const composed=(await rpc('macro_compose',{text:$('macro-prompt').value,references:refs.map(value=>({kind:value.startsWith('http')?'link':'file',value})),language:uiLanguage})).prompt;
          $('macro-insert').click();await until(()=>!$('macros-dialog').open,'reference insertion');
          const referenceEnterAt=Date.now();sendInput(terminalSessions.get(selected),'\\r');await wait(150);
          await openMacros('plan');assert($('macro-prompt').value.includes('save plan'),'plan macro wrong document type');
          $('macro-add').click();await until(()=>$('macro-editor-dialog').open,'final custom open');
          $('macro-editor-name').value='짧게 설명';$('macro-editor-description').value='핵심과 확인 근거만 정리';$('macro-editor-instruction').value='결론과 이유를 짧게 설명하세요.\\n미확인 사항은 구분하세요.';$('macro-editor-save').click();
          await until(()=>!$('macro-editor-dialog').open,'final custom save');await until(()=>macroItems.some(m=>m.title==='짧게 설명'),'final custom load');
          const persistent=macroItems.find(m=>m.title==='짧게 설명');$('macros-dialog').close();
          return {id:mine.id,raw,enterAt,composed,referenceEnterAt,persistent:persistent.id};
        })()`);
        const commands = fs
          .readFileSync(path.join(dir, "commands.jsonl"), "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        for (const [prompt, at] of [
          [custom.raw, custom.enterAt],
          [custom.composed, custom.referenceEnterAt],
        ]) {
          const sent = commands.filter((row) => row.command.includes(prompt));
          if (
            sent.length !== 1 ||
            sent[0].at < at ||
            sent[0].command !== "\x1b[200~" + prompt + "\x1b[201~"
          )
            throw Error("custom/reference bytes changed or auto-submitted");
        }
        result.personal_macros = true;
        result.reference_input = true;
        result.toggle_labels_and_identical_lists = true;

        const topRowIcons = () =>
          win.webContents.executeJavaScript(`(()=>{
            const icon=e=>getComputedStyle(e).getPropertyValue('--icon');
            const sample=name=>{const e=document.body.appendChild(Object.assign(document.createElement('i'),{className:'icon-'+name})),image=icon(e);e.remove();return image};
            return {labels:getComputedStyle($('conversation-new')).fontSize!=='0px',buttons:['memo','terminal','new'].map(id=>icon($('conversation-'+id))),note:sample('note'),terminal:sample('terminal'),plus:sample('plus')};
          })()`);
        const foldList = () =>
          win.webContents.executeJavaScript(
            `$('toggle-nav').click();new Promise(r=>setTimeout(r,150))`,
          );
        const smallScreen = !(await topRowIcons()).labels;
        if (smallScreen) await foldList();
        const wideIcons = await topRowIcons();
        if (smallScreen) await foldList();
        if (
          !wideIcons.labels ||
          wideIcons.buttons.join() !==
            [wideIcons.note, wideIcons.terminal, wideIcons.plus].join()
        )
          throw Error(
            "the labelled buttons should use the same distinct icons as the compact toolbar",
          );
        win.setSize(900, 600);
        await new Promise((resolve) => setTimeout(resolve, 150));
        const narrowIcons = await topRowIcons();
        if (
          narrowIcons.labels ||
          new Set(narrowIcons.buttons).size !== 3 ||
          narrowIcons.buttons.join() !==
            [narrowIcons.note, narrowIcons.terminal, narrowIcons.plus].join()
        )
          throw Error(
            "without labels, the memo, new terminal and new conversation buttons do not show the note, terminal and plus icons",
          );
        await win.webContents.executeJavaScript(`(async()=>{
          window.topRowBefore=selected;
          await selectSession('${session.id}');
          window.topRowName=async title=>{await rpc('rename_session',{session_version:listing.sessions.find(s=>s.id==='${session.id}').version,title});await refresh()};
          window.topRowSeen=()=>{
            const row=document.querySelector('.conversation-title').getBoundingClientRect(),actions=document.querySelector('.conversation-actions').getBoundingClientRect();
            const end=(actions.top>=row.bottom?row.right:Math.min(row.right,actions.left))+1;
            const seen=id=>{const r=$(id).getBoundingClientRect();return r.width>0&&r.left>=row.left-1&&r.right<=end};
            return {pencil:seen('rename-session'),state:seen('conversation-activity')&&$('conversation-activity').textContent.length>0,shortened:seen('agent-label')&&$('agent-label').scrollWidth>$('agent-label').clientWidth,actions:actions.right<=innerWidth};
          };
          await topRowName('가'.repeat(120));
        })()`);
        for (const [width, height] of [
          [1440, 900],
          [1176, 885],
          [610, 600],
          [900, 600],
        ]) {
          win.setSize(width, height);
          await new Promise((resolve) => setTimeout(resolve, 150));
          await win.webContents.executeJavaScript(
            `(async()=>{const seen=topRowSeen();if(!seen.pencil||!seen.state||!seen.shortened||!seen.actions)throw Error('with a 120-character conversation name in a ${width} px window the top row does not keep the rename pencil and the AI state in view with only the name shortened: '+JSON.stringify(seen))})()`,
          );
        }
        await win.webContents.executeJavaScript(`(async()=>{
          await topRowName('원래 대화');
          const seen=topRowSeen();
          if(!seen.pencil||!seen.state)throw Error('in a 900 px window the top row cuts the rename pencil or the AI state even with a short conversation name: '+JSON.stringify(seen));
          if(topRowBefore)await selectSession(topRowBefore);
        })()`);
        await win.webContents.executeJavaScript(`(async()=>{
          const split=$('document-split'),view=split.dataset.view,pane=split.dataset.pane;
          document.querySelector('.side-switch [data-side="documents"]').click();
          for(let i=0;i<100&&!(split.dataset.view==='both'&&split.dataset.pane==='documents');i++)await new Promise(r=>setTimeout(r,50));
          const fold=$('conversation-fold').getBoundingClientRect(),strip=document.querySelector('#documents-pane .side-switch');
          if(!fold.width||fold.right>innerWidth)throw Error('in a 900 px window the conversation top row ends outside the window: '+fold.right+' > '+innerWidth);
          if(strip.scrollWidth<=strip.clientWidth||strip.offsetHeight===strip.clientHeight)throw Error('in a 900 px window the side panel hides tabs with no scrollbar to reach them: '+strip.scrollWidth+' in '+strip.clientWidth);
          document.querySelector('#documents-pane .side-switch [data-side="daily"]').click();
          for(let i=0;i<100&&split.dataset.pane!=='daily';i++)await new Promise(r=>setTimeout(r,50));
          const shown=document.querySelector('#daily-pane .side-switch').getBoundingClientRect(),pressed=document.querySelector('#daily-pane .side-switch [aria-pressed="true"]').getBoundingClientRect();
          if(!pressed.width||pressed.left<shown.left||pressed.right>shown.right)throw Error('in a 900 px window a side pane opens with its own tab scrolled out of view: '+pressed.left+'–'+pressed.right+' in '+shown.left+'–'+shown.right);
          if(view==='conversation')$('conversation-dock').click();
          if(pane)split.dataset.pane=pane;
        })()`);
        for (const width of [1200, 700]) {
          win.setSize(width, 850);
          await new Promise((resolve) => setTimeout(resolve, 150));
          await win.webContents.executeJavaScript(`(async()=>{
            await openMacros();
            document.querySelector('.macro-customization').open=true;
            const dialog=$('macros-dialog'), input=$('macro-prompt');
            if(dialog.scrollWidth>dialog.clientWidth+1 || input.getBoundingClientRect().width<200) throw Error('macro preview overflow');
            $('macro-insert').scrollIntoView({block:'nearest'});
            const button=$('macro-insert').getBoundingClientRect();
            if(button.bottom>innerHeight || button.top<0 || button.right>innerWidth) throw Error('macro action inaccessible');
            dialog.close();
            await openMacros();$('macro-add').click();
            const editor=$('macro-editor-dialog');if(editor.scrollWidth>editor.clientWidth+1)throw Error('macro editor overflow');
            $('macro-editor-save').scrollIntoView({block:'nearest'});const save=$('macro-editor-save').getBoundingClientRect();if(save.bottom>innerHeight||save.top<0)throw Error('editor save inaccessible');
            editor.close();$('macros-dialog').close();
          })()`);
        }
        win.setSize(1200, 850);
        await new Promise((resolve) => {
          win.webContents.once("did-finish-load", resolve);
          win.webContents.reload();
        });
        await win.webContents.executeJavaScript(`(async()=>{
          for(let i=0;i<100 && (!build || !document.querySelector('[data-macro-key="plan"]'));i++) await new Promise(r=>setTimeout(r,50));
          const shortcut=document.querySelector('[data-macro-key="plan"]');
          if(!shortcut || !shortcut.textContent.includes('기획') || macroDescription(macroItems.find(m=>m.id==='plan'))!=='목표와 흐름 정리') throw Error('macro preferences lost on reload');
          if($('macro-pad-toggle').getAttribute('aria-expanded')!=='false') throw Error('keyboard collapsed state lost');
          if(!macroItems.some(m=>m.title==='짧게 설명'))throw Error('personal macro lost on reload');
          if(!document.querySelector('.session-badge.reference')) throw Error('reference mark lost on reload');
        })()`);
        await win.webContents.executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async(check,label)=>{for(let i=0;i<960;i++){if(check())return;await wait(50)}throw Error(label)};
          await until(()=>current?.session?.runtime==='running'&&terminalSessions.get(selected)?.ready,'running conversation after reload');
          const shot=document.createElement('canvas');shot.width=4;shot.height=4;const png=await new Promise(r=>shot.toBlob(r,'image/png'));
          const other=new DataTransfer();other.items.add(new File(['pdf'],'brief.pdf',{type:'application/pdf'}));
          if (!$('terminal-area').dispatchEvent(new ClipboardEvent('paste',{clipboardData:other,bubbles:true,cancelable:true})))throw Error('PDF paste should bypass image attachment');
          const mixed=new DataTransfer();mixed.items.add(new File([png],'ok.png',{type:'image/png'}));mixed.items.add(new File([new Uint8Array([71,73,70,56,57,97])],'anim.gif',{type:'image/gif'}));
          $('terminal-area').dispatchEvent(new ClipboardEvent('paste',{clipboardData:mixed,bubbles:true,cancelable:true}));
          await until(()=>!$('alert').hidden&&!$('alert').classList.contains('notice')&&$('alert').textContent,'pasting a PNG with a GIF is refused');
          if($('attachment-status').textContent)throw Error('the refusal shows in a second place: '+$('attachment-status').textContent);
          await until(()=>$('alert').hidden,'the refusal stays on screen');
          const dropped=new DataTransfer();dropped.items.add(new File([png],'ok.png',{type:'image/png'}));dropped.items.add(new File([new Uint8Array([71,73,70,56,57,97])],'anim.gif',{type:'image/gif'}));
          $('terminal-area').dispatchEvent(new DragEvent('drop',{dataTransfer:dropped,bubbles:true,cancelable:true}));
          await until(()=>!$('alert').hidden&&!$('alert').classList.contains('notice')&&$('alert').textContent,'dropping a PNG with a GIF is refused, not pasted as file paths');
          if($('attachment-status').textContent)throw Error('the dropped refusal shows in a second place: '+$('attachment-status').textContent);
          await until(()=>$('alert').hidden,'the drop refusal stays on screen');
          const withText=new DataTransfer();withText.items.add(new File([png],'ok.png',{type:'image/png'}));withText.items.add(new File(['spec'],'spec.txt',{type:'text/plain'}));
          $('terminal-area').dispatchEvent(new DragEvent('drop',{dataTransfer:withText,bubbles:true,cancelable:true}));
          await wait(500);
          if(!$('alert').hidden)throw Error('a picture dropped with a text file is refused instead of passed on as file paths: '+$('alert').textContent);
        })()`);
        const attached = path.join(dir, "attachments");
        if (
          fs.existsSync(attached) &&
          fs
            .readdirSync(attached, { recursive: true })
            .some((name) => String(name).endsWith(".png"))
        )
          throw Error(
            "a PNG pasted together with a GIF was sent before the GIF was refused",
          );
        await win.webContents.executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async(check,label)=>{for(let i=0;i<960;i++){if(check())return;await wait(50)}throw Error(label)};
          const assert=(ok,label)=>{if(!ok)throw Error(label)};
          await until(()=>current?.session?.runtime==='running'&&terminalSessions.get(selected)?.ready,'running conversation after reload');
          const hints=[];new MutationObserver(()=>hints.push($('attachment-status').textContent)).observe($('attachment-status'),{childList:true,characterData:true,subtree:true});
          $('stop').click();
          await until(()=>$('notice-dialog').open&&!$('confirm-notice').hidden,'stop confirmation');
          $('confirm-notice').click();
          await until(()=>hints.some(hint=>hint.includes('/exit')),'stop status');
          assert(!$('notice-dialog').open,'stop asked twice');
          await until(()=>$('terminal-status').textContent===t('종료됨 · 대화 열기를 눌러 다시 여세요.'),'conversation did not exit');
          assert($('terminal-open').checkVisibility()&&$('terminal-status').textContent.includes($('terminal-open').textContent),'the status line of an ended conversation names a button that is not on its screen');
          assert(!$('attachment-status').textContent,'the hint that /exit was sent stays after the conversation ended: '+$('attachment-status').textContent);
        })()`);
        fs.writeFileSync(path.join(dir, "slow-start"), "");
        await win.webContents.executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async(check,label)=>{for(let i=0;i<960;i++){if(check())return;await wait(50)}throw Error(label)};
          $('terminal-open').click();
          await until(()=>current?.session?.runtime==='running','the ended conversation did not start again');
          if(!$('terminal-status').textContent.startsWith(t('실행 중')))throw Error('while a conversation is starting and its CLI has printed nothing yet, the status line does not say it is running: '+$('terminal-status').textContent);
          await rpc('stop');await refresh();
          await until(()=>$('terminal-status').textContent===t('종료됨 · 대화 열기를 눌러 다시 여세요.'),'the conversation started slowly did not stop');
        })()`);
        fs.rmSync(path.join(dir, "slow-start"));
        result.stop_confirmed_once = true;
        const linkedTerminal = await win.webContents
          .executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async(check,label)=>{for(let i=0;i<960;i++){if(check())return;await wait(50)}throw Error(label)};
          const assert=(ok,label)=>{if(!ok)throw Error(label)};
          const screen=()=>{const b=terminal.buffer.active;return Array.from({length:b.length},(_,i)=>b.getLine(i)?.translateToString()).join('\\n')};
          const {session:loose}=await rpc('session',{agent:'claude',cwd:${JSON.stringify(dir)},title:'ABC-195 배포'});
          await refresh();await selectSession(loose.id);await launch();
          await until(()=>screen().includes('대화 ID:')&&terminalSessions.get(selected)?.ready,'conversation without a Work did not start');
          await refresh();
          const key=document.querySelector('[data-macro-key="plan"]');
          assert(key&&!key.disabled,'macro key off in a conversation without a Work');
          $('attachment-status').textContent='';key.click();
          await until(()=>$('attachment-status').textContent.includes('Enter'),'macro not put into the conversation without a Work');
          assert(!$('conversation-make-work').hidden,'no make-work button in a conversation without a Work');
          $('conversation-make-work').click();
          assert($('link-work-dialog').open&&$('link-work-select').value===''&&!$('link-work-new').hidden&&$('link-work-title').value==='ABC-195 배포','make-work did not open a new Work form named after the conversation');
          $('link-work-cancel').click();
          const row=document.querySelector('.session-row[data-session="'+loose.id+'"]');
          row.querySelector('.session-more').click();
          [...row.querySelectorAll('[role=menuitem]')].find(b=>b.textContent===t('업무에 연결')).click();
          assert($('link-work-dialog').open,'link dialog did not open');
          $('link-work-select').value='${work.id}';$('link-work-select').dispatchEvent(new Event('change'));
          assert($('link-work-new').hidden,'new Work fields shown for an existing Work');
          $('attachment-status').textContent='';$('link-work-form').requestSubmit();
          await until(()=>!$('link-work-dialog').open&&listing.sessions.find(s=>s.id===loose.id)?.work_id==='${work.id}','conversation not linked');
          await until(()=>$('attachment-status').textContent.includes('Enter'),'guide note not put in the input');
          assert($('conversation-make-work').hidden,'make-work button left on a linked conversation');
          collapsedWorks.delete('${work.id}');draw();
          assert(document.querySelector('.work-sessions[data-work="${work.id}"] .session-row[data-session="'+loose.id+'"]'),'linked conversation not listed under its Work');
          return listing.sessions.find(s=>s.id===loose.id).terminal_id;
        })()`);
        if (
          !fs
            .readFileSync(
              path.join(
                dir,
                "document-cli",
                "terminals",
                linkedTerminal,
                "jipsa",
              ),
              "utf8",
            )
            .includes(work.id)
        )
          throw Error(
            "linking did not point the running conversation's jipsa at its Work",
          );
        result.link_work_while_running = true;
        await win.webContents.executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async(check,label)=>{for(let i=0;i<960;i++){if(check())return;await wait(50)}throw Error(label)};
          const assert=(ok,label)=>{if(!ok)throw Error(label)};
          const id=selected,{work:target}=await rpc('create_work',{title:'옮길 업무',brief:'b',references:[]});
          await refresh();collapsedWorks.delete('${work.id}');collapsedWorks.delete(target.id);draw();
          const menu=label=>{const row=document.querySelector('.session-row[data-session="'+id+'"]');row.querySelector('.session-more').click();[...row.querySelectorAll('[role=menuitem]')].find(b=>b.textContent===t(label)).click();};
          menu('다른 업무로 이어 가기…');
          await until(()=>$('continue-work-dialog').open&&$('continue-work-documents').querySelector('input'),'continue dialog did not list the Work documents');
          const docChoices=[...$('continue-work-documents').querySelectorAll('label')].map(l=>l.textContent);
          assert(docChoices.includes('기획.md')&&!docChoices.includes('목표.md'),'the continue dialog offers the goal document, which cannot be sent to another Work: '+docChoices);
          $('continue-work-dialog').close();
          menu('다른 업무로 옮기기…');
          assert($('link-work-dialog').open&&![...$('link-work-select').options].some(o=>o.value==='${work.id}'),'move dialog offers the current Work');
          $('link-work-select').value=target.id;$('link-work-select').dispatchEvent(new Event('change'));
          $('attachment-status').textContent='';$('link-work-form').requestSubmit();
          await until(()=>!$('link-work-dialog').open&&listing.sessions.find(s=>s.id===id)?.work_id===target.id,'conversation not moved while running');
          await until(()=>$('attachment-status').textContent.includes('Enter'),'guide note not put in after the move');
          collapsedWorks.delete(target.id);draw();
          assert(document.querySelector('.work-sessions[data-work="'+target.id+'"] .session-row[data-session="'+id+'"]'),'moved conversation not under its new Work');
          const folded=document.querySelector('.work-sessions[data-work="${work.id}"] details.hidden-sessions:has(.session-move)');
          assert(folded&&!folded.open&&folded.querySelector('summary').textContent.startsWith(t('옮긴 대화')+' · '),'moved conversations are gathered under one folded line instead of piling up in the list');
          const line=document.querySelector('.work-sessions[data-work="${work.id}"] .session-move')?.textContent||'';
          assert(line.startsWith('ABC-195 배포 → ')&&line.includes('옮길 업무'),'old Work shows no move line');
          const {work:third}=await rpc('create_work',{title:'이어 갈 업무',brief:'b',references:[]});
          const parentCard=(await rpc('task_add',{work_id:target.id,title:'넘길 부모 카드',criteria:'c'})).task.number;
          const childCard=(await rpc('task_add',{work_id:target.id,title:'중요한 하위 카드',criteria:'c',important:true,parent:parentCard})).task.number;
          await refresh();
          menu('다른 업무로 이어 가기…');
          await until(()=>$('continue-work-dialog').open&&[...$('continue-work-select').options].some(o=>o.value===third.id),'continue dialog did not open with the other Works');
          assert(![...$('continue-work-select').options].some(o=>o.value===target.id),'continue dialog offers the current Work');
          const cardChoices=[...$('continue-work-tasks').querySelectorAll('input')].map(b=>b.value);
          assert(cardChoices.includes(String(parentCard))&&!cardChoices.includes(String(childCard)),'the continue dialog offers a child card apart from its parent: '+cardChoices);
          $('continue-work-tasks').querySelector('input[value="'+parentCard+'"]').click();
          $('continue-work-select').value=third.id;
          $('attachment-status').textContent='';$('continue-work-form').requestSubmit();
          await until(()=>!$('continue-work-dialog').open&&$('attachment-status').textContent.includes('Enter'),'continue instruction not put in the input');
          await rpc('input',{session:id,terminal_id:listing.sessions.find(s=>s.id===id).terminal_id,text:'\\r'});
          menu('업무에서 빼기');
          await until(()=>listing.sessions.find(s=>s.id===id)&&!listing.sessions.find(s=>s.id===id).work_id,'conversation not taken out of its Work');
          collapsedWorks.delete(target.id);draw();
          assert(document.querySelector('#sessions .session-row[data-session="'+id+'"]'),'conversation taken out not listed without a Work');
          assert(document.querySelector('.work-sessions[data-work="'+target.id+'"] .session-move')?.textContent.startsWith('ABC-195 배포 → '+t('업무에서 뺌')+' · '),'Work shows no line for the conversation taken out');
        })()`);
        result.move_work_while_running = true;
        const sent = fs.readFileSync(path.join(dir, "commands.jsonl"), "utf8");
        if (!/jipsa continue [0-9a-f-]{36} --summary/.test(sent))
          throw Error("the continue instruction did not carry jipsa continue");
        if (
          !/jipsa continue [0-9a-f-]{36} --summary FILE --task [0-9]+ --confirmed /.test(
            sent,
          )
        )
          throw Error(
            "handing over a card whose child is important did not ask for --confirmed",
          );
        if (
          !sent.includes("show that summary in this conversation") ||
          !sent.includes(
            "Only after the person approves it or you have applied their edits",
          )
        )
          throw Error(
            "the continue instruction does not wait for the person to approve or edit the summary",
          );
        const shared =
            new (require("../dist/packages/persistence").SqliteRepository)(
              path.join(dir, "work.db"),
              false,
            ),
          continued = require("../dist/packages/application").continueInWork(
            shared,
            shared.rows("sessions", { id: session.id })[0],
            "이어 갈 업무",
            "이어 갈 요약",
            [],
            [],
          );
        shared.close();
        await win.webContents.executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async(check,label)=>{for(let i=0;i<960;i++){if(check())return;await wait(50)}throw Error(label)};
          const assert=(ok,label)=>{if(!ok)throw Error(label)};
          const before=selected;
          await refresh();
          await until(()=>listing.sessions.find(s=>s.id==='${continued.session}')?.runtime==='running','continued conversation did not start by itself');
          assert(selected===before,'starting the continued conversation took the focus');
          await until(()=>$('alert').textContent.includes('이어 갈 업무'),'no notice for the continued conversation');
          collapsedWorks.delete('${work.id}');draw();
          assert([...document.querySelectorAll('.work-sessions[data-work="${work.id}"] .session-move')].some(p=>p.textContent.startsWith('원래 대화 → ')&&p.textContent.includes(uiLanguage==='en'?'continued in 이어 갈 업무':'이어 갈 업무에서 이어 감')),'old Work shows no continue line');
        })()`);
        result.continue_in_another_work = true;
        await win.webContents.executeJavaScript(`rpc('stop').then(()=>0)`);
        const broken = await win.webContents.executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async(check,label)=>{for(let i=0;i<960;i++){if(check())return;await wait(50)}throw Error(label)};
          const assert=(ok,label)=>{if(!ok)throw Error(label)};
          const screen=()=>{const b=terminal.buffer.active;return Array.from({length:b.length},(_,i)=>b.getLine(i)?.translateToString()).join('\\n')};
          const {session:closed}=await rpc('session',{agent:'claude',cwd:${JSON.stringify(dir)},work_id:'${work.id}'});
          const {session:failed}=await rpc('session',{agent:'claude',cwd:${JSON.stringify(dir)},work_id:'${work.id}',first_message:'FAILED_FIRST 첫 메시지'});
          await refresh();await selectSession(closed.id);
          await until(()=>!$('terminal-closed').hidden,'closed panel missing');
          assert($('terminal-closed-text').textContent===t('이 대화는 지금 꺼져 있습니다.')&&!$('terminal-open').hidden,'closed panel wrong');
          $('terminal-open').click();
          await until(()=>screen().includes('대화 ID:')&&$('terminal-closed').hidden,'closed panel did not open the conversation');
          const id=screen().match(/대화 ID: (\\S+)/)[1];
          await rpc('stop');
          await until(()=>!$('terminal-closed').hidden&&!$('terminal-open').hidden,'closed panel missing after the conversation ended');
          $('terminal-open').click();
          await until(()=>screen().includes('대화 ID: '+id)&&$('terminal-closed').hidden,'the open button did not resume the ended conversation');
          await rpc('stop');
          return failed.id;
        })()`);
        await win.webContents.executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async(check,label)=>{for(let i=0;i<960;i++){if(check())return;await wait(50)}throw Error(label)};
          const assert=(ok,label)=>{if(!ok)throw Error(label)};
          await refresh();await selectSession('${broken}');
          await until(()=>!$('terminal-closed').hidden,'never started panel missing');
          $('terminal-open').click();
          await until(()=>terminalSessions.get(selected)?.exited&&!$('terminal-closed').hidden&&!$('resume').disabled,'the first run that exited at once left no closed panel');
          assert($('terminal-closed-text').textContent===t('처음 실행이 끝나지 않았습니다. 다시 열면 처음부터 시작합니다.')&&!$('terminal-open').hidden&&$('resume').textContent===t('대화 실행'),'a Claude conversation whose first run exited at once is offered as an ordinary stopped conversation: '+$('terminal-closed-text').textContent);
          const {session:plain}=await rpc('session',{agent:'claude',cwd:${JSON.stringify(dir)},work_id:'${work.id}'}),sideText=()=>$('dock-closed').querySelector('p').textContent;
          await refresh();await selectSession(plain.id);await dockOpenSession('${broken}');
          assert(!$('dock-closed').hidden&&sideText()===t('처음 실행이 끝나지 않았습니다. 다시 열면 처음부터 시작합니다.'),'the side panel calls a conversation whose first run did not finish an ordinary stopped one: '+sideText());
          await dockHide('${broken}');await selectSession('${broken}');await dockOpenSession(plain.id);
          assert(!$('dock-closed').hidden&&sideText()===t('이 대화는 지금 꺼져 있습니다.'),'the side panel does not say an ordinary stopped conversation is not running: '+sideText());
          await dockHide(plain.id);await rpc('session_delete',{session:plain.id});await refresh();
          await until(()=>selected==='${broken}'&&!$('terminal-closed').hidden&&!$('terminal-open').hidden,'coming back from the side panel lost the closed panel');
          const screen=()=>{const b=terminal.buffer.active;return Array.from({length:b.length},(_,i)=>b.getLine(i)?.translateToString()).join('\\n')};
          $('terminal-open').click();
          await until(()=>screen().includes('첫 메시지: FAILED_FIRST 첫 메시지')&&screen().includes('대화 ID:')&&$('terminal-closed').hidden,'opening it again did not start the conversation from the beginning with its first message');
          await rpc('stop');
        })()`);
        const agentsPackage = require("../dist/packages/agents"),
          installed = agentsPackage.executable;
        agentsPackage.executable = (agent) =>
          require("../dist/packages/platform").missingCommand(
            agent,
            "install line",
          );
        await win.webContents.executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async(check,label)=>{for(let i=0;i<960;i++){if(check())return;await wait(50)}throw Error(label)};
          const assert=(ok,label)=>{if(!ok)throw Error(label)};
          const opened=()=>{throw Error('a conversation started without its CLI')};
          const {session}=await rpc('session',{agent:'claude',cwd:${JSON.stringify(dir)},work_id:'${work.id}',title:'CLI 없는 대화'});
          const {session:side}=await rpc('session',{agent:'claude',cwd:${JSON.stringify(dir)},work_id:'${work.id}'});
          await refresh();await selectSession(session.id);
          await launch().then(opened,()=>{});
          await until(()=>!$('terminal-closed').hidden&&!$('terminal-open').hidden,'a conversation that could not start shows no open button');
          $('alert').hidden=true;$('terminal-open').click();
          await until(()=>!$('alert').hidden,'opening without the CLI showed no error');
          await until(()=>!$('terminal-closed').hidden&&!$('terminal-open').hidden,'after a failed open the open button is gone');
          const starting=dockOpenSession(side.id,true);
          await dockHide(side.id,true);
          await starting.then(opened,()=>{});
          assert(!dock.sid&&!dock.term&&$('dock-closed').hidden,'a failed launch must not reopen a side conversation closed while waiting');
          await dockOpenSession(side.id,true).then(opened,()=>{});
          assert(dock.sid===side.id&&!dock.term&&!$('dock-closed').hidden,'a side conversation that could not start shows no open button');
          await dockHide(side.id);await rpc('session_delete',{session:side.id});
        })()`);
        agentsPackage.executable = installed;
        await win.webContents.executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async(check,label)=>{for(let i=0;i<960;i++){if(check())return;await wait(50)}throw Error(label)};
          const assert=(ok,label)=>{if(!ok)throw Error(label)};
          const screen=()=>{const b=terminal.buffer.active;return Array.from({length:b.length},(_,i)=>b.getLine(i)?.translateToString()).join('\\n')};
          const idle=selected;
          $('alert').hidden=true;$('terminal-open').click();
          await until(()=>screen().includes('대화 ID:')&&terminalSessions.get(idle).ready&&$('terminal-status').textContent===t('실행 중'),'the conversation did not open once its CLI was there');
          await selectSession('${session.id}');
          await selectSession(idle);
          assert($('terminal-status').textContent===t('실행 중'),'coming back to a running conversation, the status line says '+$('terminal-status').textContent);
          await rpc('stop');
        })()`);
        await win.webContents.executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async(check,label)=>{for(let i=0;i<960;i++){if(check())return;await wait(50)}throw Error(label)};
          const assert=(ok,label)=>{if(!ok)throw Error(label)};
          const screen=()=>{const b=terminal.buffer.active;return Array.from({length:b.length},(_,i)=>b.getLine(i)?.translateToString()).join('\\n')};
          const shown=element=>getComputedStyle(element).display!=='none';
          openNew('${work.id}');
          assert([...$('agent').options].map(o=>o.value).join()==='claude,codex','the new conversation dialog offers Claude first, then Codex, and no terminal-only choice');
          const shellCwd=$('cwd').value;
          $('new-dialog').close();
          const made=await rpc('session',{agent:'shell',cwd:shellCwd,work_id:'${work.id}'});
          await refresh();
          await selectSession(made.session.id);await launch();
          await until(()=>current?.session.agent==='shell'&&terminalSessions.get(selected)?.ready,'terminal did not start');
          terminal.input('echo jipsa-shell-$((6*7)) "$(pwd)"\\r');
          await until(()=>screen().includes('jipsa-shell-42 ${dir}'),'shell did not run the command in the chosen folder');
          const s=listing.sessions.find(item=>item.id===selected);
          assert(sessionTitle(s)===t('터미널')+' · '+s.id.slice(-6)&&s.initial_prompt===null&&s.launched_at===null,'terminal listed like an AI conversation');
          const mainTerminal=terminal;
          $('conversation-dock').click();
          await until(()=>dock.term&&listing.sessions.find(item=>item.id===dock.sid)?.runtime==='running','side terminal did not start');
          assert(dock.sid!==s.id&&$('document-split').dataset.pane==='terminal'&&$('document-split').dataset.view==='both','side terminal did not open beside the conversation');
          const dockWidth=$('dock-pane').getBoundingClientRect().width;
          for(const id of ['document-resizer','navigation-resizer']){const edge=$(id).getBoundingClientRect(),y=edge.top+edge.height/2;
            assert((document.elementFromPoint(edge.left-3,y)===$(id))===(id==='document-resizer')&&document.elementFromPoint(edge.right+(id==='document-resizer'?7:5),y)===$(id)&&getComputedStyle($(id)).cursor==='col-resize','the border can be grabbed a few pixels beside its line, but not over the list scrollbar: '+id);}
          $('document-resizer').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));
          await until(()=>$('dock-pane').getBoundingClientRect().width>=dockWidth+19&&Number(localStorage.getItem('jipsa.side.width'))>=dockWidth+19,'the border did not widen the side terminal pane');
          dock.term.input('echo jipsa-dock-$((6*7))\\r');
          const dockScreen=()=>{const b=dock.term.buffer.active;return Array.from({length:b.length},(_,i)=>b.getLine(i)?.translateToString()).join('\\n')};
          await until(()=>dockScreen().includes('jipsa-dock-42'),'side terminal did not run the command');
          dock.term.input('seq 1 180; sleep 1; echo history-$((7*13))\\r');
          await until(()=>dock.term.buffer.active.baseY>60,'the side terminal did not fill up');
          dock.term.element.dispatchEvent(new Event('wheel',{bubbles:true}));
          dock.term.scrollToTop();
          const write=dock.term.write.bind(dock.term);
          dock.term.write=(data,done)=>write(data,()=>{dock.term.scrollToBottom();done?.()});
          await until(()=>dockScreen().includes('history-91'),'new output in the side terminal');
          dock.term.write=write;
          assert(dock.term.buffer.active.viewportY===0,'the side terminal lost its history position on output');
          dock.term.input("printf '\\\\033[>c'; sleep 1; echo asked-$((2*4))\\r");
          await until(()=>dockScreen().includes('asked-8'),'the side terminal did not run the query line');
          await wait(600);
          const replies=()=>dockScreen().split('276;0c').length-1,answered=replies(),asking=dock.sid;
          $('dock-tabs').querySelector('.dock-tab.selected > button').click();
          await until(()=>dock.sid===asking&&dock.term&&dockScreen().includes('asked-8'),'the side terminal did not come back with its earlier output');
          await wait(800);
          assert(replies()===answered,'showing a side terminal again typed old terminal replies into its shell: '+answered+' -> '+replies());
          const widthOf=async()=>{const mark='w'+Date.now();dock.term.input('\\x15echo '+mark+'-$(stty size)-\\r');let found;await until(()=>(found=dockScreen().match(new RegExp(mark+'-[0-9]+ ([0-9]+)-'))),'the shell did not answer its width: '+JSON.stringify(dockScreen().trim().slice(-300)));return Number(found[1])};
          await rpc('resize',{session:asking,terminal_id:listing.sessions.find(item=>item.id===asking).terminal_id,cols:dock.term.cols+9,rows:dock.term.rows});
          $('dock-tabs').querySelector('.dock-tab.selected > button').click();
          await until(()=>dock.sid===asking&&dock.term&&dockScreen().includes('asked-8'),'the side terminal did not come back after its shell was resized elsewhere');
          await wait(400);
          const shellWidth=await widthOf();
          assert(shellWidth===dock.term.cols,'a side terminal shown again left its shell at another width, so the prompt wraps: shell '+shellWidth+' screen '+dock.term.cols);
          const centre=selected,screenOf=(term)=>{const b=term.buffer.active;return Array.from({length:b.length},(_,i)=>b.getLine(i)?.translateToString()).join('\\n')};
          const centreWidth=async()=>{const mark='c'+Date.now();terminal.input('\\x15echo '+mark+'-$(stty size)-\\r');let found;await until(()=>(found=screenOf(terminal).match(new RegExp(mark+'-[0-9]+ ([0-9]+)-'))),'the shell did not answer its width in the main terminal');return Number(found[1])};
          await selectSession(asking);
          await until(()=>selected===asking&&terminalSessions.get(asking)?.ready,'the shell did not open in the main terminal');
          assert(dock.sid!==asking,'the side terminal kept showing the shell that is now in the main terminal');
          await wait(500);
          assert(await centreWidth()===terminal.cols,'the shell opened in the main terminal at another width');
          const boardCols=terminal.cols;chooseWork('${work.id}');await until(()=>$('terminal-area').dataset.work,'the task board did not open');
          $('toggle-nav').click();await wait(700);chooseWork(null);await wait(700);
          const fitted=terminalSessions.get(asking).addon.proposeDimensions().cols;
          assert(fitted!==boardCols&&terminal.cols===fitted&&await centreWidth()===fitted,'closing the task board after the area width changed under it left the terminal at its old width: was '+boardCols+' now '+terminal.cols+' fits '+fitted);
          $('toggle-nav').click();await wait(700);
          await selectSession(centre);
          await until(()=>selected===centre,'the conversation did not come back');
          await wait(600);
          await until(()=>dock.sid===asking&&dock.term&&dockScreen().includes('asked-8'),'the shell did not go back to the side terminal');
          await wait(700);
          const sideWidth=await widthOf();
          assert(sideWidth===dock.term.cols&&sideWidth!==terminalSessions.get(asking).term.cols,'the shell did not take the side terminal width: shell '+sideWidth+' side '+dock.term.cols+' main '+terminalSessions.get(asking).term.cols);
          await selectSession(asking);
          await until(()=>selected===asking&&terminal===terminalSessions.get(asking).term,'the shell did not come back to the main terminal');
          await wait(700);
          const backWidth=await centreWidth();
          assert(backWidth===terminal.cols,'a shell shown again in the main terminal kept the side terminal width, so the prompt wraps: shell '+backWidth+' screen '+terminal.cols);
          await selectSession(centre);
          await until(()=>selected===centre&&dock.sid===asking&&dock.term&&dockScreen().includes('asked-8'),'the conversation and its side terminal did not come back');
          await wait(400);
          assert(terminal===mainTerminal&&screen().includes('jipsa-shell-42'),'side terminal disturbed the conversation');
          terminal.input('echo jipsa-shell-$((6*7))\\r');
          await until(()=>screen().split('jipsa-shell-42').length===3,'the second shell line did not print');
          const findKey=term=>term.textarea.dispatchEvent(new KeyboardEvent('keydown',{key:'f',code:'KeyF',metaKey:true,bubbles:true,cancelable:true}));
          const findBar=term=>term.element.parentElement.querySelector('.terminal-find');
          const plain=terminal.options.theme;
          findKey(terminal);
          const bar=findBar(terminal),field=bar.querySelector('input'),found=()=>bar.querySelector('.terminal-find-count').textContent;
          assert(!bar.hidden&&document.activeElement===field&&terminal.options.theme.selectionInactiveBackground!==plain.selectionInactiveBackground,'⌘F did not open the terminal search with the current match colour');
          field.value='shell-42';field.dispatchEvent(new Event('input'));
          await until(()=>found()==='2/2'&&terminal.getSelection()==='shell-42','the search did not start at the newest match '+found());
          field.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
          await until(()=>found()==='1/2','Enter did not find the match above '+found());
          field.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',shiftKey:true,bubbles:true,cancelable:true}));
          await until(()=>found()==='2/2','Shift+Enter did not find the match below '+found());
          bar.querySelector('.icon-chev-up').click();
          await until(()=>found()==='1/2','the up button did not find the match above '+found());
          field.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
          assert(bar.hidden&&!found()&&terminal.options.theme===plain&&terminal.element.contains(document.activeElement),'Escape did not close the search, restore the colours and return to the terminal');
          findKey(dock.term);
          const dockBar=findBar(dock.term),dockField=dockBar.querySelector('input');
          assert(!dockBar.hidden&&bar.hidden&&document.activeElement===dockField,'⌘F in the side terminal did not open its own search');
          dockField.value='dock-42';dockField.dispatchEvent(new Event('input'));
          await until(()=>dockBar.querySelector('.terminal-find-count').textContent==='1/1'&&dock.term.getSelection()==='dock-42','the side terminal search did not find its output');
          dockBar.querySelector('.terminal-find-close').click();
          assert(dockBar.hidden&&dock.term.element.contains(document.activeElement),'the close button did not close the side terminal search');
          assert($('dock-tabs').querySelector('.dock-tab.selected button').textContent===t('터미널')+' 1','side terminal tab not numbered');
          assert(![s.id,dock.sid].some(id=>$('navigation').textContent.includes(id.slice(-6))),'terminals listed in the left list');
          const tab=$('dock-tabs').querySelector('.dock-tab.selected');
          tab.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:900,clientY:120}));
          const rename=[...tab.querySelectorAll('.navigation-menu button')].find(b=>b.textContent===t('이름 바꾸기'));
          assert(tab.querySelector('.navigation-menu').matches(':popover-open')&&rename,'side terminal tab menu');
          rename.click();
          await until(()=>$('dock-tabs').querySelector('.dock-tab-name'),'side terminal rename field');
          $('dock-tabs').querySelector('.dock-tab-name').value='빌드';
          $('dock-tabs').querySelector('.dock-tab-name').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
          await until(()=>$('dock-tabs').querySelector('.dock-tab.selected > button')?.textContent==='빌드','side terminal tab renamed');
          [...$('dock-tabs').querySelectorAll('.dock-tab.selected .navigation-menu button')].find(b=>b.textContent===t('이름 바꾸기')).click();
          await until(()=>$('dock-tabs').querySelector('.dock-tab-name'),'side terminal rename field for an empty name');
          $('dock-tabs').querySelector('.dock-tab-name').value='';
          $('dock-tabs').querySelector('.dock-tab-name').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
          await until(()=>!$('alert').hidden||$('dock-tabs').querySelector('.dock-tab.selected > button')?.textContent==='빌드','an emptied side terminal name did not close its edit box');
          assert($('alert').hidden,'an emptied side terminal name is reported as an error instead of keeping the old name: '+$('alert').textContent);
          document.querySelector('#dock-pane [data-side="documents"]').click();
          await until(()=>$('document-split').dataset.pane==='documents','side pane switch to documents');
          assert(Math.abs($('documents-pane').getBoundingClientRect().width-Number(localStorage.getItem('jipsa.side.width')))<2,'side panes do not share the width');
          document.querySelector('#documents-pane [data-side="terminal"]').click();
          await until(()=>$('document-split').dataset.pane==='terminal'&&$('conversation-dock').getAttribute('aria-pressed')==='true','side pane switch back to the terminal');
          $('conversation-dock').click();
          assert($('document-split').dataset.view==='conversation','side terminal did not close');
          $('conversation-dock').click();
          $('dock-new').click();
          [...document.querySelectorAll('#dock-pane > .navigation-menu button')].find(b=>b.textContent===t('새 터미널')).click();
          await until(()=>dockSessions().length===2&&listing.sessions.find(item=>item.id===dock.sid)?.runtime==='running','second side terminal did not start');
          assert(listing.sessions.find(item=>item.id===dock.sid).cwd===current.session.cwd,'a new side terminal opens in the selected conversation folder: '+listing.sessions.find(item=>item.id===dock.sid).cwd+' vs '+current.session.cwd);
          assert($('dock-terminal').querySelectorAll('.terminal-find').length===1,'the previous side terminal left its search box behind');
          dock.term.input('exit\\r');
          await until(()=>dockSessions().length===1&&$('dock-tabs').children.length===1&&dock.sid===dockSessions()[0].id,'exit left its side tab');
          $('dock-tabs').querySelector('.dock-tab.selected > button + button').click();
          await until(()=>!dockSessions().length&&$('document-split').dataset.view==='both'&&!$('dock-empty').hidden,'closing the last side terminal did not leave an empty side panel');
          $('conversation-terminal').click();
          await until(()=>dockSessions().length===1&&listing.sessions.find(item=>item.id===dock.sid)?.runtime==='running'&&$('document-split').dataset.pane==='terminal'&&$('document-split').dataset.view==='both','the header new terminal did not open a side terminal');
          const firstDock=dock.sid,tabNames=()=>[...$('dock-tabs').querySelectorAll('.dock-tab')].map(tab=>tab.querySelector('button').textContent);
          $('dock-new').click();
          [...document.querySelectorAll('#dock-pane > .navigation-menu button')].find(b=>b.textContent===t('새 터미널')).click();
          await until(()=>dockSessions().length===2&&dock.sid!==firstDock&&listing.sessions.find(item=>item.id===dock.sid)?.runtime==='running','a second side terminal did not open');
          const secondDock=dock.sid;
          assert(tabNames().join()===t('터미널')+' 1,'+t('터미널')+' 2'&&dockSessions()[0].id===firstDock,'side terminals are numbered in the order they were opened: '+tabNames());
          $('dock-tabs').querySelector('.dock-tab button').click();
          await until(()=>dock.sid===firstDock&&dock.term,'the first side terminal did not come back');
          dock.term.input('echo again\\r');
          await refresh();
          await selectSession(s.id);
          await refresh();
          assert(tabNames().join()===t('터미널')+' 1,'+t('터미널')+' 2'&&dockSessions().map(item=>item.id).join()===[firstDock,secondDock].join(),'side terminals keep their number and place after one is used again and the list is read again: '+tabNames());
          $('dock-tabs').querySelectorAll('.dock-tab')[1].querySelector('button + button').click();
          await until(()=>dockSessions().length===1&&dock.sid===firstDock,'closing the second side terminal did not leave the first');
          const shellWork=listing.sessions.find(item=>item.id===dock.sid).work_id;
          openNew(shellWork);
          assert($('agent').value!=='shell','after a new terminal, a new conversation opened as a plain terminal');
          $('new-dialog').close();
          document.querySelector('.work-row[data-work="'+shellWork+'"] > button.navigation-more').click();
          [...document.querySelector('.navigation-menu:popover-open').querySelectorAll('button')].find(b=>b.textContent===t('기존 대화 연결')).click();
          await until(()=>$('attach-dialog').open,'the attach dialog did not open');
          $('attach-dialog').close();
          const { conversationPicker } = await import('./macros/index.js');
          assert(![...conversationPicker(shellWork).options].some(o=>listing.sessions.find(item=>item.id===o.value)?.agent==='shell'),'a plain terminal was offered as a conversation to send to');
          $('dock-tabs').querySelector('.dock-tab.selected > button + button').click();
          await until(()=>!dockSessions().length&&$('document-split').dataset.view==='both'&&!$('dock-empty').hidden,'closing the header terminal did not leave an empty side panel');
          $('dock-empty-terminal').click();
          await until(()=>dockSessions().length===1&&$('dock-empty').hidden&&listing.sessions.find(item=>item.id===dock.sid)?.runtime==='running','the empty side panel did not open a new terminal');
          $('dock-tabs').querySelector('.dock-tab.selected > button + button').click();
          await until(()=>!dockSessions().length&&!$('dock-empty').hidden,'closing the terminal again did not leave an empty side panel');
          const sideId=${JSON.stringify(session.id)};
          await dockOpenSession(sideId);
          await until(()=>dock.sid===sideId&&$('document-split').dataset.pane==='terminal'&&$('document-split').dataset.view==='both','a conversation did not open in the side pane');
          const opened=listing.sessions.find(item=>item.id===sideId);
          assert(opened.runtime==='running'?!!dock.term:(!$('dock-closed').hidden&&!dock.term),'a stopped conversation started by itself in the side pane');
          if(opened.runtime!=='running'){$('dock-open').click();await until(()=>listing.sessions.find(item=>item.id===sideId)?.runtime==='running'&&dock.term&&$('dock-closed').hidden,'the side conversation did not start from its open button');}
          assert($('dock-tabs').querySelector('.dock-tab.selected > button').textContent===sessionTitle(opened),'side conversation tab title');
          $('dock-new').click();
          const addItems=[...document.querySelectorAll('#dock-pane > .navigation-menu button')].map(b=>b.textContent);
          assert(addItems[0]===t('새 터미널')&&!addItems.includes(sessionTitle(opened)),'side add menu lists an open conversation or lacks the terminal');
          document.querySelector('#dock-pane > .navigation-menu').hidePopover();
          $('dock-tabs').querySelector('.dock-tab.selected > button + button').click();
          await until(()=>!dockSessions().length&&$('document-split').dataset.view==='both'&&!$('dock-empty').hidden,'closing the side conversation did not leave an empty side panel');
          assert(!$('alert').hidden&&$('alert').textContent.includes(t('계속 실행 중'))&&[...$('alert').querySelectorAll('button')].some(b=>b.textContent===t('대화 종료')),'closing a running side conversation did not say it keeps running');
          assert(listing.sessions.find(item=>item.id===sideId).runtime==='running','closing the side view stopped the conversation');
          [...$('alert').querySelectorAll('button')].find(b=>b.textContent===t('대화 종료')).click();
          await until(()=>$('notice-dialog').open&&$('notice-text').textContent.includes('/exit')&&!$('confirm-notice').hidden,'ending from the keeps-running notice asks the same question as the stop button');
          $('close-notice').click();
          await until(()=>!$('notice-dialog').open,'closing the notice question');
          await refresh();
          assert(listing.sessions.find(item=>item.id===sideId).runtime==='running','closing the notice question ended the conversation');
          await dockOpenSession(sideId);
          await until(()=>dock.sid===sideId&&dock.term,'a running conversation did not reopen in the side pane');
          await until(()=>dock.input,'the side conversation did not take the input');await until(()=>dockScreen().includes('대화 ID: '),'the side conversation was not ready');
          await insertMacroShortcut('guide');
          dock.term.input('\\r');
          await until(()=>dockScreen().includes('입력 확인'),'a macro did not go to the side conversation that had the input');
          await selectSession(sideId);
          await until(()=>selected===sideId&&!dock.open.includes(sideId)&&$('document-split').dataset.view==='conversation','opening a side conversation in the middle left it in the side pane');
          await selectSession(s.id);
          stepBoardOpen();
          await until(()=>$('document-split').dataset.pane==='step-board'&&$('document-split').dataset.view==='both','the step board did not open');
          await selectSession(sideId);
          await until(()=>selected===sideId&&$('document-split').dataset.view==='conversation','another conversation of the same Work kept the step board open');
          await selectSession(s.id);
          await until(()=>selected===s.id&&$('document-split').dataset.pane==='step-board'&&$('document-split').dataset.view==='both','the step board did not come back with its conversation');
          stepBoardClose();
          $('conversation-terminal').click();
          await until(()=>dockSessions().length===1&&listing.sessions.find(item=>item.id===dock.sid)?.runtime==='running','the side terminal of the first conversation did not start');
          const firstSide=dock.sid;
          await selectSession(sideId);
          $('conversation-terminal').click();
          await until(()=>dock.sid!==firstSide&&listing.sessions.find(item=>item.id===dock.sid)?.runtime==='running','the side terminal of the second conversation did not start');
          const secondSide=dock.sid;
          await selectSession(s.id);
          await until(()=>dock.sid===firstSide&&$('document-split').dataset.pane==='terminal'&&$('document-split').dataset.view==='both','the side terminal did not come back with its conversation');
          await selectSession(sideId);
          await until(()=>dock.sid===secondSide,'another conversation of the same Work showed the first conversation\\'s side terminal');
          for(const id of [firstSide,secondSide])await rpc('stop',{session:id});
          for(let i=0;i<80&&[firstSide,secondSide].some(id=>listing.sessions.find(x=>x.id===id)?.runtime==='running');i++){await refresh();await wait(100);}
          documentView('conversation');
          await selectSession(s.id);documentView('conversation');
          await rpc('stop',{session:sideId});
          await refresh();
          await openCenterTab(sideId);
          await until(()=>selected===sideId&&centerTabs.join()===[s.id,sideId].join()&&!$('center-tabs').hidden&&$('center-tabs').children.length===2,'a second conversation did not open as a middle tab');
          $('center-tabs').children[0].querySelector('button').click();
          await until(()=>selected===s.id&&$('center-tabs').querySelector('.dock-tab.selected > button').textContent===sessionTitle(s),'a middle tab did not switch the conversation');
          $('center-tabs').children[1].querySelector('button + button').click();
          await until(()=>centerTabs.join()===s.id&&$('center-tabs').hidden&&selected===s.id,'closing a middle tab kept the tab row');
          await refresh();
          const row=document.querySelector('#navigation .navigation-row[data-navigation-id="'+sideId+'"]');
          assert(row,'the conversation row to drag is missing');
          const rowRect=row.getBoundingClientRect(),area=$('terminal-area').getBoundingClientRect(),preview=document.querySelector('.drop-preview');
          const pointer=(type,x,y,target=document)=>target.dispatchEvent(new PointerEvent(type,{bubbles:true,button:0,clientX:x,clientY:y}));
          pointer('pointerdown',rowRect.x+20,rowRect.y+10,row);
          pointer('pointermove',area.right-40,area.top+120);
          assert(!preview.hidden&&preview.textContent===t('사이드 패널에 열기'),'dragging over the right half did not preview the side pane');
          pointer('pointermove',area.left+60,area.top+120);
          assert(!preview.hidden&&preview.textContent===t('탭으로 열기'),'dragging over the left half did not preview a tab');
          document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
          assert(preview.hidden&&selected===s.id&&$('center-tabs').hidden,'Escape did not cancel the drag');
          pointer('pointerdown',rowRect.x+20,rowRect.y+10,row);
          pointer('pointermove',area.right-40,area.top+120);
          pointer('pointerup',area.right-40,area.top+120);
          await until(()=>dock.sid===sideId&&$('document-split').dataset.view==='both'&&selected===s.id&&preview.hidden,'dropping on the right half did not open the conversation in the side pane');
          const split=$('document-split').getBoundingClientRect(),middle=$('terminal-area').getBoundingClientRect();
          pointer('pointerdown',rowRect.x+20,rowRect.y+10,row);
          pointer('pointermove',middle.left+60,middle.top+120);
          pointer('pointerup',middle.left+60,middle.top+120);
          await until(()=>selected===sideId&&centerTabs.join()===[s.id,sideId].join()&&!dock.open.includes(sideId)&&$('document-split').dataset.view==='conversation','dropping a side conversation on the middle did not move it to a tab');
          const {session:foreign}=await rpc('session',{agent:'claude',cwd:${JSON.stringify(dir)},work_id:'${otherWork.id}'});
          await refresh();
          const blocked=dockDrop(listing.sessions.find(item=>item.id===foreign.id));
          blocked.move({clientX:middle.left+60,clientY:middle.top+120});
          assert(preview.hidden&&document.querySelector('.drag-chip').textContent.includes(t('다른 업무의 대화는 동시에 열 수 없습니다')),'another Work conversation offered a place to open');
          blocked.leave();
          await openCenterTab(s.id);
          await openCenterTab(sideId);
          const layout=()=>JSON.parse(localStorage.getItem('jipsa.layouts')||'{}')['${work.id}'];
          assert(layout()?.center.join()===[s.id,sideId].join()&&layout().selected===sideId,'the middle tabs were not recorded');
          const sideOther=listing.sessions.find(x=>x.work_id==='${work.id}'&&x.agent!=='shell'&&![s.id,sideId].includes(x.id)&&!x.hidden);
          assert(sideOther,'no other conversation to keep in the side pane');
          await dockOpenSession(sideOther.id);
          await until(()=>dock.sid===sideOther.id&&layout()?.sideActive===sideOther.id&&layout().panes?.[selected]?.view==='both','the side pane was not recorded');
          await selectSession(foreign.id);
          await until(()=>centerTabs.join()===foreign.id&&$('center-tabs').hidden&&dock.sid!==sideOther.id&&$('document-split').dataset.view==='conversation','another Work kept the first Work layout on screen');
          await selectSession(sideId);
          await until(()=>centerTabs.join()===[s.id,sideId].join()&&!$('center-tabs').hidden&&dock.sid===sideOther.id&&$('document-split').dataset.view==='both','the Work layout did not come back');
          await dockHide(sideOther.id);
          $('center-tabs').children[1].querySelector('button + button').click();
          await until(()=>centerTabs.join()===s.id&&selected===s.id,'could not go back to one middle conversation');
          $('dock-new').click();
          [...document.querySelectorAll('#dock-pane > .navigation-menu button')].find(b=>b.textContent===t('새 대화')).click();
          await until(()=>$('new-dialog').open&&$('new-form').elements['new-place'].value==='side'&&$('session-work').value==='${work.id}','the side + menu did not open a new conversation for the side pane');
          await until(()=>!$('start').disabled,'side conversation start disabled');
          $('new-form').requestSubmit();
          for(let i=0;i<400&&$('new-dialog').open;i++)await wait(50);
          await until(()=>dock.sid&&dock.sid!==s.id&&listing.sessions.find(item=>item.id===dock.sid)?.runtime==='running'&&selected===s.id&&$('document-split').dataset.pane==='terminal','a new conversation chosen for the side pane did not open there '+JSON.stringify({sid:dock.sid,selected,main:s.id,pane:$('document-split').dataset.pane,view:$('document-split').dataset.view,open:$('new-dialog').open,alert:$('alert').hidden?'':$('alert').textContent,run:listing.sessions.find(item=>item.id===dock.sid)?.runtime}));
          await rpc('stop',{session:dock.sid});
          openNew('${work.id}');
          assert($('new-form').elements['new-place'].value==='center','the new conversation dialog kept the side choice');
          $('new-dialog').close();
          $('stop').click();
          await until(()=>$('notice-dialog').open&&!$('confirm-notice').hidden,'terminal stop confirmation');
          assert(!$('notice-dialog').textContent.includes('CLI'),'terminal stop asks about a CLI');
          $('confirm-notice').click();
          await until(()=>listing.sessions.find(item=>item.id===s.id)?.runtime!=='running','shell did not close on stop');
        })()`);
        await win.webContents.executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async(check,label)=>{for(let i=0;i<960;i++){if(check())return;await wait(50)}throw Error(label)};
          $('conversation-terminal').click();
          await until(()=>dock.term&&listing.sessions.find(item=>item.id===dock.sid)?.runtime==='running'&&[...$('dock-tabs').querySelectorAll('.dock-tab')].some(tab=>tab.querySelector('.navigation-menu')),'the side terminal for the tab menu did not open');
          await wait(500);
        })()`);
        const tabPoint = await win.webContents.executeJavaScript(
          `(()=>{const r=[...$('dock-tabs').querySelectorAll('.dock-tab')].find(tab=>tab.querySelector('.navigation-menu')).getBoundingClientRect();return {x:Math.round(r.left+24),y:Math.round(r.top+r.height/2)}})()`,
        );
        win.webContents.focus();
        win.webContents.sendInputEvent({ type: "mouseMove", ...tabPoint });
        for (const type of ["mouseDown", "mouseUp"])
          win.webContents.sendInputEvent({
            type,
            ...tabPoint,
            button: "right",
            clickCount: 1,
          });
        await new Promise((resolve) => setTimeout(resolve, 300));
        await win.webContents.executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async(check,label)=>{for(let i=0;i<960;i++){if(check())return;await wait(50)}throw Error(label)};
          const assert=(ok,label)=>{if(!ok)throw Error(label)};
          const menu=document.querySelector('#dock-tabs .navigation-menu:popover-open');
          assert(menu&&[...menu.querySelectorAll('button')].some(b=>b.textContent===t('이름 바꾸기')),'a right click closed the side terminal tab menu');
          menu.hidePopover();
          const surface=()=>getComputedStyle(document.documentElement).getPropertyValue('--surface').trim();
          document.querySelector('[data-view="jipsa.view.terminalSize:16"]').click();
          (s=>{s.value='latte';s.dispatchEvent(new Event('change'))})($('settings-theme'));
          await until(()=>dock.term.options.fontSize===16&&dock.term.options.theme.background===surface(),'the side terminal did not follow the view settings');
          document.querySelector('[data-view="jipsa.view.terminalSize:14"]').click();
          (s=>{s.value='clear';s.dispatchEvent(new Event('change'))})($('settings-theme'));
        })()`);
        for (const clickCount of [1, 2])
          for (const type of ["mouseDown", "mouseUp"])
            win.webContents.sendInputEvent({
              type,
              ...tabPoint,
              button: "left",
              clickCount,
            });
        await win.webContents.executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async(check,label)=>{for(let i=0;i<200;i++){if(check())return;await wait(50)}throw Error(label)};
          await until(()=>document.activeElement?.className==='dock-tab-name','a double click on a side terminal tab name did not start renaming it');
        })()`);
        await win.webContents.insertText("가".repeat(132));
        await win.webContents.executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async(check,label)=>{for(let i=0;i<200;i++){if(check())return;await wait(50)}throw Error(label)};
          if(document.activeElement.value.length!==120)throw Error('the side terminal rename box does not stop at the 120 characters a name may have: '+document.activeElement.value.length);
          document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
          await until(()=>!$('dock-tabs').querySelector('.dock-tab-name'),'Escape did not leave the side terminal rename');
        })()`);
        await win.webContents.executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async(check,label)=>{for(let i=0;i<960;i++){if(check())return;await wait(50)}throw Error(label)};
          const stopped=listing.sessions.find(s=>s.runtime!=='running'&&!s.hidden&&document.querySelector('#session-menu-'+s.id));
          await selectSession(stopped.id);
          await until(()=>!$('terminal-closed').hidden,'a stopped conversation does not show the closed panel');
          [...document.querySelector('#session-menu-'+stopped.id).querySelectorAll('button')].find(b=>b.textContent===t('목록에서 숨기기')).click();
          await until(()=>!$('welcome').hidden,'hiding the open conversation does not show the welcome screen');
          if(!$('terminal-closed').hidden)throw Error('the closed panel stays over the welcome screen');
        })()`);
        result.closed_panel_leaves_with_the_conversation = true;
        result.side_tab_menu_real_click = true;
        result.side_terminal_follows_view = true;
        result.side_terminal_per_conversation = true;
        result.plain_terminal = true;
        result.closed_panel_opens = true;
        result.failed_first_launch_copies = true;
        result.failed_start_offers_open = true;
        result.returning_status_says_running = true;
        result.macro_responsive = true;
        result.session_marks = true;
        result.honest_activity_dates = true;
        result.stopped_rows_show_last_use = true;
        result.work_line_shows_last_use = true;
        result.macro_favorites_alias_description = true;
        result.persistent_macro_keyboard = true;
        result.builtin_macro_edit_and_reset = true;
        console.log("PASS", JSON.stringify(result));
        await finish();
      } catch (error) {
        await finish(error);
      }
    });
  });
  require("../dist/apps/desktop/main");
})().catch(finish);
