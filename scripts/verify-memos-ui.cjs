require("./hidden-windows.cjs");
const { app, dialog } = require("electron");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { execFileSync } = require("node:child_process");
const { tmpdir } = require("node:os");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-memos-ui-"));
process.env.JIPSA_DATA_DIR = dataDir;
const timeout = setTimeout(() => app.exit(1), 170000);
app.once("browser-window-created", (_event, win) => {
  win.webContents.once("did-finish-load", async () => {
    try {
      const kept = dialog.showMessageBoxSync,
        titles = [];
      dialog.showMessageBoxSync = (_window, options) => {
        titles.push(options.title);
        return 0;
      };
      const yes = await win.webContents.executeJavaScript(
        "confirm('이 메모를 지울까요?')",
      );
      dialog.showMessageBoxSync = kept;
      if (yes !== true || titles.join() !== "Jipsa")
        throw Error(
          "A confirm in the app is not a Jipsa-titled dialog: " + titles,
        );
      await win.webContents.executeJavaScript(`(async () => {
        const wait=async(p)=>{for(let i=0;i<900;i++){if(await p())return;await new Promise(r=>setTimeout(r,30));}throw Error('Timed out');};
        const click=(label)=>{const b=[...document.querySelectorAll('#memos-dialog button')].find(b=>label.includes(b.textContent));if(!b)throw Error('Missing button '+label);b.click();};
        const notes=()=>document.querySelectorAll('.memo-note');
        await wait(()=>build);
        document.querySelector('#open-memos').click();
        await wait(()=>document.querySelector('#memos-dialog').open);
        const value='UI note <script>window.noteUnsafe=true</script>\\nKeep the current scroll position.';
        click(['＋ 메모','+ Note']);
        await wait(()=>document.querySelector('#new-memo-content'));
        document.querySelector('#new-memo-content').value=value;
        click(['붙이기','Stick']);
        await wait(()=>notes().length===1);
        if(window.noteUnsafe||document.querySelector('.memo-note script'))throw Error('Unsafe note rendering');
        if([...document.querySelector('.memo-note .memo-text').children].map(n=>n.textContent).join('\\n')!==value)throw Error('Note changed');
        const plain=(field)=>{const s=getComputedStyle(field);return s.borderRadius==='0px'&&s.boxShadow==='none'&&s.marginTop==='0px'&&s.backgroundColor==='rgba(0, 0, 0, 0)';};
        document.querySelector('.memo-note .memo-name').click();
        const nameField=document.querySelector('.memo-note input.memo-field');
        if(!nameField||!plain(nameField))throw Error('Editing a note name changed how the paper looks');
        nameField.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
        document.querySelector('.memo-note p').click();
        const area=document.querySelector('.memo-note textarea');
        if(!plain(area))throw Error('Editing a note text changed how the paper looks');
        area.value=value+' Updated';area.dispatchEvent(new Event('blur'));
        await wait(()=>document.querySelector('.memo-note p')?.textContent.endsWith('Updated'));
        document.querySelector('#memos-dialog .memo-close').click();
        document.querySelector('#open-memos').click();
        await wait(()=>document.querySelector('#memos-dialog').open&&notes().length);
        if(notes().length!==1)throw Error('Lost or duplicated note');
        if(!document.querySelector('.memo-note p').textContent.endsWith('Updated'))throw Error('Edit did not persist');
        {const kept=navigator.clipboard.writeText,copies=[];navigator.clipboard.writeText=async(text)=>{copies.push(text)};
          try{
            document.querySelector('.memo-note .memo-link-copy').click();
            await wait(()=>copies.length===1&&!document.querySelector('#alert').hidden);
            const id=document.querySelector('.memo-note').dataset.note;
            if(!copies[0].endsWith('(jipsa://memo/'+id+')')||!/^(메모|Notes?) "UI note/.test(copies[0]))throw Error('The memo link copy is wrong: '+copies[0]);
            if(Number(getComputedStyle(document.querySelector('#alert')).zIndex)<=Number(getComputedStyle(document.querySelector('#memos-dialog')).zIndex))throw Error('The copied notice hides behind the notepad');
            document.querySelector('#alert').hidden=true;
            document.querySelector('#memos-dialog .memo-close').click();
            openLink('jipsa://memo/'+id);
            await wait(()=>document.querySelector('#memos-dialog').open&&document.querySelector('.memo-note.memo-selected')?.dataset.note===id);
            document.querySelector('.memo-note').click();
          }finally{navigator.clipboard.writeText=kept;}}
        const stateFilter=(value)=>document.querySelector('#memos-dialog [data-filter="'+value+'"]').click();
        stateFilter('open');await wait(()=>document.querySelector('#memos-dialog [data-filter="open"]').getAttribute('aria-selected')==='true');
        click(['처리 완료','Done']);
        await wait(()=>notes().length===0);
        stateFilter('done');
        await wait(()=>notes().length===1);
        click(['아카이브','Archive']);await wait(()=>notes().length===0);
        stateFilter('archived');
        await wait(()=>notes().length===1);
        click(['복원','Restore']);await wait(()=>notes().length===0);
        stateFilter('done');await wait(()=>notes().length===1);click(['처리 완료됨','Done ✓']);await wait(()=>notes().length===0);
        stateFilter('open');
        await wait(()=>document.querySelector('.memo-note p')?.textContent.endsWith('Updated'));
        const list=await rpc('list');
        if(list.sessions.length||list.works.length)throw Error('Notes changed Work/session state');
        const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
        const saved=async(content)=>(await rpc('memo_list')).notes.find(n=>n.content===content);
        const work=(await rpc('create_work',{title:'메모 업무',brief:'b',references:[]})).work;
        const story=(await rpc('task_add',{work_id:work.id,title:'메모 스토리',criteria:'c',kind:'story'})).task.number;
        const card=(await rpc('task_add',{work_id:work.id,title:'메모 카드 '+'가'.repeat(110),criteria:'c',story})).task.number;
        await refresh();await openWorkBoard(work.id);document.querySelector('#task-view [data-view="board"]').click();await refreshTaskBoard();
        document.querySelector('#memos-dialog .memo-close').click();
        document.querySelector('#work-memos').click();
        await wait(()=>document.querySelector('#memos-dialog').open);
        click(['＋ 메모','+ Note']);
        await wait(()=>document.querySelector('#new-memo-content'));
        document.querySelector('#new-memo-name').value='이름 있는 메모';
        document.querySelector('#new-memo-content').value='카드에 붙일 메모';
        document.querySelector('#new-memo-content').dispatchEvent(new Event('input',{bubbles:true}));
        document.querySelector('#memos-dialog [data-filter="all"]').click();
        await wait(()=>document.querySelector('#memos-dialog [data-filter="all"]').getAttribute('aria-selected')==='true'&&document.querySelector('#new-memo-content'));
        assert(document.querySelector('#new-memo-content').value==='카드에 붙일 메모'&&document.querySelector('#new-memo-name').value==='이름 있는 메모','pressing a tab emptied the note being written');
        document.querySelector('.memo-compose .memo-dot[data-color="sky"]').click();
        document.querySelector('#new-memo-target').value='task:'+work.id+':'+card;
        click(['붙이기','Stick']);
        await wait(async()=>{const n=await saved('카드에 붙일 메모');return n&&n.name==='이름 있는 메모'&&n.color==='sky'&&n.work_id===work.id&&n.task===card;});
        await wait(()=>document.querySelector('.task-card[data-task="'+card+'"] .memo-badge')?.textContent==='1');
        assert(document.querySelector('#work-memos').textContent.endsWith('1'),'the Work header counts its notes');
        await wait(()=>['전체 2','All 2'].includes(document.querySelector('#memos-dialog [data-filter="all"]')?.textContent));
        const path=[...document.querySelectorAll('.memo-path')].find(b=>b.textContent.includes('#'+card+' '));
        assert(path&&path.textContent.includes('#'+story+' ›'),'a stuck note shows the Story and card it is on');
        {const groups=document.querySelector('#memos-dialog .memo-groups');assert(groups.scrollWidth<=groups.clientWidth,'a long card title in a note path pushes the notepad sideways: '+groups.scrollWidth+' > '+groups.clientWidth);}
        path.click();
        await wait(()=>$('task-dialog').open&&$('task-dialog-title').textContent.startsWith('#'+card+' '));
        const onCard=$('task-dialog').querySelector('.memo-on-card .memo-card-note');
        assert(onCard&&onCard.textContent.includes('카드에 붙일 메모'),'the card window shows the note stuck to it');
        {const x=$('task-dialog').querySelector('.paper-close button'),at=x.getBoundingClientRect(),note=onCard.getBoundingClientRect();
          if(document.elementFromPoint(at.left+at.width/2,at.top+at.height/2)!==x)throw Error('a note on the card covers the close button');
          if(note.top<at.bottom&&note.right>at.left&&note.left<at.right)throw Error('a note on the card starts under the close button: '+note.top+' < '+at.bottom);}
        onCard.click();const cardArea=onCard.querySelector('textarea');cardArea.value='카드에서 고친 메모 https://example.com/t/7';cardArea.dispatchEvent(new Event('blur'));
        await wait(async()=>!!(await saved('카드에서 고친 메모 https://example.com/t/7')));
        await wait(()=>onCard.querySelector('.memo-text')?.textContent==='카드에서 고친 메모 https://example.com/t/7');
        {const link=onCard.querySelector('.memo-text a');
          assert(link&&link.textContent==='https://example.com/t/7','a web address in a note on the card is a link');
          link.onclick=null;link.click();
          assert(!onCard.querySelector('textarea'),'clicking the link in a card note does not open the note for editing');}
        const grip=onCard.querySelector('.memo-grip'),g=grip.getBoundingClientRect(),from=onCard.getBoundingClientRect();
        grip.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:g.x+4,clientY:g.y+4}));
        dispatchEvent(new PointerEvent('pointermove',{clientX:g.x-240,clientY:g.y+140}));
        dispatchEvent(new PointerEvent('pointerup',{clientX:g.x-240,clientY:g.y+140}));
        await wait(async()=>{const n=await saved('카드에서 고친 메모 https://example.com/t/7');return Number.isFinite(n.card_x)&&Number.isFinite(n.card_y);});
        const position=await saved('카드에서 고친 메모 https://example.com/t/7');
        assert(position.card_x>0&&position.card_x<=1&&position.card_y>=0&&position.card_y<=1,'a card and a conversation both save drag positions as fractions');
        assert(onCard.classList.contains('placed')&&onCard.parentElement.classList.contains('paper-layout')&&Math.abs(onCard.getBoundingClientRect().left-(from.left-240))<8,'a card note dragged by its grip stays where it was dropped');
        const layout=onCard.parentElement;
        layout.style.width='90%';
        const spot=onCard.getBoundingClientRect(),cardBox=layout.getBoundingClientRect();
        assert(Math.abs(spot.left-cardBox.left-position.card_x*(layout.clientWidth-onCard.offsetWidth))<6,'a dragged memo follows a narrower card');
        layout.style.width='';
        openSettings();
        const range=$('settings-memo-opacity');range.value='60';range.dispatchEvent(new Event('input'));
        $('settings-dialog').close();
        onCard.dispatchEvent(new PointerEvent('pointerleave'));
        assert(getComputedStyle(onCard).opacity==='0.6'&&localStorage.getItem('jipsa.view.memoOpacity')==='60','the opacity bar sets how see-through notes on cards are');
        range.value='100';range.dispatchEvent(new Event('input'));
        $('task-dialog').querySelector('.paper-memo-add').click();
        const draft=$('task-dialog').querySelector('.memo-on-card textarea');
        draft.value='카드 창에서 쓴 메모';draft.dispatchEvent(new Event('blur'));
        await wait(async()=>{const n=await saved('카드 창에서 쓴 메모');return n&&n.work_id===work.id&&n.task===card&&n.author==='user';});
        await wait(()=>[...$('task-dialog').querySelectorAll('.memo-card-note')].some(n=>n.textContent.includes('카드 창에서 쓴 메모')));
        const added=await saved('카드 창에서 쓴 메모');
        const before=Object.values((await rpc('memo_images')).images).flat().length,cardShot=document.createElement('canvas');cardShot.width=40;cardShot.height=30;
        const cardClip=new DataTransfer();cardClip.items.add(new File([await new Promise(r=>cardShot.toBlob(r,'image/png'))],'shot.png',{type:'image/png'}));
        const written=[...$('task-dialog').querySelectorAll('.memo-card-note')].find(n=>n.textContent.includes('카드 창에서 쓴 메모'));
        written.dispatchEvent(new ClipboardEvent('paste',{clipboardData:cardClip,bubbles:true,cancelable:true}));
        await wait(async()=>Object.values((await rpc('memo_images')).images).flat().length===before+1&&written.querySelector('.memo-picture img'),'a picture pasted on a note in the card window is kept and shown on it');
        await rpc('memo_image_remove',{id:added.id,file:(await rpc('memo_images')).images[added.id][0]});
        await rpc('memo_state',{id:added.id,version:added.version,archived:true});
        onCard.click();
        const cardPlace=onCard.querySelector('.memo-target select');
        assert(cardPlace&&cardPlace.value==='task:'+work.id+':'+card,'an opened card note shows where it is stuck');
        cardPlace.value='';cardPlace.dispatchEvent(new Event('change'));
        await wait(async()=>{const n=await saved('카드에서 고친 메모 https://example.com/t/7');return n.work_id===null&&n.task===null;});
        await wait(()=>!onCard.isConnected);
        await new Promise(resolve=>{$('task-dialog').addEventListener('close',resolve,{once:true});$('task-dialog').close();});
        document.querySelector('#open-memos').click();
        await wait(()=>document.querySelector('#memos-dialog').open&&[...notes()].some(n=>n.textContent.includes('카드에서 고친 메모 https://example.com/t/7')));
        const paper=()=>[...notes()].find(n=>n.textContent.includes('카드에서 고친 메모 https://example.com/t/7'));
        paper().click();
        await wait(()=>paper()?.classList.contains('memo-selected')&&paper().querySelector('.memo-handle[data-corner="se"]'));
        let old=paper();const width=paper().offsetWidth,height=paper().offsetHeight,se=paper().querySelector('.memo-handle[data-corner="se"]').getBoundingClientRect();
        paper().querySelector('.memo-handle[data-corner="se"]').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:se.x+6,clientY:se.y+6}));
        dispatchEvent(new PointerEvent('pointermove',{clientX:se.x+46,clientY:se.y+36}));
        dispatchEvent(new PointerEvent('pointerup',{clientX:se.x+46,clientY:se.y+36}));
        await wait(async()=>{const n=await saved('카드에서 고친 메모 https://example.com/t/7');return n.width===width+40&&n.height===height+30;});
        await wait(()=>paper()&&paper()!==old&&paper().querySelector('.memo-rotate'));
        old=paper();const box=paper().getBoundingClientRect();
        paper().querySelector('.memo-rotate').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:box.x+box.width/2,clientY:box.y-20}));
        dispatchEvent(new PointerEvent('pointermove',{clientX:box.x+box.width,clientY:box.y-40}));
        dispatchEvent(new PointerEvent('pointerup',{clientX:box.x+box.width,clientY:box.y-40}));
        await wait(async()=>(await saved('카드에서 고친 메모 https://example.com/t/7')).rotation!==0);
        await wait(()=>paper()&&paper()!==old&&paper().querySelector('.memo-rotate'));
        old=paper();paper().querySelector('.memo-rotate').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));
        await wait(async()=>(await saved('카드에서 고친 메모 https://example.com/t/7')).rotation===0);
        await wait(()=>paper()&&paper()!==old&&paper().querySelector('.memo-handle'));
        old=paper();paper().querySelector('.memo-handle').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));
        await wait(async()=>(await saved('카드에서 고친 메모 https://example.com/t/7')).width===null);
        await wait(()=>paper()&&paper()!==old&&!paper().style.width);
        {const link=paper().querySelector('.memo-text a');
          assert(link&&link.textContent==='https://example.com/t/7','a web address in a note on the memo pad is a link');
          link.onclick=null;link.click();
          assert(!paper().querySelector('textarea'),'clicking the link on the memo pad does not open the note for editing');}
        const loose=()=>[...notes()].find(n=>n.textContent.includes('Updated'));
        const drag=async(from,to)=>{const a=from.getBoundingClientRect();from.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:a.x+3,clientY:a.y+3}));dispatchEvent(new PointerEvent('pointermove',{clientX:to.x,clientY:to.y}));dispatchEvent(new PointerEvent('pointerup',{clientX:to.x,clientY:to.y}));};
        await wait(()=>paper()&&loose());
        const target=paper().getBoundingClientRect();
        await drag(loose().querySelector('.memo-grip'),{x:target.x+8,y:target.y+target.height/2});
        await wait(async()=>{const ids=(await rpc('memo_list')).notes.map(n=>n.content);return ids.indexOf(value+' Updated')<ids.indexOf('카드에서 고친 메모 https://example.com/t/7');});
        const byChange=(ns)=>ns.every((n,i)=>!i||ns[i-1].updated_at>=n.updated_at);
        assert(!byChange((await rpc('memo_list')).notes),'dragging put an older note first');
        click(['다시 정렬','Re-sort']);
        await wait(async()=>byChange((await rpc('memo_list')).notes));
        await wait(()=>loose());
        const head=document.querySelector('.task-lane[data-story="'+story+'"] > .task-lane-head').getBoundingClientRect();
        await drag(loose().querySelector('.memo-grip'),{x:head.x+30,y:head.y+head.height/2});
        await wait(async()=>{const n=await saved(value+' Updated');return n.work_id===work.id&&n.task===story;});
        await wait(()=>document.querySelector('.task-lane[data-story="'+story+'"] .memo-stuck')?.textContent==='UI note <script>window.noteUnsafe=true</script>');
        document.querySelector('#memos-dialog .memo-close').click();
        const stuck=document.querySelector('.task-lane[data-story="'+story+'"] .memo-stuck');
        stuck.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:5,clientY:5}));
        dispatchEvent(new PointerEvent('pointerup',{clientX:5,clientY:5}));
        stuck.click();
        await wait(()=>document.querySelector('#memos-dialog').open&&document.querySelector('.memo-note.memo-selected')?.textContent.includes('Updated'));
        await wait(()=>paper());
        const menu=paper().querySelector('.memo-menu');
        paper().querySelector('.memo-more').click();
        await wait(()=>menu.matches(':popover-open'));
        assert(!document.querySelector('#memos-dialog .dialog-error'),'the note menu opens without an error');
        [...menu.querySelectorAll('button')].find(b=>['대화에 보내기','Send to a conversation'].includes(b.textContent)).click();
        assert(menu.querySelector('select')&&[...menu.querySelectorAll('button')].some(b=>['복사','Copy'].includes(b.textContent)),'send to a conversation offers a picker and copies when the Work has no conversation');
        menu.querySelector('select').click();
        await new Promise(r=>setTimeout(r,300));
        assert(menu.isConnected&&menu.matches(':popover-open'),'picking a conversation keeps the note menu open');
        await wait(()=>paper());
        const copied=[],writeText=navigator.clipboard.writeText;navigator.clipboard.writeText=async text=>{copied.push(text)};
        try {
          [...paper().querySelectorAll('.memo-menu button')].find(b=>['복사','Copy'].includes(b.textContent)).click();
          await wait(()=>copied[0]==='카드에서 고친 메모 https://example.com/t/7');
        } finally {navigator.clipboard.writeText=writeText;}
      })()`);
      execFileSync(
        process.execPath,
        [
          join(__dirname, "../dist/apps/cli/index.js"),
          join(dataDir, "work.db"),
          "",
          "memo",
          "add",
          "AI가 jipsa memo로 붙인 메모",
        ],
        { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } },
      );
      await win.webContents.executeJavaScript(`(async () => {
        const wait=async(p)=>{for(let i=0;i<900;i++){if(await p())return;await new Promise(r=>setTimeout(r,30));}throw Error('Timed out: the memo the AI added is not in the notepad');};
        document.querySelector('#memos-dialog .memo-close').click();
        document.querySelector('#open-memos').click();
        await wait(()=>document.querySelector('#memos-dialog').open&&[...document.querySelectorAll('.memo-note')].some(n=>n.textContent.includes('AI가 jipsa memo로 붙인 메모')));
      })()`);
      const memoCli = (...words) =>
        JSON.parse(
          execFileSync(
            process.execPath,
            [
              join(__dirname, "../dist/apps/cli/index.js"),
              join(dataDir, "work.db"),
              "",
              "memo",
              ...words,
            ],
            {
              env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
              encoding: "utf8",
            },
          ),
        );
      const outside = memoCli("add", "AI가 열린 메모장 밖에서 붙인 메모").id;
      const followStep = (code) =>
        win.webContents.executeJavaScript(`(async () => {
        const wait=async(p,label)=>{for(let i=0;i<300;i++){if(await p())return;await new Promise(r=>setTimeout(r,30));}throw Error('Timed out: '+label);};
        const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
        const paper=()=>document.querySelector('#memos-dialog [data-note="${outside}"]');
        ${code}
      })()`);
      await followStep(`
        await wait(()=>paper(),'a memo the AI adds while the notepad is open shows in it without reopening');
        document.querySelector('#memos-dialog .memo-groups').scrollTop=40;
      `);
      memoCli("edit", outside, "AI가 밖에서 고친 메모");
      await followStep(`
        await wait(()=>paper().textContent.includes('AI가 밖에서 고친 메모'),'a memo the AI edits while the notepad is open shows its new text');
        assert(document.querySelector('#memos-dialog .memo-groups').scrollTop===40,'following an outside change keeps the scroll position');
        paper().querySelector('.memo-text').click();
        paper().querySelector('.memo-field').value='AI가 밖에서 고친 메모 사람이 덧붙인 글';
      `);
      memoCli("edit", outside, "AI가 다시 고친 메모");
      await followStep(`
        const field=paper().querySelector('.memo-field');
        await refreshMemos();
        assert(field.isConnected&&document.activeElement===field&&field.value==='AI가 밖에서 고친 메모 사람이 덧붙인 글','the notepad is not redrawn under a memo being typed in');
        field.dispatchEvent(new FocusEvent('blur'));
        await wait(()=>document.querySelector('#memos-dialog .dialog-error'),'saving over a memo the AI changed meanwhile is refused with the reason');
        assert(/^(그 사이 메모가 바뀌어 저장하지 못했습니다|The note changed meanwhile)/.test(document.querySelector('#memos-dialog .dialog-error').textContent),'the refusal tells the person what to do, not to reload: '+document.querySelector('#memos-dialog .dialog-error').textContent);
        assert(paper().querySelector('.memo-field')?.value==='AI가 다시 고친 메모\\n\\n사람이 덧붙인 글','a refused save shows the AI text in the box with what the person added kept after it: '+paper().querySelector('.memo-field')?.value);
        paper().querySelector('.memo-field').dispatchEvent(new FocusEvent('blur'));
        await wait(async()=>(await rpc('memo_list')).notes.find(n=>n.id==='${outside}')?.content==='AI가 다시 고친 메모\\n\\n사람이 덧붙인 글','saving again keeps both the AI text and the typed text');
        paper().querySelector('.memo-grip').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:10,clientY:10}));
      `);
      memoCli("done", outside);
      await followStep(`
        const held=paper();
        await refreshMemos();
        assert(held.isConnected&&held.querySelector('.memo-done').getAttribute('aria-pressed')==='false','the notepad is not redrawn while a memo is held by its grip');
        dispatchEvent(new PointerEvent('pointerup',{clientX:10,clientY:10}));
        await wait(()=>paper().querySelector('.memo-done').getAttribute('aria-pressed')==='true','a memo the AI finishes while the notepad is open shows as done once the grip is let go');
      `);
      memoCli("delete", outside);
      await followStep(`
        await wait(()=>!paper(),'a memo the AI deletes leaves the open notepad');
        [...document.querySelectorAll('#memos-dialog button')].find(b=>['＋ 메모','+ Note'].includes(b.textContent)).click();
        await wait(()=>document.activeElement?.id==='new-memo-content','the new memo form');
        document.activeElement.blur();
      `);
      const beside = memoCli("add", "새 메모를 쓰는 동안 AI가 붙인 메모").id;
      await followStep(`
        const draft=document.querySelector('#new-memo-content'),added=()=>document.querySelector('#memos-dialog [data-note="${beside}"]');
        await refreshMemos();
        await new Promise(r=>setTimeout(r,50));
        assert(draft.isConnected&&document.activeElement!==draft&&!added(),'the notepad is not redrawn while a new memo is being written, so the cursor is not pulled back into its form');
        document.querySelector('.memo-compose .memo-more').click();
        await wait(()=>added(),'and it shows what changed once the form is closed');
      `);
      memoCli("delete", beside);
      await followStep(`
        await wait(()=>!document.querySelector('#memos-dialog [data-note="${beside}"]'),'the memo added meanwhile is deleted again');
      `);
      const pictureStep = (code) =>
        win.webContents.executeJavaScript(`(async () => {
        const wait=async(p,label)=>{for(let i=0;i<900;i++){if(await p())return;await new Promise(r=>setTimeout(r,30));}throw Error('Timed out: '+label);};
        const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
        const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;const pen=canvas.getContext('2d');pen.fillStyle='#2f6f5e';pen.fillRect(0,0,320,180);pen.fillStyle='#fff';pen.font='24px sans-serif';pen.fillText('screenshot',90,98);const png=await new Promise(r=>canvas.toBlob(r,'image/png'));
        const paste=(target)=>{const data=new DataTransfer();data.items.add(new File([png],'shot.png',{type:'image/png'}));target.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));};
        const paper=()=>[...document.querySelectorAll('#memos-dialog .memo-note')].find(n=>n.textContent.includes('그림 붙인 메모'));
        const shown=()=>[...(paper()?.querySelectorAll('.memo-picture img')??[])].filter(i=>i.src.startsWith('data:image/png'));
        ${code}
      })()`);
      await pictureStep(`
        [...document.querySelectorAll('#memos-dialog button')].find(b=>['＋ 메모','+ Note'].includes(b.textContent)).click();
        await wait(()=>document.querySelector('#new-memo-content'),'the new memo form');
        document.querySelector('#new-memo-content').value='그림 붙인 메모';
        paste(document.querySelector('#new-memo-content'));
        await wait(()=>document.querySelector('.memo-compose .memo-picture img')?.naturalWidth===320,'a picture pasted into a new memo shows in the form');
        const refused=[],turn=()=>new Promise(r=>{const pipe=new MessageChannel();pipe.port1.onmessage=r;pipe.port2.postMessage(0);});
        addEventListener('unhandledrejection',event=>refused.push(String(event.reason)));
        const stick=[...document.querySelectorAll('.memo-compose button')].find(b=>['붙이기','Stick'].includes(b.textContent));
        for(;stick.isConnected;await turn())stick.click();
        await wait(()=>shown().length===1,'a saved memo shows the picture pasted while writing it');
        assert(!refused.length&&[...document.querySelectorAll('#memos-dialog .memo-note')].filter(n=>n.textContent.includes('그림 붙인 메모')).length===1,'pressing 붙이기 again before the form closes makes one memo and no error: '+refused);
        paste(paper());
        await wait(()=>shown().length===2,'a picture pasted onto a memo is added to it');
      `);
      writeFileSync(
        join(dataDir, "memo-pictures.png"),
        (await win.webContents.capturePage()).toPNG(),
      );
      await pictureStep(`
        paper().querySelector('.memo-picture-remove').click();
        await wait(()=>shown().length===1&&paper().querySelectorAll('.memo-picture').length===1,'removing a picture leaves the other');
        const menu=paper().querySelector('.memo-menu');
        paper().querySelector('.memo-more').click();
        await wait(()=>menu.matches(':popover-open'),'the memo menu');
        [...menu.querySelectorAll('button')].find(b=>['대화에 보내기','Send to a conversation'].includes(b.textContent)).click();
        assert(menu.querySelector('.memo-send-pictures input')?.checked,'sending a memo with a picture offers to send the picture too, on by default');
        window.confirm=()=>true;
        [...menu.querySelectorAll('button')].find(b=>['지우기','Delete'].includes(b.textContent)).click();
        await wait(()=>!paper(),'a deleted memo leaves the notepad');
        assert(Object.values((await rpc('memo_images')).images).flat().length===0,'deleting a memo removes its picture files');
      `);
      await pictureStep(`
        const gif=Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'),c=>c.charCodeAt(0));
        const pasteAs=(type)=>{const data=new DataTransfer();data.items.add(new File([gif],'moving.gif',{type}));document.querySelector('#new-memo-content').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));};
        const frames=()=>document.querySelectorAll('.memo-compose .memo-picture').length;
        const named=()=>[...document.querySelectorAll('#memos-dialog .memo-note')].filter(n=>n.textContent.includes('움직이는 그림 메모'));
        [...document.querySelectorAll('#memos-dialog button')].find(b=>['＋ 메모','+ Note'].includes(b.textContent)).click();
        await wait(()=>document.querySelector('#new-memo-content'),'the new memo form');
        document.querySelector('#new-memo-content').value='움직이는 그림 메모';
        pasteAs('image/gif');
        await new Promise(r=>setTimeout(r,300));
        assert(frames()===0,'a GIF pasted into a new memo is not taken into the form');
        assert(document.querySelector('#memos-dialog .dialog-error')?.textContent,'a GIF pasted into a new memo shows why it was refused');
        document.querySelector('#memos-dialog .dialog-error').remove();
        pasteAs('image/png');
        await wait(()=>frames()===1,'a file that only claims to be PNG is taken into the form');
        [...document.querySelectorAll('.memo-compose button')].find(b=>['붙이기','Stick'].includes(b.textContent)).click();
        await wait(()=>document.querySelector('#memos-dialog .dialog-error')&&!document.querySelector('.memo-compose')&&named().length===1,'a picture the app refuses shows an error, and the memo is saved once with the form closed');
        assert(Object.values((await rpc('memo_images')).images).flat().length===0,'the refused picture is not kept');
        document.querySelector('#memos-dialog .dialog-error').remove();
      `);
      const step = (code) =>
        win.webContents.executeJavaScript(`(async () => {
        const wait=async(p,label)=>{for(let i=0;i<900;i++){if(await p())return;await new Promise(r=>setTimeout(r,30));}throw Error('Timed out: '+label);};
        const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
        const click=(label)=>[...document.querySelectorAll('#memos-dialog button')].find(b=>label.includes(b.textContent)).click();
        const all=async()=>(await rpc('memo_list')).notes;
        const saved=async(content)=>(await all()).find(n=>n.content===content);
        const typed=()=>document.querySelector('#memos-dialog [data-note="'+window.typedNote+'"]');
        const said=()=>document.querySelector('#memos-dialog [role=status]').textContent;
        ${code}
      })()`);
      await step(`
        click(['＋ 메모','+ Note']);
        await wait(()=>document.querySelector('#new-memo-content'),'the new memo form');
        const count=(await all()).length;
        document.querySelector('#new-memo-content').value='   ';
        click(['붙이기','Stick']);
        await new Promise(r=>setTimeout(r,300));
        assert((await all()).length===count&&document.activeElement===document.querySelector('#new-memo-content'),'a new memo with no text and no picture is not saved, and the form stays');
        document.querySelector('#new-memo-content').value='날짜를 쳐 넣을 메모';
        document.querySelector('#new-memo-content').dispatchEvent(new Event('input',{bubbles:true}));
        document.querySelector('#new-memo-remind').value='0006-02-02';
        click(['붙이기','Stick']);
        await new Promise(r=>setTimeout(r,300));
        assert((await all()).length===count,'a new memo whose date is in the year 6 is not saved');
        document.querySelector('#new-memo-remind').value='';
        document.querySelector('#memos-dialog [data-filter="conversation"]').click();
        await wait(()=>document.querySelector('#memos-dialog [data-filter="conversation"]').getAttribute('aria-selected')==='true','the conversation tab');
        const forms=[...document.querySelectorAll('#memos-dialog .memo-compose textarea')].map(f=>f.value);
        assert(forms.length===1&&forms[0]==='날짜를 쳐 넣을 메모','the note being written is drawn once on the conversation tab and keeps its text: '+JSON.stringify(forms));
        click(['붙이기','Stick']);
        await wait(async()=>!!(await saved('날짜를 쳐 넣을 메모')),'the new memo is saved');
        window.typedNote=(await saved('날짜를 쳐 넣을 메모')).id;
        document.querySelector('#memos-dialog [data-filter="all"]').click();
        await wait(()=>typed(),'the new memo is drawn');
        assert(['저장했습니다.','Saved.'].includes(said()),'the line at the bottom still says the memo was saved after the notepad is drawn again: '+said());
        const hidden=(await all()).find(n=>n.archived);
        document.querySelector('#memos-dialog .memo-close').click();
        openLink('jipsa://memo/'+hidden.id);
        await wait(()=>document.querySelector('#memos-dialog').open&&document.querySelector('.memo-note.memo-selected')?.dataset.note===hidden.id,'the link of an archived memo opens the notepad on the tab that holds it');
        assert(!said(),'the line is empty again when the notepad is opened anew: '+said());
        openLink('jipsa://memo/'+window.typedNote);
        await wait(()=>typed()?.classList.contains('memo-selected')&&typed().parentElement.querySelector('.memo-remind input'),'the new memo is picked, with its date field');
      `);
      const cdp = win.webContents.debugger;
      cdp.attach("1.3");
      await cdp.sendCommand("Emulation.setFocusEmulationEnabled", {
        enabled: true,
      });
      const at = (target, fx = 0.5) =>
        win.webContents.executeJavaScript(
          `(()=>{const e=${target};e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.x+r.width*${fx},y:r.y+r.height/2}})()`,
        );
      const mouse = (type, spot, clickCount) =>
        cdp.sendCommand("Input.dispatchMouseEvent", {
          type,
          ...spot,
          button: type === "mouseMoved" ? "none" : "left",
          clickCount,
        });
      const press = async (target, times, fx) => {
        const spot = await at(target, fx);
        await mouse("mouseMoved", spot, 0);
        for (let count = 1; count <= times; count++) {
          await mouse("mousePressed", spot, count);
          await mouse("mouseReleased", spot, count);
        }
      };
      const typedNote = `document.querySelector('#memos-dialog [data-note="'+window.typedNote+'"]')`,
        dateField = `${typedNote}.parentElement.querySelector('.memo-remind input')`,
        typeDate = async (year, month, day) => {
          await press(dateField, 1, 0.1);
          for (const digit of await win.webContents.executeJavaScript(
            `new Intl.DateTimeFormat(navigator.language).formatToParts(new Date(2026,11,10)).map(p=>(${JSON.stringify({ year, month, day })})[p.type]||'').join('')`,
          )) {
            const key = {
              key: digit,
              windowsVirtualKeyCode: digit.charCodeAt(0),
            };
            await cdp.sendCommand("Input.dispatchKeyEvent", {
              type: "keyDown",
              text: digit,
              ...key,
            });
            await cdp.sendCommand("Input.dispatchKeyEvent", {
              type: "keyUp",
              ...key,
            });
          }
        },
        escape = async () => {
          for (const type of ["rawKeyDown", "keyUp"])
            await cdp.sendCommand("Input.dispatchKeyEvent", {
              type,
              key: "Escape",
              code: "Escape",
              windowsVirtualKeyCode: 27,
            });
        };
      await typeDate("2026", "12", "10");
      await step(`
        await new Promise(r=>setTimeout(r,300));
        assert((await saved('날짜를 쳐 넣을 메모')).remind_on===null&&document.activeElement.type==='date','a date being typed is not saved digit by digit');
        const old=typed();
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
        await wait(async()=>(await saved('날짜를 쳐 넣을 메모')).remind_on==='2026-12-10','Enter saves the whole typed date: '+(await saved('날짜를 쳐 넣을 메모')).remind_on);
        await wait(()=>typed()&&typed()!==old&&typed().querySelector('.memo-handle[data-corner="se"]'),'the picked memo is drawn again');
        const se=typed().querySelector('.memo-handle[data-corner="se"]').getBoundingClientRect(),box=typed().getBoundingClientRect();
        typed().querySelector('.memo-handle[data-corner="se"]').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:se.x+6,clientY:se.y+6}));
        dispatchEvent(new PointerEvent('pointermove',{clientX:se.x+46,clientY:se.y+36}));
        dispatchEvent(new PointerEvent('pointerup',{clientX:se.x+46,clientY:se.y+36}));
        await wait(async()=>(await saved('날짜를 쳐 넣을 메모')).width>0,'the memo is resized');
        await wait(()=>typed()?.style.width&&typed().querySelector('.memo-rotate'),'the resized memo is drawn');
        typed().querySelector('.memo-rotate').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:box.x+box.width/2,clientY:box.y-20}));
        dispatchEvent(new PointerEvent('pointermove',{clientX:box.x+box.width,clientY:box.y-40}));
        dispatchEvent(new PointerEvent('pointerup',{clientX:box.x+box.width,clientY:box.y-40}));
        await wait(async()=>(await saved('날짜를 쳐 넣을 메모')).rotation!==0,'the memo is turned');
        await wait(()=>typed()?.style.rotate&&typed().querySelector('.memo-rotate'),'the turned memo is drawn');
      `);
      await press(`${typedNote}.querySelector('.memo-rotate')`, 2);
      await step(`
        await wait(async()=>(await saved('날짜를 쳐 넣을 메모')).rotation===0,'a real double click on the rotate handle puts the angle back');
        await wait(()=>typed()&&!typed().style.rotate&&typed().querySelector('.memo-handle[data-corner="se"]'),'the straightened memo is drawn');
      `);
      await press(
        `${typedNote}.querySelector('.memo-handle[data-corner="se"]')`,
        2,
      );
      await step(`
        await wait(async()=>(await saved('날짜를 쳐 넣을 메모')).width===null,'a real double click on a corner puts the size back');
        assert(!document.querySelector('#memos-dialog .dialog-error'),'and says nothing about a changed memo: '+document.querySelector('#memos-dialog .dialog-error')?.textContent);
      `);
      const dateKept = `(await saved('날짜를 쳐 넣을 메모')).remind_on==='2026-12-10'&&typed().parentElement.querySelector('.memo-remind input').value==='2026-12-10'`;
      await typeDate("0026", "12", "15");
      await step(`
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
        await new Promise(r=>setTimeout(r,300));
        assert(${dateKept},'a memo date in the year 26 is not saved and the box goes back to the saved date');
      `);
      await typeDate("2031", "03", "03");
      await escape();
      await step(`
        await new Promise(r=>setTimeout(r,300));
        assert(document.querySelector('#memos-dialog').open&&${dateKept},'Escape in the date box of a memo takes the typed date back and keeps the notepad open');
      `);
      await escape();
      await step(`
        await wait(()=>!document.querySelector('#memos-dialog').open,'Escape in an untouched date box closes the notepad');
        openLink('jipsa://memo/'+window.typedNote);
        await wait(()=>typed()?.classList.contains('memo-selected'),'the notepad opens on that memo again');
      `);
      const key = async (name, code, text) => {
          await cdp.sendCommand("Input.dispatchKeyEvent", {
            type: text ? "keyDown" : "rawKeyDown",
            key: name,
            code: name,
            windowsVirtualKeyCode: code,
            text,
          });
          await cdp.sendCommand("Input.dispatchKeyEvent", {
            type: "keyUp",
            key: name,
            code: name,
            windowsVirtualKeyCode: code,
          });
        },
        write = (text) => cdp.sendCommand("Input.insertText", { text });
      await step(
        `await wait(()=>document.querySelector('#memos-dialog').open,'the notepad is shown');`,
      );
      await press(`${typedNote}.querySelector('.memo-more')`, 1);
      await step(`
        await wait(()=>typed().querySelector('.memo-menu').matches(':popover-open'),'the memo menu opens');
      `);
      await escape();
      await step(`
        await new Promise(r=>setTimeout(r,300));
        assert(!document.querySelector('#memos-dialog :popover-open')&&document.querySelector('#memos-dialog').open,'Escape with a memo menu open closes the menu and keeps the notepad open');
      `);
      await press(`document.querySelector('#memos-dialog .memo-add')`, 1);
      await step(
        `await wait(()=>document.activeElement?.id==='new-memo-content','the new memo form');`,
      );
      await write("Esc로 잃으면 안 되는 새 메모 ".repeat(10));
      await press(`document.querySelector('#new-memo-remind')`, 1, 0.1);
      await key("1", 49, "1");
      await key("2", 50, "2");
      await escape();
      await step(`
        await new Promise(r=>setTimeout(r,300));
        const date=document.querySelector('#new-memo-remind');
        assert(document.querySelector('#new-memo-content')?.value.startsWith('Esc로 잃으면')&&date&&!date.value&&!date.validity.badInput,'Escape in the date box of a new memo takes back only the half-typed date: '+document.querySelector('#new-memo-content')?.value.length);
        window.asked=[];window.confirm=(message)=>{asked.push(message);return false};
      `);
      await press(`document.querySelector('#new-memo-content')`, 1);
      await escape();
      await step(`
        await new Promise(r=>setTimeout(r,300));
        assert(asked.length===1&&document.querySelector('#new-memo-content')?.value.startsWith('Esc로 잃으면'),'Escape in a new memo with typed text asks before throwing it away, and keeps it when the person says no: '+asked);
        document.querySelector('.memo-compose button[type=submit]').focus();
      `);
      await key("Enter", 13, "\r");
      await step(`
        await wait(async()=>(await all()).some(n=>n.content.startsWith('Esc로 잃으면')),'the new memo is saved with Enter on 붙이기');
        await wait(()=>!document.querySelector('#new-memo-content'),'the new memo form closes');
        assert(document.querySelector('#memos-dialog').contains(document.activeElement),'after a new memo is stuck with Enter the cursor stays in the notepad: '+document.activeElement.tagName);
      `);
      await escape();
      await step(`
        await wait(()=>!document.querySelector('#memos-dialog').open,'Escape after sticking a new memo closes the notepad');
        const {linkQuotePairs}=await import('./links.js');
        const {memoText}=await import('./memos/index.js');
        for(const [open,close] of linkQuotePairs){
          const host=document.createElement('div'), url='https://example.com/a';
          const content=open+url+close+open+url+close+'뒤';
          memoText(host,content);
          const links=host.querySelectorAll('a');
          assert(host.textContent===content&&links.length===2&&[...links].every(a=>a.textContent===url),'a memo leaves the marks outside both links: '+content);
        }
        const work=(await rpc('list')).works.find(w=>w.title==='메모 업무');
        const content='카드 jipsa://task/2을 보세요. https://example.com/a/b을 뒤 (https://example.com/c) 「https://example.com/d」 https://en.wikipedia.org/wiki/Foo_(bar)에서 끝';
        const {note}=await rpc('memo_save',{content,work_id:work.id});
        openLink('jipsa://memo/'+note.id);
        const paper=()=>document.querySelector('#memos-dialog [data-note="'+note.id+'"]');
        await wait(()=>paper(),'the memo with links');
        assert(paper().querySelector('.memo-text').textContent===content,'a memo with a card link reads as written, without the Work ID: '+paper().querySelector('.memo-text').textContent);
        const links=[...paper().querySelectorAll('.memo-text a')].map(a=>a.textContent).join();
        assert(links==='jipsa://task/2,https://example.com/a/b,https://example.com/c,https://example.com/d,https://en.wikipedia.org/wiki/Foo_(bar)','links in a memo end where the address ends, before a Korean particle or closing mark: '+links);
        paper().querySelector('.memo-text a').click();
        await wait(()=>$('task-dialog').open&&$('task-dialog-title').textContent.startsWith('#2 '),'the card link in a memo of a Work opens that card of the Work');
        await new Promise(resolve=>{$('task-dialog').addEventListener('close',resolve,{once:true});$('task-dialog').close();});
      `);
      const idle = memoCli("add", "커서만 둔 메모").id,
        other = memoCli("add", "AI가 곧 고칠 메모").id;
      await step(`
        document.querySelector('#memos-dialog').open||document.querySelector('#open-memos').click();
        await wait(()=>document.querySelector('#memos-dialog [data-note="${other}"]'),'the two memos the AI added');
        document.querySelector('#memos-dialog [data-note="${idle}"] .memo-text').click();
        assert(document.activeElement.matches('#memos-dialog [data-note="${idle}"] .memo-field'),'the cursor is in the first memo');
      `);
      memoCli("edit", other, "AI가 고친 메모");
      await step(`
        await refreshMemos();
        assert(document.querySelector('#memos-dialog [data-note="${other}"]').textContent.includes('AI가 고친 메모'),'a cursor resting in another memo with nothing typed does not stop the notepad from showing the AI edit');
        assert(document.activeElement.matches('#memos-dialog [data-note="${idle}"] .memo-field'),'and the cursor stays in the memo it was in');
        document.activeElement.blur();
      `);
      await step(`
        const work=(await rpc('list')).works.find(w=>w.title==='메모 업무');
        window.cardNote=(await rpc('memo_save',{content:'카드에서 지울 메모',work_id:work.id,task:2})).note.id;
        openLink('jipsa://memo/'+cardNote);
        await wait(()=>document.querySelector('#memos-dialog [data-note="'+cardNote+'"]'),'the memo on the card in the notepad');
        document.querySelector('#memos-dialog [data-note="'+cardNote+'"]').closest('.memo-item').querySelector('.memo-path').click();
        await wait(()=>$('task-dialog').open&&$('task-dialog').querySelector('[data-memo="'+cardNote+'"]'),'the card window with the memo');
      `);
      const onCard = `$('task-dialog').querySelector('[data-memo="'+cardNote+'"]')`,
        cardRow = `[...$('task-dialog').querySelectorAll('.memo-card-tools button')].map(b=>b.dataset.color||b.textContent).join('|')`,
        cardField = `$('task-dialog').querySelector('.memo-card-note textarea')`;
      await press(`${onCard}.querySelector('.memo-text')`, 1);
      await step(`
        await wait(()=>document.activeElement===${cardField}&&['yellow|pink|sky|green|purple|지우기','yellow|pink|sky|green|purple|Delete'].includes(${cardRow}),'while a card note is edited its colours and 지우기 show under the text: '+${cardRow});
        ${cardField}.value='색 바꾼 카드 메모';
      `);
      writeFileSync(
        join(dataDir, "card-note-tools.png"),
        Buffer.from(
          (await cdp.sendCommand("Page.captureScreenshot")).data,
          "base64",
        ),
      );
      await press(`${onCard}.querySelector('[data-color="green"]')`, 1);
      await step(`
        await wait(async()=>(await all()).some(n=>n.id===cardNote&&n.color==='green'),'a colour picked while a card note is edited is saved');
        assert(document.activeElement===${cardField}&&${cardField}.value==='색 바꾼 카드 메모'&&${onCard}.dataset.color==='green','picking a colour keeps the card note open with what was typed');
        window.confirm=()=>true;
      `);
      await press(
        `[...${onCard}.querySelectorAll('.memo-card-tools button')].at(-1)`,
        1,
      );
      await step(`
        await wait(async()=>!${onCard}&&!(await all()).some(n=>n.id===cardNote),'지우기 under a card note being edited deletes it');
      `);
      await press(`$('task-dialog').querySelector('.paper-memo-add')`, 1);
      await step(`
        await wait(()=>document.activeElement===${cardField}&&['yellow|pink|sky|green|purple|취소','yellow|pink|sky|green|purple|Cancel'].includes(${cardRow}),'a new card note shows 취소 instead of 지우기: '+${cardRow});
      `);
      await write("버릴 카드 메모");
      await press(
        `$('task-dialog').querySelector('.memo-card-tools [data-color="pink"]')`,
        1,
      );
      await step(`
        assert(document.activeElement===${cardField}&&${cardField}.closest('.memo-card-note').dataset.color==='pink','a new card note takes the picked colour while it is written');
        window.asked=[];window.confirm=(message)=>{asked.push(message);return true};
      `);
      await press(
        `[...$('task-dialog').querySelectorAll('.memo-card-tools button')].at(-1)`,
        1,
      );
      await step(`
        await wait(()=>!${cardField},'취소 drops the new card note');
        await new Promise(r=>setTimeout(r,300));
        assert(asked.length===1&&!(await all()).some(n=>n.content==='버릴 카드 메모'),'취소 asks like Escape before dropping typed text, and saves nothing');
      `);
      await press(`$('task-dialog').querySelector('.paper-memo-add')`, 1);
      await step(
        `await wait(()=>document.activeElement===${cardField},'another new card note');`,
      );
      await write("하늘색 카드 메모");
      await press(
        `$('task-dialog').querySelector('.memo-card-tools [data-color="sky"]')`,
        1,
      );
      await step(`
        document.activeElement.blur();
        await wait(async()=>(await saved('하늘색 카드 메모'))?.color==='sky','a new card note is saved in the colour picked while writing it');
        $('task-dialog').querySelector('.paper-memo-add').click();
        const back=$('task-dialog').querySelector('.memo-card-note textarea');
        back.value='돌아온 카드 메모';back.blur();back.focus();
        await wait(async()=>!back.isConnected&&(await saved('돌아온 카드 메모')),'a new card note whose field gets the focus back is saved');
        await new Promise(r=>setTimeout(r,500));
        assert((await all()).filter(n=>n.content==='돌아온 카드 메모').length===1&&document.querySelector('#alert').hidden,'and saved once: '+(await all()).filter(n=>n.content==='돌아온 카드 메모').length);
        const edited=[...$('task-dialog').querySelectorAll('.memo-card-note')].find(n=>n.textContent.includes('돌아온 카드 메모'));
        edited.querySelector('.memo-text').click();
        const again=edited.querySelector('textarea');
        again.value='돌아와서 고친 카드 메모';again.blur();again.focus();
        await wait(async()=>!!(await saved('돌아와서 고친 카드 메모')),'an edited card note whose field gets the focus back is saved');
        await new Promise(r=>setTimeout(r,500));
        if(again.isConnected){again.value='또 고친 카드 메모';again.blur();await new Promise(r=>setTimeout(r,500));}
        assert(document.querySelector('#alert').hidden,'and the next blur raises no conflict: '+document.querySelector('#alert').textContent);
        await new Promise(resolve=>{$('task-dialog').addEventListener('close',resolve,{once:true});$('task-dialog').close();});
      `);
      await step(`
        const due=(await rpc('memo_save',{content:'다시 볼 리마인더',remind_on:'2026-12-10'})).note;
        const seen=(await rpc('memo_save',{content:'다 본 리마인더',remind_on:'2026-12-11'})).note;
        await rpc('memo_state',{id:seen.id,version:seen.version,status:'done'});
        if(document.querySelector('#memos-dialog').open)document.querySelector('#memos-dialog').close();
        document.querySelector('#open-memos').click();
        await wait(()=>document.querySelector('#memos-dialog').open&&document.querySelector('#reminders-list [data-memo="'+due.id+'"]'),'the notepad opens again with the open reminder on the left');
        document.querySelector('#memos-dialog [data-filter="remind"]').click();
        await wait(()=>document.querySelector('#memos-dialog [data-filter="remind"]').getAttribute('aria-selected')==='true','the reminder tab');
        const inTab=(id)=>!!document.querySelector('#memos-dialog .memo-note[data-note="'+id+'"]'),onLeft=(id)=>!!document.querySelector('#reminders-list [data-memo="'+id+'"]');
        assert(inTab(due.id)&&inTab(seen.id)&&onLeft(due.id)&&!onLeft(seen.id),'a ticked memo with a date stays in the reminder tab of the notepad but leaves the reminders on the left');
        document.querySelector('#memos-dialog [data-filter="all"]').click();
      `);
      writeFileSync(
        join(dataDir, "memos.png"),
        (await win.webContents.capturePage()).toPNG(),
      );
      console.log(
        JSON.stringify({
          result: "pass",
          dataDir,
          scenarios: [
            "a confirm is a native dialog titled Jipsa",
            "save through real UI and SQLite",
            "edit and reopen",
            "literal text rendering",
            "Work/session unchanged",
            "name, colour and place of a new note",
            "board badge and Work count",
            "path opens the card",
            "card window shows and edits its note",
            "a card note is dragged anywhere on the card and a new one is added from the card window",
            "the opacity bar in the settings sets how see-through notes on cards are",
            "resize, rotate and reset",
            "reorder by dragging",
            "stick to a Story by dragging onto the board",
            "send offers a picker and copy uses the clipboard",
            "editing keeps the paper look",
            "unstick from the card window",
            "re-sort by last change",
            "a stuck note opens with a click",
            "the note menu opens without an error and stays open while picking",
            "a memo the AI adds with jipsa memo shows when the notepad opens",
            "a memo's link is copied with its name and opens that memo in the notepad",
            "pictures pasted into a new memo or onto a memo are kept and shown, one can be removed, sending offers the pictures, and deleting the memo removes its picture files",
            "a GIF pasted into a new memo is left out, and a picture the app refuses shows an error with the memo saved once",
            "a new memo with no text and no picture is not saved, the form being written is drawn once on the conversation tab, and the bottom line says what was saved",
            "the link of an archived memo opens the tab that holds it",
            "a ticked memo with a date stays in the reminder tab of the notepad but leaves the reminders on the left",
            "a date typed with the keyboard is saved whole on Enter, and a real double click on the rotate handle or a corner puts the angle or size back",
            "the open notepad follows memos the AI adds, edits, finishes or deletes, but not under a memo being typed in or held by its grip, and a refused save keeps the typed text",
            "pressing 붙이기 again before the new memo form closes makes one memo and no error",
            "while a card note is edited its colours and 지우기 show under the text, a new card note shows 취소, and real clicks on them work",
            "a card note whose field gets the focus back after its save is saved once and raises no conflict",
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
