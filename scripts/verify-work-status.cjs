require("./hidden-windows.cjs");
const { app } = require("electron");
const { mkdtempSync, existsSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-work-status-ui-"));
process.env.JIPSA_DATA_DIR = dataDir;
const timeout = setTimeout(() => app.exit(1), 170000);
app.once("browser-window-created", (_, win) => {
  win.webContents.once("did-finish-load", async () => {
    try {
      const result = await win.webContents.executeJavaScript(`(async()=>{
        const wait=async(p)=>{for(let i=0;i<960;i++){if(await p())return;await new Promise(r=>setTimeout(r,30));}throw Error('Timed out: '+$('alert').textContent)};
        await wait(()=>build);
        const {chooseSessionWork}=await import('./conversations/first-message.js');
        const {workStatuses,workStatusRules}=await import('./packages/works/shared.js');
        const {work}=await rpc('create_work',{title:'상태 검증 업무',brief:'완료와 보류는 세션·문서를 변경하지 않습니다.',references:[]});
        const {session}=await rpc('session',{agent:'claude',cwd:${JSON.stringify(dataDir)},work_id:work.id});
        await rpc('task_add',{work_id:work.id,title:'답을 기다리는 카드',criteria:'c'});
        const [task]=(await rpc('task_list',{work_id:work.id})).tasks;
        await rpc('task_edit',{...task,...task.record,work_id:work.id,blocked:'어느 쪽으로 할까요?'});
        const asking=async()=>(await rpc('task_attention')).tasks.some(t=>t.work_id===work.id);
        if(!(await asking()))throw Error('a flagged card is not in 결재판');
        chooseWork(work.id);await refresh();
        for(const status of ['paused','done','active']) {
          const rowBefore=document.querySelector('.work-row[data-work="'+work.id+'"]');
          rowBefore.querySelector('.work-state').click();
          const options=rowBefore.querySelectorAll('[role=menuitemradio]');
          options[workStatuses.indexOf(status)].click();
          await wait(()=>listing.works.find(w=>w.id===work.id).status===status);
          const row=document.querySelector('.work-row[data-work="'+work.id+'"]');
          chooseSessionWork('');
          if ([...$("session-work").options].some(option=>option.value===work.id)!==workStatusRules[status].pickable) throw Error("the new conversation picker ignores Work status");
          if((status==='done')!==!!row.closest('#completed-works'))throw Error('wrong work group: '+status);
          if((status==='paused')!==!!row.closest('#paused-works'))throw Error('wrong work group: '+status);
          if((status==='active')!==(await asking()))throw Error('결재판 shows the cards of an active Work only: '+status);
          if(!listing.sessions.some(s=>s.id===session.id&&s.work_id===work.id))throw Error('lost session');
        }
        {const row=()=>document.querySelector('.work-row[data-work="'+work.id+'"]');
          row().querySelector('.work-state').click();
          const menu=document.querySelector('.navigation-menu:popover-open'),paused=menu.querySelectorAll('[role=menuitemradio]')[workStatuses.indexOf('paused')].textContent;
          const current=listing.works.find(w=>w.id===work.id);
          await rpc('work_status',{work_id:work.id,version:current.version,status:'paused'});
          await refresh();
          await wait(()=>!menu.matches(':popover-open')&&row().querySelector('.work-state').textContent===paused);
          await rpc('work_status',{work_id:work.id,version:current.version+1,status:'active'});
          await refresh();}
        error(Error('an error on screen'));
        return { workStates:true, completedGroup:true, restore:true, sessionPreserved:true };
      })()`);
      if (existsSync(join(dataDir, "logs")))
        throw Error("the app wrote a log folder");
      for (const width of [1200, 700]) {
        win.setSize(width, 800);
        await win.webContents.executeJavaScript(
          "if(document.documentElement.scrollWidth>innerWidth)throw Error('overflow')",
        );
      }
      console.log(JSON.stringify({ ...result, noLogs: true, dataDir }));
      clearTimeout(timeout);
      app.quit();
    } catch (error) {
      console.error(error);
      clearTimeout(timeout);
      app.exit(1);
    }
  });
});
require("../dist/apps/desktop/main");
