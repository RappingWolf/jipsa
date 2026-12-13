require("./hidden-windows.cjs");
const { app } = require("electron");
const { drawingsMax } = require("../dist/packages/documents");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jipsa-drawing-ui-"));
process.env.JIPSA_DATA_DIR = dir;
fs.writeFileSync(path.join(dir, "language.json"), '"ko"');
const timeout = setTimeout(() => {
  console.error("drawing UI timeout", dir);
  app.exit(1);
}, 170000);

async function checkHtmlUndo(contents) {
  const keys = contents.debugger;
  keys.attach("1.3");
  try {
    await keys.sendCommand("Emulation.setFocusEmulationEnabled", {
      enabled: true,
    });
    await contents.executeJavaScript(`(()=>{
      const page=$('document-content').querySelector('.document-html');
      page.querySelector('.draw-start').click();
      page.querySelector('[data-tool="eraser"]').click();
      page.querySelector('.draw-hit').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0}));
      page.querySelector('.draw-tools button:last-child').click();
      if(page.classList.contains('drawing')||page.querySelector('.draw-badge'))throw Error('erase one shape and close the tools');
      page.querySelector('iframe').focus();
    })()`);
    const frame = contents.mainFrame.framesInSubtree.find((f) =>
      f.url.startsWith("jipsa-doc://"),
    );
    const press = async (redo) => {
      for (const type of ["keyDown", "keyUp"])
        await keys.sendCommand("Input.dispatchKeyEvent", {
          type,
          key: redo ? "Z" : "z",
          code: "KeyZ",
          windowsVirtualKeyCode: 90,
          modifiers: (process.platform === "darwin" ? 4 : 2) | (redo ? 8 : 0),
        });
    };
    const count =
      "document.querySelectorAll('#document-content .draw-badge').length";
    for (const redo of [false, true]) {
      await press(redo);
      await contents.executeJavaScript(`(async()=>{
        for(let i=0;i<200;i++){
          if(${count}===${redo ? 0 : 1})return;
          await new Promise(r=>setTimeout(r,25));
        }
        throw Error('HTML ${redo ? "redo" : "undo"} with drawing tools closed');
      })()`);
    }
    await frame.executeJavaScript(`
      if(document.compatMode!=='CSS1Compat'||document.head.dataset.label!=='A > B')throw Error('the HTML preamble changed');
      const other=new MessageChannel();
      parent.postMessage({jipsaDrawingKeys:true},'*',[other.port2]);
      other.port1.postMessage('undo');
      dispatchEvent(new KeyboardEvent('keydown',{code:'KeyZ',ctrlKey:true,metaKey:true}));
    `);
    await contents.executeJavaScript(
      "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))",
    );
    if ((await contents.executeJavaScript(count)) !== 0)
      throw Error("a page script undid a drawing without a key press");
    for (const selector of ["input", "textarea", "[contenteditable]"]) {
      await frame.executeJavaScript(`
        document.querySelector('${selector}').focus();
        window.consumed=null;
        window.addEventListener('keydown',event=>window.consumed=event.defaultPrevented,{once:true});
      `);
      await press(false);
      if (
        (await frame.executeJavaScript("window.consumed")) !== false ||
        (await contents.executeJavaScript(count)) !== 0
      )
        throw Error(`${selector} keeps its own undo`);
    }
  } finally {
    keys.detach();
  }
}

