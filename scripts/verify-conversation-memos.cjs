require("./hidden-windows.cjs");
const { app } = require("electron");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { execFileSync } = require("node:child_process");
const { tmpdir } = require("node:os");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-talk-memos-"));
process.env.JIPSA_DATA_DIR = dataDir;
writeFileSync(join(dataDir, "language.json"), '"ko"');
const timeout = setTimeout(() => app.exit(1), 170000);
const helpers = `
  const wait=async(p,msg)=>{for(let i=0;i<900;i++){if(await p())return;await new Promise(r=>setTimeout(r,30));}throw Error('Timed out: '+msg);};
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  const papers=()=>[...document.querySelectorAll('#conversation-memos .conversation-memo')];
  const paper=(text)=>papers().find(p=>p.textContent.includes(text));
  const saved=async(text)=>(await rpc('memo_list')).notes.find(n=>n.content.includes(text));
  const foot=(text,label)=>[...paper(text).querySelectorAll('.conversation-memo-foot button')].find(b=>b.textContent===label);
`;
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const { Workspace } = require("../dist/packages/application");
  const repo = new SqliteRepository(join(dataDir, "work.db"));
  const space = new Workspace(repo);
  const open = async () =>
    (await space.dispatch("session", { agent: "claude", cwd: dataDir })).session
      .id;
  const here = await open(),
    there = await open();
  repo.close();
  app.once("browser-window-created", (_event, win) => {
    win.webContents.once("did-finish-load", async () => {
      try {
        const js = (code) =>
          win.webContents.executeJavaScript(
            `(async () => {${helpers}${code}})()`,
          );
        await js(`
          await wait(()=>build&&listing.sessions.length===2,'the two conversations load');
          window.confirm=()=>true;
          await selectSession(${JSON.stringify(here)});
          const add=document.querySelector('#conversation-memo');
          await wait(()=>!add.hidden,'the add button shows on a conversation');
          add.click();
          {const blank=document.querySelector('#conversation-memos textarea');
            assert(blank.placeholder==='바깥을 누르면 붙습니다','the new note says a click outside sticks it');
            blank.dispatchEvent(new Event('blur'));
            await wait(()=>!document.querySelector('#conversation-memos textarea'),'clicking outside an empty new note closes it');
            await new Promise(r=>setTimeout(r,300));
            assert(!(await rpc('memo_list')).notes.length&&papers().length===0,'a new note with nothing written does not stick on the conversation');}
          add.click();
          {const dropped=document.querySelector('#conversation-memos textarea');
            dropped.value='쓰다 만 글';
            const asked=[],ask=window.confirm;
            window.confirm=(message)=>asked.push(message)>1;
            dropped.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
            assert(asked.length===1&&dropped.isConnected&&dropped.value==='쓰다 만 글','Escape on a note being written asks first and keeps the text when the person says no');
            dropped.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
            dropped.dispatchEvent(new Event('blur'));
            window.confirm=ask;
            await new Promise(r=>setTimeout(r,300));
            assert(asked.length===2&&!document.querySelector('#conversation-memos textarea')&&!(await rpc('memo_list')).notes.length,'Escape drops the note being written without sticking it once the person agrees');}
          add.click();
          {const shot0=document.createElement('canvas');shot0.width=40;shot0.height=30;const png=await new Promise(r=>shot0.toBlob(r,'image/png'));const draft=document.querySelector('#conversation-memos textarea[placeholder]'),clip2=new DataTransfer();clip2.items.add(new File([png],'new.png',{type:'image/png'}));
            draft.dispatchEvent(new ClipboardEvent('paste',{clipboardData:clip2,bubbles:true,cancelable:true}));
            const gif=new DataTransfer();gif.items.add(new File([new Uint8Array([71,73,70,56,57,97])],'moving.gif',{type:'image/gif'}));
            draft.dispatchEvent(new ClipboardEvent('paste',{clipboardData:gif,bubbles:true,cancelable:true}));
            assert(!$('alert').hidden&&$('alert').textContent.includes('PNG'),'a GIF pasted into a new note says why it is refused');
            await wait(()=>$('alert').hidden,'the refusal fades by itself like the one for a dropped picture');
            draft.value='그림 붙인 새 메모';draft.dispatchEvent(new Event('blur'));
            await wait(async()=>{const n=await saved('그림 붙인 새 메모');return n&&((await rpc('memo_images')).images[n.id]||[]).length===1},'a picture pasted into a new note before it sticks is kept on that note');
            await rpc('memo_delete',{id:(await saved('그림 붙인 새 메모')).id});
            await wait(async()=>!Object.values((await rpc('memo_images')).images).flat().length&&!paper('그림 붙인 새 메모'),'the test note and its picture are gone');}
          add.click();
          const field=document.querySelector('#conversation-memos textarea');
          assert(document.activeElement===field,'a new note starts with the cursor in it');
          field.value='봐야 하는 PR https://example.com/pr/412 입니다.';
          field.dispatchEvent(new Event('blur'));
          await wait(()=>paper('봐야 하는 PR'),'the note sticks on the conversation');
          const note=await saved('봐야 하는 PR');
          assert(note.session_id===${JSON.stringify(here)}&&note.work_id===null&&note.author==='user','the note belongs to this conversation');
          const first=paper('봐야 하는 PR');
          assert(!first.querySelector('.memo-top,.memo-grip,.memo-open,.memo-done,.memo-card-label'),'a note shows no label row and no pill buttons');
          assert(getComputedStyle(first.querySelector('.conversation-memo-foot')).opacity==='0','the done and delete texts stay hidden until the pointer is on the note');
          const link=first.querySelector('.memo-text a');
          assert(link&&link.textContent==='https://example.com/pr/412','a web address in a note is a link without the full stop after it');
          first.querySelector('.memo-text').click();
          const area=first.querySelector('textarea');
          assert(area&&first.querySelectorAll('.memo-dot').length===5&&first.querySelector('input[type=range]'),'clicking the text opens the text, five colours and opacity');
          assert(!first.querySelector('select'),'a conversation note offers no place to move to');
          first.querySelector('.memo-dot[data-color="sky"]').click();
          await wait(async()=>(await saved('봐야 하는 PR')).color==='sky','the colour is saved');
          const range=first.querySelector('input[type=range]');
          range.value='40';range.dispatchEvent(new Event('input'));
          await wait(()=>Math.abs(Number(getComputedStyle(first).opacity)-0.4)<0.01&&range.nextElementSibling.textContent==='40%','while the opacity slider is held the note itself shows that opacity, with the number beside it: '+getComputedStyle(first).opacity);
          range.dispatchEvent(new Event('change'));
          const shot=document.createElement('canvas');shot.width=40;shot.height=30;const png=await new Promise(r=>shot.toBlob(r,'image/png')),clip=new DataTransfer();clip.items.add(new File([png],'shot.png',{type:'image/png'}));
          first.querySelector('textarea').dispatchEvent(new ClipboardEvent('paste',{clipboardData:clip,bubbles:true,cancelable:true}));
          await wait(async()=>Object.values((await rpc('memo_images')).images).flat().length===1&&first.querySelector('.memo-picture img'),'a picture pasted into a conversation note is kept and shown on it');
          await wait(async()=>(await saved('봐야 하는 PR')).opacity===0.4,'the opacity is saved for this note');
          area.value='봐야 하는 PR https://example.com/pr/412 입니다. 고침';
          area.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));
          await wait(()=>paper('고침')&&!paper('고침').querySelector('textarea'),'the edited text is kept and the note closes');
          assert(paper('고침').style.getPropertyValue('--memo-opacity')==='0.4'&&paper('고침').dataset.color==='sky','the note keeps its own colour and opacity');
          {const open=()=>papers().find(p=>p.querySelector('textarea'))?.querySelector('textarea'),stored=(await saved('고침')).content;
            paper('고침').querySelector('.memo-text').click();
            const undone=open();
            undone.value='버릴 글';
            const {note:beside}=await rpc('memo_save',{content:'편집 중에 AI가 붙인 메모',session_id:selected});
            await refreshMemos();
            await wait(()=>paper('편집 중에 AI가 붙인 메모'),'a note stuck on the conversation while another note is being edited shows without waiting for the editor to close');
            assert(undone.isConnected&&undone.value==='버릴 글','and the note being edited is not redrawn');
            await rpc('memo_save',{id:beside.id,version:beside.version,content:'편집 중에 AI가 고친 메모'});
            await refreshMemos();
            await wait(()=>paper('편집 중에 AI가 고친 메모'),'a note changed while another note is being edited shows its new text');
            assert(undone.isConnected&&undone.value==='버릴 글','and the note being edited is still not redrawn');
            await rpc('memo_delete',{id:beside.id});
            undone.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
            await wait(()=>papers().length===1&&paper(stored)&&!paper(stored).querySelector('textarea'),'Escape closes the editor of a stuck note and puts its stored text back');
            assert((await saved('고침')).content===stored,'and saves nothing');
            paper('고침').querySelector('.memo-text').click();
            const typed=open(),mine=await saved('고침');
            typed.value='사람이 치던 글';
            await rpc('memo_save',{id:mine.id,version:mine.version,content:stored+' 그사이 고침'});
            await refreshMemos();
            typed.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));
            await wait(()=>/^(그 사이 메모가 바뀌어 저장하지 못했습니다|The note changed meanwhile)/.test($('alert').textContent),'saving over a note changed meanwhile is refused with what to do next: '+$('alert').textContent);
            await wait(()=>open()?.value===stored+' 그사이 고침\\n\\n사람이 치던 글','a refused save shows the text changed meanwhile with the typed text kept after it: '+open()?.value);
            open().value=stored;
            open().dispatchEvent(new FocusEvent('focusout',{bubbles:true}));
            await wait(async()=>(await saved('고침')).content===stored&&paper(stored)&&!paper(stored).querySelector('textarea'),'saving again from the latest note works');}
          const moving=paper('고침'),band=moving.querySelector('.conversation-memo-band'),from=moving.getBoundingClientRect();
          const at=(type,x,y)=>new PointerEvent(type,{bubbles:true,button:0,clientX:x,clientY:y});
          band.dispatchEvent(at('pointerdown',from.left+30,from.top+6));
          dispatchEvent(at('pointermove',from.left-170,from.top+206));
          assert(!document.querySelector('#conversation-memos [style*=dashed]')&&papers().length===1,'dragging shows no placeholder');
          dispatchEvent(at('pointerup',from.left-170,from.top+206));
          await wait(async()=>{const n=await saved('고침');return n.card_x>0&&n.card_x<1&&n.card_y>0&&n.card_y<1;},'the dragged spot is saved');
          await wait(()=>paper('고침')?.classList.contains('placed'),'the note is drawn at its spot');
          const to=paper('고침').getBoundingClientRect();
          assert(Math.abs(to.left-(from.left-200))<3&&Math.abs(to.top-(from.top+200))<3,'the note stays where it was dropped');
          for(const [side,dx,dy] of [['e',120,0],['s',0,90],['nw',-40,-30],['se',30,20]]){
            const was=paper('고침').getBoundingClientRect(),grip=paper('고침').querySelector('.conversation-memo-grip[data-side="'+side+'"]'),hold=grip.getBoundingClientRect(),x=hold.left+hold.width/2,y=hold.top+hold.height/2;
            assert(hold.width>=14&&hold.height>=14,'every edge and corner has a grab zone at least 14px wide: '+side+' '+hold.width+'x'+hold.height);
            assert(document.elementFromPoint(x,y)===grip,'the pointer reaches the middle of the zone: '+side+' '+document.elementFromPoint(x,y)?.className);
            grip.dispatchEvent(at('pointerdown',x,y));
            dispatchEvent(at('pointermove',x+dx,y+dy));
            dispatchEvent(at('pointerup',x+dx,y+dy));
            await wait(()=>{const now=paper('고침')?.getBoundingClientRect();return now&&Math.abs(now.width-(was.width+Math.abs(dx)))<3&&(!dy||Math.abs(now.height-(was.height+Math.abs(dy)))<3)&&(side!=='nw'||(Math.abs(now.right-was.right)<3&&Math.abs(now.bottom-was.bottom)<3));},'dragging the '+side+' zone resizes the note from that side');
          }
          const sized=paper('고침').getBoundingClientRect();
          await wait(async()=>{const n=await saved('고침');return Math.abs(n.width-sized.width)<3&&Math.abs(n.height-sized.height)<3;},'the size is saved for this note');
          const resized=await saved('고침');
          await rpc('memo_save',{id:resized.id,version:resized.version,content:'**고침 목록**\\n\\n| 티켓 | 할 일 |\\n|---|---|\\n| [PROJ-1](https://example.com/1) | 고침 |\\n\\n- 하나'});
          await refreshMemos();
          await wait(()=>paper('고침 목록')?.querySelector('table'),'a note written as Markdown is drawn as a table');
          const listed=paper('고침 목록');
          assert(listed.querySelector('th').textContent==='티켓'&&listed.querySelectorAll('td').length===2&&listed.querySelector('td a').textContent==='PROJ-1'&&listed.querySelector('strong').textContent==='고침 목록'&&listed.querySelector('li').textContent==='하나'&&!listed.textContent.includes('|'),'the note draws the columns, link, bold text and list its writer chose: '+listed.querySelector('.memo-text').innerHTML.slice(0,200));
          assert(Math.abs(listed.getBoundingClientRect().width-sized.width)<3,'and keeps its size');
          const bounds=()=>$('conversation-memos').getBoundingClientRect(),inside=p=>{const r=p.getBoundingClientRect(),a=bounds();return r.top>=a.top-1&&r.bottom<=a.bottom+1;};
          await rpc('memo_save',{content:'**긴 목록**\\n\\n'+Array.from({length:60},(_,i)=>'- '+(i+1)+'번 줄').join('\\n'),session_id:selected});
          await rpc('memo_save',{content:'**넓은 표**\\n\\n| 기능 | 다음 할 일 | PR |\\n|---|---|---|\\n| 메모 묶음 이름 | backend push 뒤 site merge | [svc #1](https://example.com/1) · [gw #2](https://example.com/2) |',session_id:selected});
          await refreshMemos();
          await wait(()=>paper('긴 목록')&&paper('넓은 표')?.querySelector('table'),'a long note and a table note are drawn');
          {const area=$('conversation-memos');area.style.right=(area.getBoundingClientRect().width-300)+'px';await new Promise(r=>setTimeout(r,100));
          const a=area.getBoundingClientRect(),out=papers().filter(p=>p.getBoundingClientRect().left<a.left-1||p.getBoundingClientRect().right>a.right+1).map(p=>p.textContent.slice(0,12));area.style.right='';
          if(out.length)throw Error('in a narrow conversation every note fits its width: '+out);}
          const long=()=>paper('긴 목록'),body=()=>long().querySelector('.memo-text');
          assert(papers().every(inside),'no note reaches outside the conversation area, however long');
          assert(body().scrollHeight>body().clientHeight+20,'the long note scrolls inside itself');
          const wide=paper('넓은 표').getBoundingClientRect();
          assert(wide.width>240&&wide.width<=481&&paper('넓은 표').querySelector('td').getBoundingClientRect().height<40,'a note with a table widens so a cell stays on one line: '+Math.round(wide.width));
          const sheet=long();
          body().click();
          await wait(()=>sheet.querySelector('textarea'),'the long note opens for editing');
          const editor=sheet.querySelector('textarea');
          editor.setSelectionRange(editor.value.length,editor.value.length);editor.focus();
          await new Promise(r=>setTimeout(r,300));
          assert($('conversation-memos').scrollTop===0&&papers().every(inside),'editing a long note leaves every note in place');
          assert(inside(sheet.querySelector('.conversation-memo-foot'))&&editor.scrollHeight>editor.clientHeight+20,'while editing, the text scrolls and the buttons under it stay inside the note');
          editor.value='편집 중에 쓴 글';
          const editing=sheet.getBoundingClientRect(),edge=sheet.querySelector('.conversation-memo-grip[data-side="w"]').getBoundingClientRect(),ex=edge.left+edge.width/2,ey=edge.top+edge.height/2;
          sheet.querySelector('.conversation-memo-grip[data-side="w"]').dispatchEvent(at('pointerdown',ex,ey));
          dispatchEvent(at('pointermove',ex-90,ey));
          dispatchEvent(at('pointerup',ex-90,ey));
          await wait(()=>Math.abs(sheet.getBoundingClientRect().width-(editing.width+90))<3,'an edge can be dragged while the note is being edited');
          const kept=sheet.querySelector('textarea');
          assert(sheet.isConnected&&kept&&kept.value==='편집 중에 쓴 글'&&document.activeElement===kept,'resizing keeps the text being typed and the cursor in it');
          kept.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));
          await wait(async()=>{const n=await saved('편집 중에 쓴 글');return n&&Math.abs(n.width-(editing.width+90))<3;},'the text and the size from the edit are both saved');
          for(const text of ['편집 중에 쓴 글','넓은 표'])await rpc('memo_delete',{id:(await saved(text)).id});
          await refreshMemos();
          await wait(()=>!paper('넓은 표')&&!paper('편집 중에 쓴 글'),'the two extra notes are gone');
        `);
        const cdp = win.webContents.debugger;
        cdp.attach("1.3");
        await cdp.sendCommand("Emulation.setFocusEmulationEnabled", {
          enabled: true,
        });
        const edge = await js(
          `const g=paper('고침 목록').querySelector('.conversation-memo-grip[data-side="e"]').getBoundingClientRect();return {x:g.x+g.width/2,y:g.y+g.height/2};`,
        );
        for (const [type, clickCount] of [
          ["mouseMoved", 0],
          ["mousePressed", 1],
          ["mouseReleased", 1],
          ["mousePressed", 2],
          ["mouseReleased", 2],
        ])
          await cdp.sendCommand("Input.dispatchMouseEvent", {
            type,
            ...edge,
            button: type === "mouseMoved" ? "none" : "left",
            clickCount,
          });
        await js(
          `await wait(async()=>{const n=await saved('고침 목록');return n.width===null&&n.height===null;},'a real double click on an edge puts the note back to its usual size');`,
        );
        execFileSync(
          process.execPath,
          [
            join(__dirname, "../dist/apps/cli/index.js"),
            join(dataDir, "work.db"),
            "",
            "memo",
            "add",
            "AI가 붙인 목록",
            "--to",
            "conversation",
          ],
          {
            env: {
              ...process.env,
              ELECTRON_RUN_AS_NODE: "1",
              JIPSA_SESSION: here,
            },
          },
        );
        execFileSync(
          process.execPath,
          [
            join(__dirname, "../dist/apps/cli/index.js"),
            join(dataDir, "work.db"),
            "",
            "macro",
            "add",
            "AI가 넣은 매크로",
            "--instruction",
            "Say hello.",
          ],
          {
            env: {
              ...process.env,
              ELECTRON_RUN_AS_NODE: "1",
              JIPSA_SESSION: here,
            },
          },
        );
        await js(
          `await wait(()=>[...document.querySelectorAll('[data-macro-key]')].some(k=>k.textContent.includes('AI가 넣은 매크로')),'a macro the AI adds with jipsa macro shows on the macro row without a restart');`,
        );
        execFileSync(
          process.execPath,
          [
            join(__dirname, "../dist/apps/cli/index.js"),
            join(dataDir, "work.db"),
            "",
            "memo",
            "add",
            "시간을 적어 주세요",
            "--column",
            "티켓:text",
            "--column",
            "시간:input",
            "--row",
            "PROJ-1|h",
            "--row",
            "PROJ-2|h",
          ],
          {
            env: {
              ...process.env,
              ELECTRON_RUN_AS_NODE: "1",
              JIPSA_SESSION: here,
            },
          },
        );
        await js(`
          await refreshMemos();
          await wait(()=>paper('시간을 적어')?.querySelectorAll('.daily-input').length===2,'a memo the AI writes with a table shows the table with an input box per row');
          const table=()=>paper('시간을 적어'),box=()=>table().querySelectorAll('.daily-input')[1];
          assert(table().getBoundingClientRect().width>300,'a memo with a table is wider than a plain one');
          assert(table().querySelector('.daily-pass').disabled,'nothing to pass on before the person types');
          box().focus();
          {const idle=(await rpc('memo_save',{content:'커서만 둔 사이 AI가 붙인 메모',session_id:selected})).note;
            await refreshMemos();await wait(()=>paper('커서만 둔 사이 AI가 붙인 메모'),'a cursor resting in an answer box with nothing typed does not hold back a change the AI made');
            assert(!$('conversation-memo').hidden,'the memo button stays while the cursor rests in an answer box');
            await rpc('memo_delete',{id:idle.id});await refreshMemos();await wait(()=>!paper('커서만 둔 사이 AI가 붙인 메모'),'the idle test memo is removed');}
          box().focus();box().value='1.5';
          const other=(await rpc('memo_save',{content:'입력 중에 AI가 붙인 메모',session_id:selected})).note;
          const currentTable=await saved('시간을 적어');
          await rpc('memo_save',{id:currentTable.id,version:currentTable.version,content:currentTable.content,list:{...currentTable.list,rows:[...currentTable.list.rows].reverse()}});
          await refreshMemos();await new Promise(r=>setTimeout(r,300));
          assert(box().value==='1.5'&&document.activeElement===box(),'another memo arriving while the person types keeps the box and what is in it');
          box().dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
          await wait(()=>paper('입력 중에 AI가 붙인 메모'),'the memo that arrived shows once the person pressed Enter');
          await rpc('memo_delete',{id:other.id});
          await wait(()=>table().querySelector('.daily-input')?.hasAttribute('data-saved')&&!table().querySelector('.daily-pass').disabled,'Enter saves what the person typed and pass on becomes available');
          const after=(await saved('시간을 적어')).list;
          assert(after.entered[1]?.value==='1.5'&&!after.entered[2]&&after.rows[0][0]===currentTable.list.rows[1][0],'the typed answer moved with the ticket when the AI reordered the memo');
          {const pass=()=>table().querySelector('.daily-pass');
            box().focus();box().value='이건 다른';box().dispatchEvent(new Event('input',{bubbles:true}));
            assert(!pass().disabled&&/2$/.test(pass().textContent),'what the person typed counts for pass on before Enter: '+pass().textContent);
            assert(!pass().dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true})),'pressing pass on does not take the focus away first');
            const realRpc=window.rpc,held=[];window.rpc=(action,data)=>{if(action.startsWith('memo_'))return realRpc(action,data);held.push(action);return Promise.reject(Error('held for the check'))};
            pass().click();
            await wait(async()=>(await saved('시간을 적어')).list.entered[2]?.value==='이건 다른'&&held.length,'pass on saves a value typed without Enter before it passes on');
            window.rpc=realRpc;$('alert').hidden=true;
            const check=table().querySelector('.daily-check');
            box().focus();box().value='2';box().dispatchEvent(new Event('input',{bubbles:true}));check.focus();
            await wait(async()=>(await saved('시간을 적어')).list.entered[2]?.value==='2','leaving the box saves what was typed without Enter');
            await refreshMemos();
            assert(check.isConnected&&document.activeElement===check,'the next control keeps focus while the memo table saves');
            check.click();}
          await wait(async()=>(await saved('시간을 적어')).list.done[1],'checking a row is kept on the memo');
          box().focus();box().value='unsaved';
          const latest=await saved('시간을 적어');
          await rpc('memo_save',{id:latest.id,version:latest.version,content:latest.content,list:{...latest.list,rows:[latest.list.rows[0]]}});
          await refreshMemos();
          box().dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
          await wait(()=>document.getElementById('alert').textContent.includes('표가 바뀌어'),'a removed row reports a conflict');
          assert(document.activeElement===box()&&box().value==='unsaved'&&!box().readOnly,'a conflicting edit is still available to copy');
          box().dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
          await refreshMemos();
          await wait(()=>table()?.querySelectorAll('.daily-input').length===1,'Escape leaves the draft and shows the new table');
          assert((await saved('시간을 적어')).list.entered[1].value==='1.5','the conflict did not overwrite another answer');
          table().querySelector('.conversation-memo-foot button:last-child').click();
          await wait(()=>!paper('시간을 적어'),'the table memo can be removed');
          {const long=(await rpc('memo_save',{content:'긴 표',session_id:selected,list:{columns:[{name:'일',type:'text'},{name:'시간',type:'input'}],rows:Array.from({length:30},(_,i)=>['일 '+(i+1),'h']),show:null,doc:null}})).note;
            await refreshMemos();await wait(()=>paper('긴 표')?.querySelectorAll('.daily-input').length===30,'a long table memo shows');
            const sheet=paper('긴 표'),list=sheet.querySelector('.daily-list').getBoundingClientRect(),pass=sheet.querySelector('.daily-pass').getBoundingClientRect(),room=document.getElementById('conversation-memos').getBoundingClientRect();
            const shown=sheet.querySelector('.daily-list');assert(shown.scrollHeight>shown.clientHeight&&pass.bottom<=room.bottom+1&&pass.top>=list.top&&pass.bottom<=list.bottom+1,'a long table scrolls inside the memo and pass on stays in view: room '+room.bottom+' pass '+pass.bottom+' list '+list.bottom+' scroll '+shown.scrollHeight+'/'+shown.clientHeight);
            await rpc('memo_delete',{id:long.id});await wait(()=>!paper('긴 표'),'the long table memo can be removed');}
          {const common=await import('./common.js'),shown=common.listing.sessions.find(s=>s.id===selected),was=shown.runtime;shown.runtime='running';
            const m=(await rpc('memo_save',{content:'묻기 표',session_id:selected,list:{columns:[{name:'항목',type:'text'},{name:'제안',type:'text'},{name:'상태',type:'state'},{name:'답',type:'input'}],rows:[['첫 줄','그대로','','h'],['둘째 줄','닫기','ok:끝','h']],show:null,doc:null}})).note;
            await refreshMemos();await wait(()=>paper('묻기 표')?.querySelector('.conversation-memo-band .ask-open'),'a table memo has one ask button on its top band');
            shown.runtime=was;
            assert(!paper('묻기 표').querySelector('.daily-row .ask-open, .daily-ask'),'rows carry no ask buttons of their own');
            const {rowQuestion}=await import('./report-list.js'),list=(await rpc('memo_list')).notes.find(n=>n.id===m.id).list;
            const question=rowQuestion("메모 '묻기 표'",list,list.rows[1]);
            assert(question.includes("메모 '묻기 표'")&&question.endsWith('둘째 줄 · 닫기 · 끝'),'the question names the memo and carries that row as shown, without the input hint or the state mark: '+question);
            const menu=()=>paper('묻기 표').querySelector('.ask-menu'),open=()=>paper('묻기 표').querySelector('.ask-open');
            open().click();
            assert(menu().matches(':popover-open')&&menu().querySelectorAll('.ask-row').length===2&&menu().querySelector('.ask-all')&&menu().querySelector('.ask-send').disabled,'the menu offers the whole table and each row, with nothing picked yet');
            {const pr=paper('묻기 표').getBoundingClientRect(),mr=menu().getBoundingClientRect(),room=pr.left>=mr.width+16||innerWidth-pr.right>=mr.width+16;assert(!room||mr.right<=pr.left||mr.left>=pr.right,'the menu opens beside the post-it so the table stays visible: menu '+Math.round(mr.left)+'-'+Math.round(mr.right)+' post-it '+Math.round(pr.left)+'-'+Math.round(pr.right));}
            assert([...menu().querySelectorAll('.ask-row span')].map(n=>n.textContent).join('|')==='첫 줄|둘째 줄','each menu row shows only the row name; the question still carries the whole row');
            menu().querySelectorAll('.ask-row')[1].dispatchEvent(new PointerEvent('pointerenter'));
            assert(paper('묻기 표').querySelector('.daily-row[data-row="2"]').classList.contains('ask-lit')&&!paper('묻기 표').querySelector('.daily-row[data-row="1"]').classList.contains('ask-lit'),'pointing at a menu row lights the same row in the table');
            menu().querySelectorAll('.ask-row')[1].dispatchEvent(new PointerEvent('pointerleave'));
            assert(!paper('묻기 표').querySelector('.ask-lit'),'leaving the menu row unlights it');
            paper('묻기 표').querySelector('.daily-row[data-row="1"]').dispatchEvent(new PointerEvent('pointerenter'));
            assert(menu().querySelectorAll('.ask-row')[0].classList.contains('ask-lit'),'pointing at a table row lights the same row in the menu');
            paper('묻기 표').querySelector('.daily-row[data-row="1"]').dispatchEvent(new PointerEvent('pointerleave'));
            assert(!paper('묻기 표').querySelector('.ask-lit'),'leaving the table row unlights both');
            menu().querySelectorAll('.ask-row input')[1].click();
            assert(!menu().querySelector('.ask-send').disabled&&menu().querySelector('.ask-send').textContent.includes('1')&&open().textContent.includes('· 1'),'picking a row counts it on the send button and on the ask button');
            {const area=$('conversation-memos'),rows=()=>[...paper('묻기 표').querySelectorAll('.daily-row[data-row]')],head=()=>paper('묻기 표').querySelector('.daily-columns').offsetHeight;
            assert(head()&&getComputedStyle(rows()[1]).borderTopWidth==='1px','a table memo with room keeps its columns and draws a line between rows');
            area.style.right=(area.getBoundingClientRect().width-263)+'px';await new Promise(r=>setTimeout(r,100));
            const first=rows()[0].firstElementChild,box=rows()[0].querySelector('.daily-input').getBoundingClientRect(),named=rows()[0].querySelector('[data-type=input]').getBoundingClientRect();
            if(head()||first.offsetWidth<rows()[0].offsetWidth-1||getComputedStyle(rows()[1].children[1],'::before').content!=='"제안"'||named.height>box.height+8||getComputedStyle(rows()[1]).borderTopWidth!=='1px')throw Error('a table memo without room gives the first column the whole line and names the rest below it: '+[head(),first.offsetWidth,rows()[0].offsetWidth,named.height,box.height]);
            const passes=[...document.querySelectorAll('#conversation-memos .daily-pass')],tall=passes.filter(b=>b.scrollHeight>b.clientHeight+1||b.getBoundingClientRect().height>32).map(b=>b.textContent);area.style.right='';
            if(!passes.length||tall.length)throw Error('in a narrow conversation the pass button stays on one line: '+tall);}
            menu().hidePopover();
            {const now=(await rpc('memo_list')).notes.find(n=>n.id===m.id);await rpc('memo_save',{id:m.id,version:now.version,content:'묻기 표 ',list:now.list});}
            await refreshMemos();await wait(()=>paper('묻기 표')?.dataset.version!==String(m.version),'the memo is drawn again after a change');
            assert(open().textContent.includes('· 1'),'the pick is still counted after the memo is drawn again');
            open().click();
            assert([...menu().querySelectorAll('.ask-row input')].map(b=>b.checked).join()==='false,true','the picked row stays picked after the memo is drawn again');
            const realRpc=window.rpc,held=[];window.rpc=(action,data)=>{if(action!=='launch')return realRpc(action,data);held.push(data.session);return Promise.reject(Error('held for the check'))};
            menu().querySelectorAll('.ask-only')[1].click();
            await wait(()=>held.length===1,'asking about one row opens the conversation the memo belongs to');
            assert(!menu().matches(':popover-open'),'sending closes the menu');
            window.rpc=realRpc;$('alert').hidden=true;
            assert(held[0]===selected,'the question goes to the conversation the memo belongs to');
            assert(open().textContent.includes('· 1'),'sending keeps the picks for the next question');
            {const plain=(await rpc('memo_save',{content:'글만 있는 메모',session_id:selected})).note;shown.runtime='running';
              await refreshMemos();await wait(()=>paper('글만 있는 메모')?.querySelector('.conversation-memo-band .ask-open'),'a memo without a table also has the ask button');shown.runtime=was;
              assert(!paper('글만 있는 메모').querySelector('.ask-menu')&&paper('글만 있는 메모').querySelector('.ask-open').textContent==='묻기','a memo without a table asks right away, with no menu');
              const sent=[];window.rpc=(action,data)=>{if(action!=='launch')return realRpc(action,data);sent.push(data.session);return Promise.reject(Error('held for the check'))};
              paper('글만 있는 메모').querySelector('.ask-open').click();
              await wait(()=>sent.length===1,'asking about a memo without a table opens its conversation');
              window.rpc=realRpc;$('alert').hidden=true;
              await rpc('memo_delete',{id:plain.id});}
            await rpc('memo_delete',{id:m.id});await wait(()=>!paper('묻기 표'),'the ask test memo is removed');}
        `);
        await js(`
          await refreshMemos();
          await wait(()=>paper('AI가 붙인 목록'),'a note the AI adds with jipsa memo shows on the conversation');
          assert(paper('AI가 붙인 목록').querySelector('.conversation-memo-foot small').textContent.startsWith('AI'),'the note says the AI wrote it');
          const fold=()=>document.querySelector('.conversation-memo-fold');
          assert(fold().textContent==='메모 2 ⌃','the fold button counts the notes');
          fold().click();
          assert(!papers().length&&fold().textContent==='메모 2 ⌄','folding hides the notes and keeps the count');
          fold().click();
          assert(papers().length===2,'unfolding shows them again');
          const ai=await saved('AI가 붙인 목록'), fraction=0.3;
          await rpc('memo_save',{id:ai.id,version:ai.version,content:ai.content,card_x:fraction,card_y:fraction});
          await refreshMemos();
          await wait(()=>paper('AI가 붙인 목록')?.classList.contains('placed'),'the AI note is placed over the other');
          const z=t=>Number(paper(t).style.zIndex),act=(t,l)=>[...paper(t).querySelectorAll('.conversation-memo-band button')].find(b=>b.textContent===l);
          assert([...paper('고침 목록').querySelectorAll('.conversation-memo-band button:not(.ask-open)')].map(b=>b.textContent).join('·')==='앞으로·뒤로·접기','each note offers front, back and fold');
          act('고침 목록','앞으로').click();
          assert(z('고침 목록')>z('AI가 붙인 목록'),'앞으로 puts the note over the others');
          act('고침 목록','뒤로').click();
          assert(z('고침 목록')<z('AI가 붙인 목록'),'뒤로 puts it under them');
          const pressed=paper('고침 목록'),layer=document.getElementById('conversation-memos'),shrink=60;
          const left=()=>paper('AI가 붙인 목록').getBoundingClientRect().left,beforeResize=left();
          pressed.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));
          layer.style.right=shrink+'px';
          await new Promise(r=>setTimeout(r,400));
          assert(pressed.isConnected&&z('고침 목록')>z('AI가 붙인 목록'),'pressing a note brings it to the front without redrawing it under the pointer, including when the pane resizes');
          assert(Math.abs(beforeResize-left()-shrink*fraction)<2,'placed notes follow the size of the pane');
          layer.style.right='';
          paper('AI가 붙인 목록').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));
          assert(z('AI가 붙인 목록')>z('고침 목록'),'pressing the other note next puts that one in front');
          act('AI가 붙인 목록','접기').click();
          assert(papers().length===1&&!paper('AI가 붙인 목록')&&fold().textContent==='메모 2 · 접힘 1 ⌄','접기 puts that one note into the fold button: '+fold().textContent);
          localStorage.setItem('jipsa.view.conversationMemoFold','off');
          await new Promise(r=>setTimeout(r,400));
          assert(fold(),'the fold button stays while a note is inside it, even when the setting hides it');
          localStorage.setItem('jipsa.view.conversationMemoFold','on');
          fold().click();
          assert(papers().length===2&&fold().textContent==='메모 2 ⌃','pressing the fold button brings the folded note back');
          const area=document.querySelector('#terminal-area'),menu=()=>document.querySelector('.navigation-menu:popover-open');
          area.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:400,clientY:300}));
          await wait(()=>menu(),'a right-click on the conversation opens a menu');
          assert(menu().textContent==='메모 접기 버튼 숨기기','the menu offers to hide the fold button');
          menu().querySelector('button').click();
          await wait(()=>!fold()&&papers().length===2,'the fold button goes away and the notes stay');
          area.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:400,clientY:300}));
          await wait(()=>menu()?.textContent==='메모 접기 버튼 보이기','the menu offers to bring the fold button back');
          menu().hidePopover();
          area.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:innerWidth-4,clientY:innerHeight-4}));
          await wait(()=>menu(),'a right-click at the bottom-right corner opens the menu');
          {const r=menu().getBoundingClientRect();assert(r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,'the menu opens inside the window: '+JSON.stringify([r.left,r.top,r.right,r.bottom,innerWidth,innerHeight]));}
          menu().querySelector('button').click();
          await wait(()=>fold(),'the fold button comes back');
          await selectSession(${JSON.stringify(there)});
          await wait(()=>!papers().length&&!fold(),'another conversation shows none of these notes');
          await selectSession(${JSON.stringify(here)});
          await wait(()=>papers().length===2,'coming back shows the notes again');
          foot('AI가 붙인 목록','처리 완료').click();
          await wait(async()=>(await saved('AI가 붙인 목록')).status==='done'&&!paper('AI가 붙인 목록'),'done takes the note off the conversation and keeps it');
          document.querySelector('#open-memos').click();
          await wait(()=>document.querySelector('#memos-dialog').open,'the notepad opens');
          const tab=(key)=>document.querySelector('#memos-dialog [data-filter="'+key+'"]');
          assert(tab('all').textContent==='전체 0'&&tab('conversation').textContent==='대화 2','conversation notes are counted only in their own tab');
          assert(!document.querySelector('#memos-dialog .memo-tabs-hint'),'the drag hint text is gone');
          tab('conversation').click();
          await wait(()=>document.querySelectorAll('#memos-dialog .memo-note').length===2,'the conversation tab lists the notes');
          assert(document.querySelectorAll('#memos-dialog .memo-group').length===1&&!document.querySelector('#memos-dialog .memo-group[data-group]'),'they are grouped by conversation and the group is no drop place');
          assert(!document.querySelector('#memos-dialog .memo-note .memo-grip'),'a note stuck on a conversation has no grip to drag it elsewhere');
          document.querySelector('#memos-dialog .memo-close').click();
          const again=(await rpc('memo_save',{content:'다시 볼 메모',session_id:selected,remind_on:'2026-12-10'})).note;
          await refreshMemos();
          const reminder=()=>document.querySelector('#reminders-list [data-memo="'+again.id+'"] .reminder-open');
          await wait(()=>reminder(),'a conversation note with a date shows in the reminders');
          reminder().click();
          await wait(()=>document.querySelector('#memos-dialog').open&&tab('conversation').getAttribute('aria-selected')==='true'&&document.querySelector('#memos-dialog .memo-note.memo-selected')?.dataset.note===again.id,'the reminder of a conversation note opens the notepad on the conversation tab with that note picked');
          document.querySelector('#memos-dialog .memo-close').click();
          await rpc('memo_delete',{id:again.id});
          await refreshMemos();
          await wait(()=>!paper('다시 볼 메모'),'the note with a date is gone');
          foot('고침','지우기').click();
          await wait(async()=>!(await saved('고침'))&&!paper('고침'),'delete removes the note');
          localStorage.setItem('jipsa.view.conversationMemos','off');
          await wait(()=>document.querySelector('#conversation-memo').hidden,'turning the setting off hides the add button');
        `);
        console.log(
          JSON.stringify({
            result: "pass",
            dataDir,
            scenarios: [
              "a note is added from the top row and sticks on that conversation only",
              "a note shows text only, with done and delete appearing on hover",
              "a web address in a note is a link",
              "clicking the text edits text, colour and this note's opacity",
              "dragging the top of a note moves it and the spot is kept",
              "a note the AI adds with jipsa memo --to conversation shows up",
              "a note the AI writes with a table shows it wider, and the person types into it and checks rows",
              "the fold button folds and counts, and a right-click hides or shows it",
              "front, back and a press reorder overlapping notes, and fold puts one note into the fold button",
              "done takes a note off the conversation, delete removes it",
              "the notepad lists conversation notes in their own tab, with no grip to drag them elsewhere",
              "Escape drops a note being written after asking, a real double click on an edge puts a note back to its usual size, and the reminder of a conversation note opens the notepad on that note",
              "Escape puts back the stored text of a note being edited, a note stuck or changed meanwhile shows without redrawing the one being edited, and a refused save shows the text changed meanwhile with the typed text kept after it",
              "the setting turns the feature off",
            ],
          }),
        );
        clearTimeout(timeout);
        if (!process.argv.includes("--keep-open")) app.quit();
      } catch (error) {
        console.error(error);
        clearTimeout(timeout);
        app.exit(1);
      }
    });
  });
  require("../dist/apps/desktop/main");
})().catch((error) => {
  console.error(error);
  app.exit(1);
});
