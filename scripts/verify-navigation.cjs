require("./hidden-windows.cjs");
const { app } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { execFileSync } = require("node:child_process");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jipsa-navigation-ui-"));
process.env.JIPSA_DATA_DIR = dir;
const timer = setTimeout(() => {
  console.error("Navigation UI timeout", dir);
  app.exit(1);
}, 170000);
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const {
    Workspace,
    WorkDocuments,
    DocumentStatus,
    WorkTasks,
  } = require("../dist/packages/application");
  const repo = new SqliteRepository(path.join(dir, "work.db")),
    workspace = new Workspace(repo),
    docs = new WorkDocuments(repo),
    progress = new DocumentStatus(repo);
  const works = [];
  for (const title of ["Jipsa 탐색 개선", "독립 작업", "다음 개선 후보"])
    works.push(
      (
        await workspace.dispatch("create_work", {
          title,
          brief: "목표: 왼쪽 패널에서 상태와 필요한 문서를 바로 찾습니다.",
          references: [],
        })
      ).work,
    );
  workspace.linkTicket(works[1].id, "PROJ-4242");
  const w = works[0],
    sessions = [];
  for (const [title, agent] of [
    ["UI 구현", "claude"],
    ["검증과 리뷰", "codex"],
  ]) {
    const result = await workspace.dispatch("session", {
      agent,
      cwd: dir,
      work_id: w.id,
    });
    sessions.push(result.session);
  }
  const names = [
    "이번 목표.md",
    "탐색 개선 Spec.md",
    "검증 결과.md",
    "검토 요청.md",
  ];
  const kinds = ["plan", "spec", "report", "review"];
  const registered = names.map((name, i) => {
    const file = path.join(dir, name);
    fs.writeFileSync(
      file,
      i === 0
        ? "# 이번 목표\n\n목록에서 문서 상태를 바로 파악한다.\n\n- 작성과 구현 상태를 구분한다.\n- 정렬과 숨김은 재시작해도 유지된다."
        : "# " + name + "\n\n격리된 UI 검증 자료입니다.",
    );
    return docs.register(w.id, kinds[i], file);
  });
  for (let i = 0; i < registered.length; i++)
    progress.record(
      w.id,
      registered[i].document_id,
      1,
      i === 3 ? "review" : "ready",
      "격리 데이터의 로컬 검증 근거. CI·실제 공급자 E2E는 실행하지 않았습니다.",
      0,
      "cli",
    );
  const goalFile = path.join(dir, "목표.md");
  fs.writeFileSync(
    goalFile,
    "# 탐색 목표\n\n정렬과 숨김은 재시작해도 유지된다.\n",
  );
  const goalDoc = docs.register(w.id, "goal", goalFile);
  const tasks = new WorkTasks(repo),
    now = Date.now() / 1000,
    backlog = (work, title, updated, patch = {}) => {
      const { number } = tasks.add(work.id, { title, status: "backlog" });
      repo.update(
        "work_tasks",
        { work_id: work.id, number },
        { updated, ...patch },
      );
      return number;
    };
  const oldBacklog = backlog(works[1], "오래된 백로그", now - 400 * 86400),
    newBacklog = backlog(works[1], "새 백로그", now - 3600),
    nextBacklog = backlog(works[2], "후보 백로그", now - 60),
    oldDate = new Date((now - 400 * 86400) * 1000).toLocaleDateString("sv");
  backlog(works[0], "백로그 스토리", now, { kind: "story" });
  backlog(works[0], "끝난 백로그", now, { status: "done" });
  const due = new Date().toLocaleDateString("sv");
  const change = tasks.add(works[1].id, {
    title: "메뉴 정렬 확인",
    criteria: "화면에서 확인",
    due,
  });
  tasks.note(works[1].id, change.number, {
    prs: ["https://github.com/acme/search/pull/7"],
  });
  await workspace.dispatch("memo_save", {
    content: "메뉴 확인",
    remind_on: due,
  });
  repo.close();
  const cli = (...args) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          path.resolve("dist/apps/cli/index.js"),
          path.join(dir, "work.db"),
          w.id,
          ...args,
        ],
        {
          encoding: "utf8",
          env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
        },
      ),
    );
  app.once("browser-window-created", (_, win) => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const wait = `const wait=async(fn)=>{for(let i=0;i<1200;i++){if(await fn())return;await new Promise(r=>setTimeout(r,25));}throw Error('Timed out '+$('alert').textContent)};`;
    const ready = () =>
      js(
        `(async()=>{${wait} await wait(()=>build&&listing.works?.length&&!refreshPromise)})()`,
      );
    win.webContents.once("did-finish-load", async () => {
      try {
        await ready();
        await js("window.jipsa.setLanguage('ko')");
        await new Promise((resolve) => {
          win.webContents.once("did-finish-load", resolve);
          win.webContents.reload();
        });
        await ready();
        await js(
          `(async()=>{chooseWork(${JSON.stringify(w.id)});await refreshDocuments();})()`,
        );
        await js(`(async()=>{
          const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
          const titles=()=>[...document.querySelectorAll('#work-list .work-row')].map(r=>r.querySelector('.item').firstChild.textContent);
          collapsedWorks.delete('${works[1].id}');draw();
          assert(document.querySelector('.work-row[data-work="${works[1].id}"]').parentElement.querySelector('.work-tickets')?.textContent==='PROJ-4242','ticket next to the Work name');
          const search=$('work-search');
          search.value='proj-4242';search.dispatchEvent(new Event('input'));
          assert(JSON.stringify(titles())===JSON.stringify(['독립 작업']),'search by ticket '+JSON.stringify(titles()));
          assert(!document.querySelector('#work-list .work-row.navigation-row'),'drag on while searching');
          search.value='개선';search.dispatchEvent(new Event('input'));
          assert(titles().length===2&&taskBoardWork===${JSON.stringify(w.id)},'search by title keeps the board');
          search.value='';search.dispatchEvent(new Event('input'));
          assert(titles().length===3,'search cleared');
          assert(document.querySelector('#work-list .work-row.navigation-row'),'drag off after search');
        })()`);
        const ids = registered.map((d) => d.document_id);
        await js(`(async()=>{
          ${wait}
          const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
          const rows=()=>[...document.querySelectorAll('#work-list > .work-card > .work-row')];
          const secondWork=()=>rows().find(row=>row.dataset.work==="${works[1].id}");
          const workSurface=getComputedStyle(secondWork().parentElement).backgroundColor;
          const checkSummary=()=>{
            const meta=secondWork().querySelector('.work-meta'),state=meta.querySelector('.work-state'),count=meta.querySelector('.work-task-count');
            assert(meta.firstElementChild===state&&state.nextElementSibling===count&&state.offsetHeight&&count.offsetHeight,'Work status stays visible before the task count, expanded or folded');
            assert(getComputedStyle(state).backgroundColor!=='rgba(0, 0, 0, 0)','the status button keeps its theme background');
          };
          checkSummary();
          for(const work of listing.works)collapsedWorks.add(work.id);draw();
          checkSummary();
          const folded=secondWork();
          assert(!folded.parentElement.classList.contains('active')&&getComputedStyle(folded.parentElement).backgroundColor===workSurface,'a folded inactive Work keeps its card surface');
          const state=folded.querySelector('.work-state'),count=folded.querySelector('.work-task-count');
          assert(state.offsetHeight&&count.offsetHeight&&state.textContent===t('진행 중')&&count.textContent===t('완료')+' 0/1','folded Works show status and task progress');
          assert(!folded.querySelector('.work-tickets,.work-recent')&&state.getBoundingClientRect().top>=folded.querySelector('.item').getBoundingClientRect().bottom,'the compact second line is reserved for status and task progress');
          const nav=$('navigation'),width=nav.style.width;
          nav.style.width='155px';
          assert(folded.scrollWidth<=folded.clientWidth&&state.offsetHeight&&count.offsetHeight,'folded details fit at minimum navigation width');
          nav.style.width=width;
          const first=rows()[0],target=rows()[1], sourceId=first.dataset.work;
          const handle=first.querySelector('.item'), origin=handle.getBoundingClientRect(), rect=target.getBoundingClientRect();
          handle.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,clientX:origin.x+5,clientY:origin.y+5}));
          handle.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:rect.x+70,clientY:rect.bottom-1}));
          await refresh();assert(first.isConnected,'refresh destroyed active drag');
          handle.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:rect.x+70,clientY:rect.bottom-1}));
          const picked=selectedWork;handle.click();
          assert(selectedWork===picked,'the click after a drag opened the dragged row');
          assert(rows()[1].dataset.work===sourceId,'work reorder');
          collapsedWorks.clear();draw();
          const stable=localStorage.getItem('jipsa.works.order');
          const firstHandle=rows()[0].querySelector('.item');
          const from=firstHandle.getBoundingClientRect(), otherGroup=document.querySelector('.session-row').getBoundingClientRect();
          firstHandle.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,clientX:from.x+5,clientY:from.y+5}));
          document.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:otherGroup.x+50,clientY:otherGroup.y+10}));
          assert(localStorage.getItem('jipsa.works.order')===stable&&!navigationBusy(),'cross-group drop');
          firstHandle.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,clientX:from.x+5,clientY:from.y+5}));
          document.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true}));
          assert(!navigationBusy()&&localStorage.getItem('jipsa.works.order')===stable,'cancelled drag');
          const keptWork=selectedWork;chooseWork(null);
          const plain=rows()[0].querySelector('.item'),spot=plain.getBoundingClientRect(),opened=rows()[0].dataset.work;
          plain.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,clientX:spot.x+5,clientY:spot.y+5}));
          document.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:spot.x+5,clientY:spot.y+5}));
          plain.click();
          assert(selectedWork===opened,'a plain click did not open the row');
          chooseWork(keptWork);
          const prior=localStorage.getItem('jipsa.works.order');
          rows()[0].dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:new DataTransfer()}));
          assert(localStorage.getItem('jipsa.works.order')===prior,'foreign drop mutated order');
          await refreshDocuments();
          const spec=document.querySelector('.document-row[data-document="${ids[1]}"]');
          assert(spec.querySelector('.state-badge').textContent==='작성 완료 · AI'&&!spec.textContent.includes('구현'),'AI-recorded document badge only');
          spec.querySelector('.state-badge').click();
          await wait(()=>document.querySelector('.document-status-dialog'));
          assert($('document-status-evidence').value.includes('실제 공급자'),'badge evidence');
          assert(document.querySelector('.document-status-dialog').textContent.includes('AI·CLI'),'badge actor');
          document.querySelector('.document-status-dialog button[type=button]').click();
          const plan=document.querySelector('.document-row[data-document="${ids[0]}"]');
          plan.querySelector('.navigation-more').click();
          assert(![...plan.querySelectorAll('.navigation-menu button')].some(b=>b.textContent==='목록에서 숨기기'),'document hiding removed');
          const overview=$('task-goal');
          overview.querySelector('[data-section="goal"]').open=true;
          await wait(()=>document.querySelector('.goal-preview')?.textContent.includes('정렬과 숨김'));
          assert(overview.textContent.includes('목표.md · v1')&&!overview.querySelector('select'),'goal document without a picker');
          const items=()=>[...document.querySelectorAll('.work-sessions[data-work="${w.id}"] > .session-row')];
          {
            const nav=$('navigation'),style=selector=>getComputedStyle(nav.querySelector(selector));
            const roles=['#backlog .decision-work','#due-soon .decision-title','#reminders .reminder-open','#open-prs .decision-title','.work-card .session-title-line','#work-document-list .document-row .item'];
            await wait(()=>roles.every(s=>nav.querySelector(s)));
            const body=style(roles[0]),heading=style('#backlog > summary'),detail=style('.work-card .session-row small');
            assert(roles.every(s=>style(s).fontSize===body.fontSize&&style(s).fontFamily===body.fontFamily),'Work, reminder, PR, conversation and document names share a type size and family');
            assert(parseFloat(heading.fontSize)>parseFloat(body.fontSize)&&parseFloat(body.fontSize)>parseFloat(detail.fontSize),'titles stand above names, and times below them');
            const surface=style('.work-card.active').backgroundColor;
            assert(surface!==getComputedStyle(nav).backgroundColor&&[...nav.querySelectorAll('#quick > details > div')].every(el=>getComputedStyle(el).backgroundColor===surface),'each list has the same surface, separate from its heading');
          }
          const sessionId=items()[0].dataset.session;
          items()[0].querySelector('.navigation-more').click();
          const menu=items()[0].querySelector('.navigation-menu');[...menu.querySelectorAll('button')].find(b=>b.textContent==='아래로 이동').click();
          assert(items()[1].dataset.session===sessionId,'session reorder');
          await refreshDocuments();
          const visible=()=>[...$('work-document-list').children].filter(n=>n.classList.contains('document-row'));
          const docId=visible()[0].dataset.document;
          visible()[0].querySelector('.navigation-more').click();
          [...visible()[0].querySelectorAll('.navigation-menu button')].find(b=>b.textContent==='아래로 이동').click();
          await refreshDocuments();assert(visible()[1].dataset.document===docId,'document reorder');
          const fold=()=>$('work-document-list').previousElementSibling;
          fold().click();await refreshDocuments();
          assert($('work-document-list').hidden&&fold().getAttribute('aria-expanded')==='false'&&fold().textContent.startsWith(t('업무 문서')+' · '),'fold work documents');
          draw();await refreshDocuments();assert($('work-document-list').hidden,'work documents stay folded');
          fold().click();await refreshDocuments();assert(!$('work-document-list').hidden&&visible().length>1,'unfold work documents');
        })()`);
        fs.writeFileSync(
          path.join(dir, names[0]),
          "# 이번 목표 v2\n\n새 완료 기준을 추가한다.",
        );
        cli("save", "plan", path.join(dir, names[0]));
        fs.writeFileSync(
          path.join(dir, "새 목표.md"),
          "# 탐색 목표 v2\r\n\r\n문서 목록을 종류로 거른다.\r\n",
        );
        const goalV2 = cli("save", "goal", path.join(dir, "새 목표.md"));
        if (goalV2.document_id !== goalDoc.document_id || goalV2.version !== 2)
          throw Error("one goal document per Work");
        await js(`(async()=>{await refreshDocuments();
          const plan=document.querySelector('.document-row[data-document="${ids[0]}"]');
          if(!plan?.textContent.includes('재확인 필요')||plan.closest('.hidden-documents'))throw Error('new version inherited its state');
          ${wait}await wait(()=>$('task-goal-line').textContent.includes('탐색 목표 v2'));
          if($('task-goal-line').textContent.includes('#'))throw Error('a goal saved with Windows line endings shows its heading mark: '+$('task-goal-line').textContent);
          if(!document.querySelector('[data-section="goal"]').textContent.includes('새 목표.md · v2'))throw Error('goal line does not follow the latest version');
        })()`);
        await js(`(async()=>{${wait}
          const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
          await wait(()=>!$('backlog').hidden);
          assert($('my-decisions').nextElementSibling===$('backlog'),'백로그 sits right under 결재판');
          assert($('backlog-count').textContent==='3','백로그 counts backlog Tasks only, not stories or done ones: '+$('backlog-count').textContent);
          const groups=()=>[...$('backlog-list').querySelectorAll(':scope > .decision-group')];
          assert(groups().length===2&&groups().every(g=>!g.open),'백로그 folds each Work into its own group, closed at first like 결재판');
          const summary=groups()[0].querySelector('summary'),board=summary.querySelector('.decision-board'),seen=()=>getComputedStyle(board).visibility==='visible';
          assert(!seen(),'↗ to the board waits for the pointer or focus');
          summary.focus();assert(seen(),'focusing a Work shows ↗ to the board');
          board.focus();assert(document.activeElement===board&&seen()&&board.textContent==='보드로 가기','↗ takes keyboard focus and keeps its name');
          board.blur();
          const lines=groups().map(g=>[g.querySelector('.decision-work').textContent+' '+g.querySelector('.folder-count').textContent,...[...g.querySelectorAll('.decision-item')].map(n=>n.firstChild.textContent)]),dates=[...$('backlog-list').querySelectorAll('.decision-meta')].map(n=>n.textContent);
          assert(JSON.stringify(lines)===JSON.stringify([['다음 개선 후보 1','#${nextBacklog} 후보 백로그'],['독립 작업 2','#${newBacklog} 새 백로그','#${oldBacklog} 오래된 백로그']]),'백로그 groups by Work, newest change first, old cards included: '+JSON.stringify(lines));
          assert(/^(오늘 \\d\\d:\\d\\d|어제)$/.test(dates[0])&&/^(오늘 \\d\\d:\\d\\d|어제)$/.test(dates[1])&&dates[2]==='${oldDate}','each row shows its last change on the right: '+dates);
          groups()[1].querySelector('summary').click();
          $('backlog').dataset.signature='';await refreshCardLists();
          assert(!groups()[0].open&&groups()[1].open,'an opened Work group stays open when the list redraws');
          groups()[0].querySelector(':scope > summary > .decision-board').click();
          await wait(()=>taskBoardWork==='${works[2].id}');
          assert(!groups()[0].open,'보드로 가기 opens the Work board without folding the group');
          [...groups()[1].querySelectorAll('.decision-item')].at(-1).click();
          const d=$('task-dialog');await wait(()=>d.open&&d.textContent.includes('오래된 백로그'));
          d.close();
          chooseWork('${w.id}');await refreshDocuments();
        })()`);
        await js(`(async()=>{
          const quick=$('quick'),boxes=()=>[...$('quick-options').querySelectorAll('input')],shown=id=>getComputedStyle($(id)).display!=='none';
          if(quick.firstElementChild.textContent.replace(/\\s+/g,' ').trim()!=='바로 보기 메뉴 선택'||!quick.contains($('open-glance'))||!quick.contains($('deploys'))||quick.contains($('work-list')))throw Error('the quick links stay separate from the Works: '+quick.firstElementChild.textContent);
          if(!$('quick-options').hidden)throw Error('the row chooser starts closed');
          $('quick-choose').click();
          if($('quick-options').hidden||$('quick-choose').getAttribute('aria-expanded')!=='true'||boxes().map(b=>b.parentElement.textContent).join('|')!=='주간 보고|당일 보고|진행 중|결재판|백로그|리마인더(카드)|리마인더(메모)|PR 현황|배포|최근 작업한 대화'||!boxes().every(b=>b.checked))throw Error('the chooser lists the nine rows, all on: '+boxes().map(b=>b.parentElement.textContent+b.checked));
          const wide=boxes()[0].getBoundingClientRect();
          if(wide.width>16)throw Error('a check box in the chooser is its own small size: '+wide.width);
          boxes().find(b=>b.value==='open-glance').click();
          if(shown('open-glance')||localStorage.getItem('jipsa.quick.off')!=='open-glance')throw Error('turning a row off takes it out of the list and is remembered: '+localStorage.getItem('jipsa.quick.off'));
          for(const id of ['my-decisions','due-soon'])$(id).hidden=false;
          boxes().find(b=>b.value==='open-daily').click();
          if(getComputedStyle($('my-decisions')).borderTopWidth!=='0px'||getComputedStyle($('due-soon')).borderTopWidth!=='0px'||getComputedStyle(quick).borderBottomWidth!=='1px')throw Error('one line separates quick links from Works, with no frames between the visible rows');
          boxes().find(b=>b.value==='open-daily').click();
          boxes().find(b=>b.value==='open-glance').click();
          if(!shown('open-glance')||localStorage.getItem('jipsa.quick.off')!==''||getComputedStyle($('my-decisions')).borderTopWidth!=='0px')throw Error('turning it back on brings the row back without an extra separator');
          boxes().find(b=>b.value==='backlog').click();
          if(shown('backlog'))throw Error('turning 백로그 off in 메뉴 선택 hides it');
          boxes().find(b=>b.value==='backlog').click();
          if(!shown('backlog'))throw Error('turning 백로그 back on shows it');
          boxes().find(b=>b.value==='reminders').click();
          $('quick-choose').click();
          if(!$('quick-options').hidden)throw Error('pressing the chooser again closes it');
          collapsedWorks.delete('${works[1].id}');collapsedWorks.delete('${works[2].id}');draw();
          document.querySelector('.work-row[data-work="${works[2].id}"] > button[aria-expanded="true"]').click();
          $('my-decisions').open=true;
          await new Promise(r=>setTimeout(r,50));
        })()`);
        await js(
          `localStorage.setItem('jipsa.navigation.test.expected',JSON.stringify({works:localStorage.getItem('jipsa.works.order'),documents:localStorage.getItem('jipsa.documents.order.${w.id}'),sessions:localStorage.getItem('jipsa.sessions.order.${w.id}.visible')}))`,
        );
        await new Promise((resolve) => {
          win.webContents.once("did-finish-load", resolve);
          win.webContents.reload();
        });
        await ready();
        await js(`(async()=>{if(getComputedStyle($('reminders')).display!=='none'||[...$('quick-options').querySelectorAll('input')].find(b=>b.value==='reminders').checked||localStorage.getItem('jipsa.quick.off')!=='reminders')throw Error('a row turned off stays off after the app reloads');
          [...$('quick-options').querySelectorAll('input')].find(b=>b.value==='reminders').click();
          if(collapsedWorks.has('${works[1].id}')||!collapsedWorks.has('${works[2].id}')||document.querySelector('.work-row[data-work="${works[2].id}"] > button[aria-expanded]').getAttribute('aria-expanded')!=='false'||!$('my-decisions').open)throw Error('fold state lost on restart');chooseWork('${w.id}');collapsedWorks.delete('${w.id}');draw();await refreshDocuments();const expected=JSON.parse(localStorage.getItem('jipsa.navigation.test.expected'));for(const [key,value] of [['jipsa.works.order',expected.works],['jipsa.documents.order.${w.id}',expected.documents],['jipsa.sessions.order.${w.id}.visible',expected.sessions]])if(localStorage.getItem(key)!==value)throw Error('order lost');
          chooseWork('${works[1].id}');collapsedWorks.delete('${works[1].id}');draw();await refreshDocuments();if((localStorage.getItem('jipsa.documents.order.${works[1].id}')||'').includes('${ids[0]}'))throw Error('other Work order polluted');if($('work-document-list').textContent.includes('이번 목표')||document.querySelector('.goal-preview'))throw Error('Work scope leaked');
          chooseWork('${w.id}');collapsedWorks.delete('${w.id}');draw();await refreshDocuments();
        })()`);
        await js(`(async()=>{${wait}
          const docs=latestDocuments(documentVersions).filter(d=>d.work_id==='${w.id}');
          for(const d of docs.slice(0,2))await rpc('document_folder',{work_id:'${w.id}',document_id:d.document_id,folder:'묶음'});
          await refreshDocuments();
          const folder=()=>[...document.querySelectorAll('.document-folder')].find(n=>n.textContent.includes('묶음'));
          if(folder()?.querySelector('.folder-count').textContent!=='2')throw Error('folder missing');
          if(![...document.querySelectorAll('#work-document-list .document-row .item')].every(i=>/v[0-9]+ · /.test(i.title)))throw Error('update time missing');
          folder().querySelector('.folder-item').click();
          if(folder().querySelector('.document-folder-items'))throw Error('folder did not collapse');
          folder().querySelector('.folder-item').click();
          const pickFolder=(name)=>[...document.querySelectorAll('#document-picks .document-pick-folder')].find(h=>h.querySelector('.folder-name').textContent===name);
          pickFolder('묶음').click();
          await wait(()=>pickFolder('묶음')?.getAttribute('aria-expanded')==='false');
          folder().querySelector('.navigation-more').click();
          [...document.querySelector('.navigation-menu:popover-open').querySelectorAll('button')].find(b=>b.textContent==='폴더 이름 바꾸기').click();
          await wait(()=>$('folder-dialog').open);
          $('folder-name').value='새 묶음';
          await rpc('document_folder',{work_id:'${w.id}',document_id:docs[2].document_id,folder:'묶음'});
          $('folder-form').requestSubmit();
          await wait(()=>!$('folder-dialog').open&&latestDocuments(documentVersions).filter(d=>d.folder==='새 묶음').length===3&&!latestDocuments(documentVersions).some(d=>d.folder==='묶음'));
          await refreshDocuments();
          if(pickFolder('새 묶음')?.getAttribute('aria-expanded')!=='false')throw Error('renaming a folder folded in the documents panel unfolded it there');
          await rpc('document_folder',{work_id:'${w.id}',document_id:docs[3].document_id,folder:'폴'.repeat(40)});
          await refreshDocuments();
          document.querySelector('.document-row[data-document="'+docs[0].document_id+'"] .navigation-more').click();
          {const menu=document.querySelector('.navigation-menu:popover-open');if(!menu||menu.scrollWidth>menu.clientWidth)throw Error('a 40-character folder name pushes the document menu sideways: '+menu?.scrollWidth+' > '+menu?.clientWidth);menu.hidePopover();}
          await rpc('document_folder',{work_id:'${w.id}',document_id:docs[3].document_id,folder:''});
          await refreshDocuments();
          folder().querySelector('.navigation-more').click();
          const folderMenu=[...document.querySelector('.navigation-menu:popover-open').querySelectorAll('button')];
          if(folderMenu.some(b=>b.textContent==='목록에서 숨기기'))throw Error('folder hiding removed');
          folderMenu.find(b=>b.textContent==='폴더 풀기').click();
          await wait(()=>!folder());
          if(latestDocuments(documentVersions).some(d=>d.folder))throw Error('ungroup failed');
        })()`);
        await js(`(async()=>{${wait}
          const filter=()=>document.querySelector('.document-kind-filter');
          const choose=(kind)=>{filter().value=kind;filter().dispatchEvent(new Event('change'));};
          const kinds=()=>[...document.querySelectorAll('#work-document-list .document-row')].map(r=>r.dataset.kind);
          if(filter()?.value!=='')throw Error('kind filter missing');
          choose('spec');
          await wait(()=>kinds().length&&kinds().every(k=>k==='spec'));
          if(filter().value!=='spec'||JSON.parse(localStorage.getItem('jipsa.documents.kind.${w.id}'))[0]!=='spec')throw Error('chosen kind not kept');
          choose('');
          await wait(()=>new Set(kinds()).size>1);
        })()`);
        const retire = ids[ids.length - 1],
          current = cli("status", retire);
        cli(
          "status",
          retire,
          String(current.version),
          "obsolete",
          "--reason",
          "명세서가 같은 내용을 다룸",
          "--revision",
          String(current.state.revision),
        );
        await js(`(async()=>{${wait}
          await refreshDocuments();
          await wait(()=>document.querySelector('.hidden-documents .document-row[data-document="${retire}"]'));
          if(document.querySelector('#work-document-list > .document-row[data-document="${retire}"]'))throw Error('obsolete document stayed in the list');
          if(!document.querySelector('.hidden-documents > summary').textContent.startsWith('내린 문서'))throw Error('retired group label');
        })()`);
        cli("purpose", ids[0], "이번 목표를 정리");
        await js(`(async()=>{${wait}
          await refreshDocuments();
          await wait(()=>document.querySelector('.document-row[data-document="${ids[0]}"] .item')?.title.includes('이번 목표를 정리'));
        })()`);
        await js(
          `(f=>{f.value='spec';f.dispatchEvent(new Event('change'))})(document.querySelector('.document-kind-filter'))`,
        );
        for (const id of [ids[0], ids[2], goalDoc.document_id]) {
          const state = cli("status", id);
          cli(
            "status",
            id,
            String(state.version),
            "obsolete",
            "--reason",
            "정리함",
            "--revision",
            String(state.state.revision),
          );
        }
        await js(`(async()=>{${wait}
          await refreshDocuments();
          await wait(()=>!document.querySelector('.document-kind-filter')&&document.querySelector('.hidden-documents .document-row[data-document="${ids[0]}"]'));
          await wait(()=>$('task-goal-line').textContent.includes('목표 없음'));
        })()`);
        await js(
          "for(let i=0;i<30;i++)$('navigation-resizer').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight'}))",
        );
        for (const width of [1200, 700]) {
          win.setSize(width, 850);
          await js(
            "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))",
          );
          await js(
            "if(document.documentElement.scrollWidth>innerWidth)throw Error('horizontal overflow')",
          );
          await js(
            "(async()=>{if($('navigation').offsetWidth>innerWidth*0.35+1)throw Error('a wide sidebar takes more than a third of a '+innerWidth+'px window: '+$('navigation').offsetWidth)})()",
          );
        }
        win.setSize(1200, 500);
        await js(
          `(async()=>{${wait}await wait(()=>innerHeight<500);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))})()`,
        );
        const lowRow = `[...document.querySelectorAll('#navigation .document-row.navigation-row')].filter(row=>row.checkVisibility()).at(-1)`;
        const rowPoint = await js(
          `(()=>{const row=${lowRow};row.scrollIntoView({block:'center'});const r=row.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`,
        );
        win.webContents.focus();
        win.webContents.sendInputEvent({ type: "mouseMove", ...rowPoint });
        await new Promise((resolve) => setTimeout(resolve, 200));
        const morePoint = await js(
          `(()=>{const r=${lowRow}.querySelector(':scope > .navigation-more').getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`,
        );
        const pressMore = async () => {
          win.webContents.sendInputEvent({ type: "mouseMove", ...morePoint });
          for (const type of ["mouseDown", "mouseUp"])
            win.webContents.sendInputEvent({
              type,
              ...morePoint,
              button: "left",
              clickCount: 1,
            });
          await new Promise((resolve) => setTimeout(resolve, 300));
        };
        await pressMore();
        await js(`(async()=>{${wait}
          await wait(()=>document.querySelector('.navigation-menu:popover-open')).catch(()=>{throw Error('the ⋯ of the lowest document row did not open its menu')});
          const menu=document.querySelector('.navigation-menu:popover-open'),more=${lowRow}.querySelector(':scope > .navigation-more');
          const m=menu.getBoundingClientRect(),t=more.getBoundingClientRect();
          if(m.left<t.right&&m.right>t.left&&m.top<t.bottom&&m.bottom>t.top)throw Error('the menu of a row low in the list covers its own ⋯: menu '+Math.round(m.top)+'–'+Math.round(m.bottom)+', ⋯ '+Math.round(t.top)+'–'+Math.round(t.bottom));
          if(m.top<0||m.bottom>innerHeight)throw Error('the menu of a row low in the list leaves the window');
        })()`);
        await pressMore();
        await js(
          `(async()=>{${wait}await wait(()=>!document.querySelector('.navigation-menu:popover-open')).catch(()=>{});if(document.querySelector('.navigation-menu:popover-open')||document.querySelector('dialog[open]'))throw Error('pressing the ⋯ of a low row again did not just close its menu')})()`,
        );
        win.setSize(1200, 850);
        await js(`(async()=>{${wait}
          if(document.querySelector('body > header')||document.querySelector('main').getBoundingClientRect().top!==0)throw Error('top bar still shown');
          $('view-menu').click();
          await wait(()=>$('open-macros').offsetParent&&$('open-memos').offsetParent&&$('ui-language').offsetParent);
          if(!$('settings-dialog').open)throw Error('the gear did not open the settings screen');
          const macroNav=document.querySelector('.settings-nav [data-section="AI 매크로"]');
          if(!macroNav||!document.querySelector('.settings-section[data-section="AI 매크로"] #open-macros'))throw Error('AI macros is not its own settings section');
          $('open-macros').click();
          await wait(()=>$('macros-dialog').open);
          if(!$('settings-dialog').open)throw Error('opening macros closed the settings screen');
          $('macros-dialog').querySelector('.macro-close').click();
          await wait(()=>!$('macros-dialog').open);
          if(!$('settings-dialog').open)throw Error('closing macros closed the settings screen');
          $('settings-dialog').close();
        })()`);
        console.log(
          JSON.stringify({
            result: "pass",
            dir,
            checks: [
              "no top bar above the main area",
              "AI macros has its own settings section and its window opens over the settings, which stay open after it closes",
              "Jira ticket next to the Work name and search by ticket or title",
              "work/session/document ordering",
              "foreign drop rejected",
              "drag survives refresh",
              "no document or folder hiding",
              "new version does not inherit its state",
              "document status badge marks AI records and opens its evidence",
              "one goal document follows its latest version",
              "reload persistence",
              "Work isolation",
              "document folders: update time, collapse, ungroup; a rename takes the documents saved into the folder while its name was being typed, and a 40-character folder name stays inside the document menu",
              "document kind filter kept per Work",
              "obsolete document folds into retired documents",
              "a kind filter whose button disappeared no longer filters, and a retired goal reads as no goal",
              "document purpose under its name",
              "1200/700px",
              "the menu of a row low in the list opens clear of its ⋯, and pressing ⋯ again only closes it",
              "백로그 sits under 결재판, folds every Work's backlog Tasks into Work groups like 결재판 with their last change, opens the card and the board, and switches off in 메뉴 선택",
            ],
          }),
        );
        clearTimeout(timer);
        app.quit();
      } catch (error) {
        console.error(error);
        clearTimeout(timer);
        app.exit(1);
      }
    });
  });
  require("../dist/apps/desktop/main");
})().catch((error) => {
  console.error(error);
  app.exit(1);
});