(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence"),
    { Workspace, WorkDocuments } = require("../dist/packages/application");
  const repo = new SqliteRepository(path.join(dir, "work.db")),
    service = new Workspace(repo),
    docs = new WorkDocuments(repo);
  const { work } = await service.dispatch("create_work", {
    title: "그림 검증",
    brief: "문서 위에 그려서 보내기",
    references: [],
  });
  const { session } = await service.dispatch("session", {
    agent: "claude",
    cwd: dir,
    work_id: work.id,
  });
  const md = path.join(dir, "화면 기획.md");
  fs.writeFileSync(
    md,
    "# 화면 기획\n\n버튼은 위쪽에 둡니다.\n\n" +
      Array.from({ length: 40 }, (_, i) => "- 항목 " + (i + 1)).join("\n"),
  );
  const plan = docs.register(work.id, "plan", md);
  const html = path.join(dir, "시안.html");
  fs.writeFileSync(
    html,
    '<!-- mock --><!doctype html><html lang="ko"><head data-label="A > B"></head><body>' +
      "<h1>시안</h1><input><textarea></textarea><div contenteditable>글</div>" +
      Array.from({ length: 80 }, (_, i) => "<p>줄 " + (i + 1) + "</p>").join(
        "",
      ),
  );
  const mock = docs.register(work.id, "report", html);
  repo.close();
  const fixture = path.join(dir, "fixture-cli");
  fs.writeFileSync(
    fixture,
    `#!${path.resolve("node_modules/node/bin/node")}
process.stdin.setRawMode(true);process.stdin.resume();
process.stdout.write('검증용 CLI — 실제 AI 아님\\r\\n› ');
process.stdin.on('data',data=>process.stdout.write(data));
`,
  );
  fs.chmodSync(fixture, 0o700);
  require("../dist/packages/agents").executable = () => fixture;
  app.once("browser-window-created", (_, win) => {
    win.webContents.once("did-finish-load", async () => {
      try {
        win.setSize(1300, 860);
        const result = await win.webContents.executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async(test,label)=>{for(let i=0;i<1200;i++){if(test())return;await wait(30)}throw Error(label+' '+$('alert').textContent)};
          const assert=(test,label)=>{if(!test)throw Error(label)};
          const mac=/Mac/.test(navigator.platform);
          await until(()=>build&&listing.sessions.length&&!refreshPromise,'bootstrap');
          await selectSession('${session.id}');await launch();await refresh();
          await until(()=>terminalSessions.get(selected)?.ready,'terminal ready');
          await readWorkDocument('${work.id}','${plan.document_id}',1);
          const host=()=>$('document-content'),clip=()=>host().querySelector('.draw-clip');
          const at=(x,y)=>{const r=host().getBoundingClientRect();return {clientX:r.left+x,clientY:r.top+y,button:0,bubbles:true,pointerId:1}};
          const drag=async(target,from,to,extra={})=>{
            target.dispatchEvent(new PointerEvent('pointerdown',{...at(...from),...extra}));
            for(let i=1;i<=4;i++)dispatchEvent(new PointerEvent('pointermove',{...at(from[0]+(to[0]-from[0])*i/4,from[1]+(to[1]-from[1])*i/4),...extra}));
            dispatchEvent(new PointerEvent('pointerup',at(...to)));
            await wait(30);
          };
          const tool=name=>host().querySelector('.draw-tools [data-tool="'+name+'"]').click();
          const badges=()=>[...host().querySelectorAll('.draw-badge')].map(b=>b.textContent).join(',');
          const key=(k,shift=false,from=document.body)=>from.dispatchEvent(new KeyboardEvent('keydown',{key:k,code:'Key'+k.toUpperCase(),metaKey:mac,ctrlKey:!mac,shiftKey:shift,bubbles:true}));
          await until(()=>host().querySelector('.draw-start'),'draw button');
          assert(getComputedStyle(host().querySelector('.draw-tools')).display==='none'&&getComputedStyle(clip()).pointerEvents==='none','closed toolbar leaves the document alone');
          host().querySelector('.draw-start').click();
          assert(getComputedStyle(host().querySelector('.draw-tools')).display==='grid'&&host().querySelector('[data-tool="pen"].on'),'the toolbar opens with the pen');
          {const fill=host().querySelector('.draw-fill'),named=[...host().querySelectorAll('.draw-tools button')];
            assert(named.length>8&&named.every(b=>b.dataset.tip&&b.getAttribute('aria-label')===b.dataset.tip&&!b.title),'every drawing tool carries its own name to show on hover: '+named.filter(b=>!b.dataset.tip).length);
            assert(fill.dataset.tip===t('채우기')&&getComputedStyle(fill,'::after').content==='none','the fill tool is named, and the name stays hidden until the pointer is on it');}
          await drag(clip(),[60,40],[200,70]);
          assert(badges()==='1'&&host().querySelector('.draw-send span').textContent==='그림 1개','a pen stroke gets number 1 and the send bar');
          tool('rect');
          clip().dispatchEvent(new PointerEvent('pointerdown',at(80,120)));
          dispatchEvent(new PointerEvent('pointermove',at(81,121)));
          await wait(400);
          const drawingKey={work_id:'${work.id}',document_id:'${plan.document_id}',version:1};
          const duringDrag=await rpc('document_drawing',drawingKey);
          dispatchEvent(new PointerEvent('pointerup',at(81,121)));
          assert(duringDrag.shapes.length===1&&badges()==='1','autosave never includes an unfinished drag');
          await drag(clip(),[80,120],[200,150],{shiftKey:true});
          const square=host().querySelector('[data-n="2"] rect');
          assert(square&&Math.abs(square.getAttribute('width')-square.getAttribute('height'))<1,'Shift keeps a rectangle square');
          tool('arrow');await drag(clip(),[260,200],[360,240]);
          assert(badges()==='1,2,3'&&host().querySelectorAll('[data-n="3"] path').length===3,'an arrow gets a head and number 3');
          tool('eraser');
          const two=host().querySelector('[data-n="2"] .draw-hit');
          two.dispatchEvent(new PointerEvent('pointerdown',{...at(80,120),bubbles:true,button:0}));
          assert(badges()==='1,3','the eraser removes one drawing and keeps the other numbers');
          key('z');assert(badges()==='1,2,3','undo brings it back');
          const typing=document.createElement('textarea');typing.className='xterm-helper-textarea';document.body.append(typing);
          key('z',true,typing);const redone=badges();key('z',false,typing);
          assert(redone!=='1,2,3'&&badges()==='1,2,3','undo and redo also work while the keyboard is still in the conversation: '+redone);
          key(mac?'z':'y',mac);assert(badges()==='1,3','redo removes it again');
          typing.focus();
          document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
          assert(!host().classList.contains('drawing'),'the drawing tool is off');
          assert(document.activeElement===host().querySelector('.draw-start'),'closing the tools returns the keyboard to the document');
          key('z',false,document.activeElement);assert(badges()==='1,2,3','undo also works after the drawing tool is turned off');
          typing.focus();key('z',true,typing);typing.remove();
          assert(badges()==='1,2,3','with the tool off, the same keys typed in the conversation stay with the conversation');
          {const modal=document.createElement('dialog');document.body.append(modal);modal.showModal();
            key('z',true,modal);modal.close();modal.remove();
            assert(badges()==='1,2,3','a modal leaves the drawing behind it alone');}
          key('z',true);assert(badges()==='1,3','redo also works with the tool off');
          {const due=(await rpc('memo_save',{content:'그림 옆 리마인더',remind_on:'2026-12-10'})).note,row=()=>$('reminders-list').querySelector('[data-memo="'+due.id+'"]');
            await until(()=>row(),'a reminder shows on the left');
            row().querySelector('.reminder-check').click();
            await until(()=>!row(),'the reminder is ticked');
            key('z');
            await until(()=>row(),'the undo shortcut brings the ticked reminder back');
            assert(badges()==='1,3','undoing a ticked reminder leaves the drawing as it was: '+badges());}
          host().querySelector('.draw-start').click();
          assert(host().classList.contains('drawing'),'the drawing tool is on again');
          tool('select');
          const before=host().querySelector('.draw-badge').style.left;
          await drag(host().querySelector('[data-n="1"] .draw-hit'),[100,55],[130,85]);
          assert(parseFloat(host().querySelector('.draw-badge').style.left)===parseFloat(before)+30,'select moves a drawing');
          tool('text');
          clip().dispatchEvent(new PointerEvent('pointerdown',at(300,320)));
          const input=host().querySelector('.draw-text-input');
          input.value='여기 확인';input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
          assert(badges()==='1,3,4'&&host().querySelector('[data-n="4"] text').textContent==='여기 확인','the text tool writes on the document');
          host().querySelector('.draw-badge').click();
          const note=host().querySelector('.draw-edit textarea');
          note.value='버튼은 하나로 줄여 주세요';
          note.dispatchEvent(new FocusEvent('blur'));
          await until(()=>host().querySelector('.draw-note.postit')?.textContent==='버튼은 하나로 줄여 주세요','post-it comment');
          host().querySelector('.draw-note').click();
          [...host().querySelectorAll('.draw-edit-styles button')].find(b=>b.textContent==='글만').click();
          host().querySelector('.draw-edit textarea').dispatchEvent(new FocusEvent('blur'));
          await until(()=>host().querySelector('.draw-note.plain'),'plain comment');
          const moving=()=>host().querySelector('.draw-note'),spot=()=>[parseFloat(moving().style.left),parseFloat(moving().style.top)],noteFrom=spot(),noteBox=moving().getBoundingClientRect();
          moving().dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,clientX:noteBox.left+5,clientY:noteBox.top+5}));
          dispatchEvent(new PointerEvent('pointermove',{clientX:noteBox.left+125,clientY:noteBox.top+65}));
          dispatchEvent(new PointerEvent('pointerup',{clientX:noteBox.left+125,clientY:noteBox.top+65}));
          await until(()=>spot()[0]===noteFrom[0]+120&&spot()[1]===noteFrom[1]+60&&host().querySelector('.draw-link'),'a dragged comment stays where it is dropped, linked to its drawing by a line');
          moving().click();
          host().querySelector('.draw-edit-opacity input').value='40';
          host().querySelector('.draw-edit textarea').value='끌어 옮긴 말';
          tool('text');
          await until(()=>moving()?.textContent==='끌어 옮긴 말'&&moving().style.getPropertyValue('--note-opacity')==='0.4'&&!host().querySelector('.draw-edit'),'a redraw while a comment is open keeps what was typed, and the comment keeps its own opacity');
          await wait(400);
          const saved=await rpc('document_drawing',{work_id:'${work.id}',document_id:'${plan.document_id}',version:1});
          assert(saved.shapes.length===3&&saved.shapes[0].note.text==='끌어 옮긴 말'&&saved.shapes[0].note.opacity===0.4&&Number.isFinite(saved.shapes[0].note.dx)&&saved.shapes[0].line>=1,'drawings are saved with their line and comment, and the spot and opacity of the comment');
          await readWorkDocument('${work.id}','${plan.document_id}',1);
          await until(()=>badges()==='1,3,4'&&host().querySelector('.draw-note.plain')&&Math.abs(parseFloat(host().querySelector('.draw-note').style.left)-(noteFrom[0]+120))<1,'drawings and a moved comment come back when the document opens again');
          host().querySelector('.draw-send-button').click();
          await until(()=>$('macros-dialog').open,'send preview');
          const prompt=$('macro-prompt').value;
          const images=[...prompt.matchAll(/\\/[^\\s]+\\.png/g)].map(m=>m[0]);
          assert(images.length===3&&/^1\\. L\\d+ /m.test(prompt)&&prompt.includes('적은 말: 끌어 옮긴 말')&&prompt.includes('read ${plan.document_id} 1'),'the send preview lists each number with its line, image and comment');
          $('macros-dialog').close();
          host().querySelector('.draw-start').click();
          assert(host().classList.contains('drawing'),'the drawing mode is on in the first document');
          await readWorkDocument('${work.id}','${mock.document_id}',1);
          const frame=()=>host().querySelector('.document-html');
          await until(()=>frame()?.querySelector('.draw-start'),'html draw button');
          assert(!host().classList.contains('drawing')&&getComputedStyle(frame().querySelector('.draw-clip')).pointerEvents==='none','opening another document while drawing leaves the new document in drawing mode');
          frame().querySelector('.draw-start').click();
          assert(frame().classList.contains('drawing'),'the drawing mode is on');
          document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
          assert(!frame().classList.contains('drawing'),'Escape leaves the drawing mode');
          frame().querySelector('.draw-start').click();
          frame().querySelector('[data-tool="rect"]').click();
          const r=frame().getBoundingClientRect();
          const fat=(x,y)=>({clientX:r.left+x,clientY:r.top+y,button:0,bubbles:true});
          frame().querySelector('.draw-clip').dispatchEvent(new PointerEvent('pointerdown',fat(40,60)));
          dispatchEvent(new PointerEvent('pointermove',fat(160,120)));dispatchEvent(new PointerEvent('pointerup',fat(160,120)));
          assert(frame().querySelectorAll('.draw-badge').length===1,'drawing over an HTML document');
          const shifted=()=>/translate\\(-?0px, -100px\\)/.test(frame().querySelector('.draw-layer').style.transform);
          for(let i=0;i<40&&!shifted();i++){frame().querySelector('iframe').contentWindow.postMessage({jipsaScrollTo:[0,100]},'*');await wait(100)}
          assert(shifted(),'drawings follow the HTML page scroll '+frame().querySelector('.draw-layer').style.transform);
          await readWorkDocument('${work.id}','${plan.document_id}',1);
          await until(()=>badges()==='1,3,4','back to the plan');
          const pane=$('documents-pane'),jump=()=>host().querySelector('.document-jump');
          assert(jump()&&!jump().hidden,'a long document shows the top and bottom buttons');
          jump().querySelectorAll('button')[1].click();await wait(300);
          assert(pane.scrollTop>pane.scrollHeight-pane.clientHeight-4,'the bottom button goes to the end');
          jump().querySelectorAll('button')[0].click();await wait(300);
          assert(pane.scrollTop===0,'the top button goes to the start');
          pane.scrollTop=300;pane.dispatchEvent(new Event('scroll'));await wait(50);
          await readWorkDocument('${work.id}','${mock.document_id}',1);
          await until(()=>frame()?.querySelector('.document-jump'),'html jump buttons');
          await readWorkDocument('${work.id}','${plan.document_id}',1);
          await until(()=>badges()==='1,3,4','plan again');
          assert(Math.abs(pane.scrollTop-300)<=4,'the document opens where it was read: '+pane.scrollTop);
          await readWorkDocument('${work.id}','${mock.document_id}',1);
          await until(()=>/translate\\(-?0px, -100px\\)/.test(frame()?.querySelector('.draw-layer')?.style.transform||''),'the HTML document opens at its scroll position: '+frame()?.querySelector('.draw-layer')?.style.transform);
          await readWorkDocument('${work.id}','${plan.document_id}',1);
          await until(()=>badges()==='1,3,4','back to the plan again');
          const max=${drawingsMax},total=()=>host().querySelectorAll('.draw-badge').length;
          await rpc('document_drawing_save',{...drawingKey,shapes:Array.from({length:max-1},(_,i)=>({...saved.shapes[1],n:i+1}))});
          await readWorkDocument(drawingKey.work_id,drawingKey.document_id,1);
          await until(()=>total()===max-1,'open a nearly full drawing');
          host().querySelector('.draw-start').click();
          tool('rect');
          await drag(clip(),[40,30],[95,60]);
          assert(total()===max,'the last allowed drawing is accepted');
          await drag(clip(),[80,45],[135,75]);
          assert(total()===max&&$('alert').textContent.includes(String(max)),'the limit is shown before an unsavable drawing appears');
          key('z');
          assert(total()===max-1,'a rejected drawing never enters undo history');
          return {images};
        })()`);
        for (const image of result.images) {
          const head = fs.readFileSync(image).subarray(0, 8);
          if (
            !head.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
            !image.startsWith(path.join(dir, "attachments", session.id))
          )
            throw Error("cropped image " + image);
        }
        fs.copyFileSync(result.images[0], path.join(dir, "crop-1.png"));
        await win.webContents.executeJavaScript(
          "$('document-content').querySelector('.draw-start').click();new Promise(r=>setTimeout(r,300))",
        );
        fs.writeFileSync(
          path.join(dir, "drawing.png"),
          (await win.webContents.capturePage()).toPNG(),
        );
        win.setSize(900, 600);
        await win.webContents.executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          for(const id of ['${plan.document_id}','${mock.document_id}']){
            for(let i=0;i<6;i++)await rpc('document_note_save',{work_id:'${work.id}',document_id:id,version:1,quote:'',text:'요청 '+i,id:'',anchor:null});
            await readWorkDocument('${work.id}',id,1);
            const start=()=>$('document-content').querySelector('.draw-start');
            for(let i=0;i<200&&!(start()&&$('document-notes-toggle'));i++)await wait(30);
            if($('document-notes').hidden)$('document-notes-toggle').click();
            for(const press of [()=>{},()=>$('document-content').querySelector('.document-jump button')?.click()]){
              press();await wait(300);
              const r=start().getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
              if(!start().contains(hit))throw Error('at '+innerWidth+'x'+innerHeight+' with the requests open, the draw button is covered by '+hit?.outerHTML.slice(0,80));
            }
            start().click();await wait(300);
            const bar=$('document-content').querySelector('.draw-bar').getBoundingClientRect(),covered=[...$('document-content').querySelectorAll('.document-jump button')].filter(b=>{const r=b.getBoundingClientRect();return r.left<bar.right&&r.right>bar.left&&r.top<bar.bottom&&r.bottom>bar.top});
            if(covered.length)throw Error('with the requests open, the top and bottom buttons lie on the drawing tools: '+covered.length);
            document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
            if(!$('document-content').querySelector('.document-jump button')?.checkVisibility())throw Error('the top and bottom buttons are back when the drawing tools close');
          }
        })()`);
        await checkHtmlUndo(win.webContents);
        console.log(
          JSON.stringify({
            result: "pass",
            dir,
            checks: [
              "a closed toolbar leaves the document alone; it opens with the pen",
              "pen, square rectangle with Shift, arrow and text get numbers in drawing order",
              "the eraser removes one drawing and the other numbers stay; undo and redo with the platform keys",
              "the select tool moves a drawing",
              "only completed drawings within the storage limit enter autosave and undo history",
              "a number opens a comment shown as a post-it or as plain text",
              "drawings with their line and comment are saved per version and come back when the document opens again",
              "sending crops each drawing into the conversation's attachments as PNG and previews numbers, lines, images and comments",
              "drawing works over an HTML document and follows its scroll",
              "after closing the tools, undo and redo work inside HTML and leave text editing alone",
              "a long document shows top and bottom buttons, and a Markdown or HTML document opens where it was last read",
              "the top and bottom buttons make room for the open drawing tools and come back when they close",
            ],
          }),
        );
        await win.webContents.executeJavaScript("rpc('stop')");
        clearTimeout(timeout);
        app.exit(0);
      } catch (error) {
        console.error(error);
        clearTimeout(timeout);
        app.exit(1);
      }
    });
  });
  require("../dist/apps/desktop/main");
})();
