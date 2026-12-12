require("./hidden-windows.cjs");
const { app } = require("electron");
const { taskStatuses } = require("../dist/packages/tasks/shared");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { execFileSync } = require("node:child_process");
const { tmpdir } = require("node:os");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-glance-"));
process.env.JIPSA_DATA_DIR = dataDir;
writeFileSync(join(dataDir, "language.json"), '"ko"');
const timeout = setTimeout(() => app.exit(1), 170000);
const helpers = `
  const wait=async(p,msg)=>{for(let i=0;i<900;i++){if(await p())return;await new Promise(r=>setTimeout(r,30));}throw Error('Timed out: '+msg);};
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  const q=(s)=>document.querySelector(s),all=(s)=>[...document.querySelectorAll(s)];
  const reminders=()=>all('#reminders-list .reminder').map(r=>r.textContent);
  const saved=async(text)=>(await rpc('memo_list')).notes.find(n=>n.content.includes(text));
`;
const day = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
};
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const {
    Workspace,
    WorkTasks,
    WorkDocuments,
  } = require("../dist/packages/application");
  const repo = new SqliteRepository(join(dataDir, "work.db"));
  const space = new Workspace(repo),
    tasks = new WorkTasks(repo),
    docs = new WorkDocuments(repo);
  const make = async (title) =>
    (await space.dispatch("create_work", { title, brief: "b", references: [] }))
      .work.id;
  const pay = await make("결제 알림"),
    settle = await make("정산");
  tasks.add(pay, {
    title: "재시도 설정",
    criteria: "c",
    why: "운영 중에 못 바꾼다",
  });
  tasks.add(pay, { title: "오래된 일", criteria: "c" });
  tasks.add(pay, { title: "알림 스토리", criteria: "c", kind: "story" });
  tasks.add(pay, { title: "스토리 안 카드", criteria: "c", story: 3 });
  tasks.add(pay, { title: "안 하기로 한 일", criteria: "c" });
  tasks.add(settle, { title: "정산 파일", criteria: "c", important: true });
  tasks.move(pay, 1, "doing", "시작", "cli");
  tasks.move(pay, 5, "cancelled", "안 함", "user");
  repo.update(
    "work_tasks",
    { work_id: pay, number: 2 },
    { updated: Date.now() / 1000 - 20 * 86400 },
  );
  const file = join(dataDir, "plan.md");
  writeFileSync(file, "# 설계");
  const plan = docs.register(settle, "plan", file);
  docs.favorite(settle, plan.document_id, true);
  await space.dispatch("memo_save", { content: "날짜 없는 메모" });
  await space.dispatch("memo_save", {
    content: "지난 리마인더",
    remind_on: day(-2),
  });
  await space.dispatch("memo_save", {
    content: "오늘 리마인더",
    remind_on: day(0),
  });
  repo.close();
  app.once("browser-window-created", (_event, win) => {
    win.webContents.once("did-finish-load", async () => {
      try {
        const js = (code) =>
          win.webContents.executeJavaScript(
            `(async () => {${helpers}${code}})()`,
          );
        await js(`
          await wait(()=>build&&listing.works?.length===2,'the Works load');
          await refreshMemos();
          await wait(()=>reminders().length===2,'memos with a date show under reminders');
          assert(!q('#reminders').hidden&&q('#reminders-count').textContent==='2','the reminders section counts them');
          assert(reminders()[0]==='D+2지난 리마인더'&&reminders()[1]==='오늘오늘 리마인더','reminders come by date with the days left, and a memo without a date is not one');
        `);
        execFileSync(
          process.execPath,
          [
            join(__dirname, "../dist/apps/cli/index.js"),
            join(dataDir, "work.db"),
            "",
            "memo",
            "add",
            "AI가 건 리마인더",
            "--remind",
            day(3),
          ],
          { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } },
        );
        await js(`
          await refreshMemos();
          await wait(()=>reminders().length===3&&reminders()[2]==='D-3AI가 건 리마인더','a reminder the AI adds with --remind shows up');
          const tick=()=>q('#reminders-list .reminder-check').click(),pop=()=>q('#reminder-undone');
          tick();
          await wait(async()=>(await saved('지난 리마인더')).status==='done'&&reminders().length===2&&!pop().hidden,'ticking a reminder marks the memo done, takes it off the list and offers undo above the list');
          assert(pop().textContent==='처리 완료 · 지난 리마인더되돌리기','the undo message says which reminder was ticked');
          const box=pop().getBoundingClientRect(),list=q('#reminders-list').getBoundingClientRect();
          assert(box.bottom<=list.top+40&&Math.abs(box.left-list.left)<3,'the undo message sits just above the reminders list');
          pop().querySelector('button').click();
          await wait(async()=>(await saved('지난 리마인더')).status==='open'&&reminders().length===3&&pop().hidden,'undo brings the reminder back');
          tick();
          await wait(()=>!pop().hidden&&reminders().length===2,'the reminder is ticked again');
          window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyZ',key:'z',metaKey:/Mac/.test(navigator.platform),ctrlKey:!/Mac/.test(navigator.platform),bubbles:true,cancelable:true}));
          await wait(async()=>(await saved('지난 리마인더')).status==='open'&&reminders().length===3,'the undo shortcut brings it back too');
          tick();
          await wait(()=>!pop().hidden,'the reminder is ticked a third time');
          await new Promise(r=>setTimeout(r,3000));
          await wait(()=>pop().hidden&&reminders().length===2,'after a moment the undo message goes away');
          q('#reminders-list .reminder-open').click();
          await wait(()=>q('#memos-dialog').open,'clicking a reminder opens it in the notepad');
          [...q('#memos-dialog').querySelectorAll('button')].find(b=>b.textContent==='＋ 메모').click();
          await wait(()=>q('#new-memo-content'),'the new memo form opens');
          q('#new-memo-content').value='메모장에서 건 리마인더';
          q('#new-memo-remind').value='${day(5)}';
          [...q('#memos-dialog').querySelectorAll('button')].find(b=>b.textContent==='붙이기').click();
          await wait(()=>reminders().length===3&&reminders()[2]==='D-5메모장에서 건 리마인더','a memo given a date in the notepad becomes a reminder');
          q('#memos-dialog [data-filter="remind"]').click();
          await wait(()=>q('#memos-dialog [data-filter="remind"]').getAttribute('aria-selected')==='true'&&document.querySelectorAll('#memos-dialog .memo-note').length===4,'the notepad lists every memo with a date, ticked or not, in its own tab');
          q('#memos-dialog .memo-close').click();

          const page=q('#glance');
          assert(page.hidden,'the glance page starts closed');
          q('#open-glance').click();
          await wait(()=>!page.hidden&&page.querySelector('.glance-columns .task-card'),'the glance entry opens the page with a board');
          await wait(()=>q('#agent-label').textContent==='주간 보고','the title line names the page');
          const column=(status)=>[...page.querySelectorAll('.task-column[data-status="'+status+'"] .task-card')].map(c=>c.querySelector('.task-title').textContent+'|'+c.querySelector('.glance-sub').textContent);
          const statuses=all('#glance .task-column').map(c=>c.dataset.status);
          assert(statuses.join()==='${taskStatuses.filter((status) => status !== "cancelled").join()}','the weekly board has a column for each active status and done');
          const sub=(title)=>[...page.querySelectorAll('.task-card')].find(c=>c.querySelector('.task-title').textContent===title);
          assert(JSON.stringify(column('doing'))==='["재시도 설정|결제 알림 ↗스토리 없음"]','a card without a Story sits in its status column with its Work and says it has no Story');
          assert(sub('스토리 안 카드').querySelector('.glance-story').textContent==='스토리 #3 · 알림 스토리','a card in a Story names the Story');
          assert(sub('알림 스토리').querySelector('.task-type').textContent==='스토리'&&!sub('알림 스토리').querySelector('.glance-story'),'a Story is marked as one');
          assert(sub('정산 파일').querySelector('.glance-work').textContent==='정산 ↗','cards of every Work show their Work');
          page.querySelector('.glance-kind [data-kind="story"]').click();
          assert(page.querySelectorAll('.task-card').length===1&&sub('알림 스토리'),'the Story filter keeps only Stories');
          page.querySelector('.glance-kind [data-kind="task"]').click();
          assert(page.querySelectorAll('.task-card').length===3&&!sub('알림 스토리'),'the card filter keeps only cards');
          page.querySelector('.glance-kind [data-kind="all"]').click();
          assert(!page.textContent.includes('오래된 일')&&!page.textContent.includes('안 하기로 한 일'),'cards changed before the period and cancelled cards are left out');
          const pick=page.querySelector('.glance-bar select');
          assert(pick.value==='14','the period starts at two weeks');
          pick.value='28';pick.dispatchEvent(new Event('change'));
          await wait(()=>page.textContent.includes('오래된 일'),'a longer period brings older cards in');
          page.querySelector('.glance-view [data-view="list"]').click();
          await wait(()=>page.querySelectorAll('.glance-row').length===5,'the list shows the same cards as rows');
          assert([...page.querySelectorAll('.glance-row')].some(r=>r.textContent.includes('왜 운영 중에 못 바꾼다')),'a row shows why the card exists');
          const long=[...page.querySelectorAll('.glance-row')].find(r=>r.querySelector('.glance-story')),name=long.querySelector('.glance-story');
          name.textContent='스토리 #3 · '+'아주 긴 스토리 이름 '.repeat(8);
          {const box=long.querySelector('.glance-sub').getBoundingClientRect(),at=name.getBoundingClientRect();assert(at.left>=box.left-1&&at.right<=box.right+1,'a long Story name stays inside its own column: '+[at.left,at.right,box.left,box.right].join(' '));}
          page.querySelector('.glance-tabs [data-status="todo"]').click();
          await wait(()=>page.querySelectorAll('.glance-row').length===4,'a status tab keeps only that status');
          assert(localStorage.getItem('jipsa.glance.view')==='list','the chosen view is remembered');
          const doc=page.querySelector('.glance-document');
          assert(doc&&doc.textContent.startsWith('★ plan')&&doc.textContent.includes('정산'),'a starred document of any Work is listed with its Work');
          page.querySelector('.glance-row').click();
          await wait(()=>q('dialog[open]'),'a card opens from the page');
          assert(!page.hidden,'opening a card keeps the page');
          q('dialog[open]').close();
          doc.click();
          await wait(()=>page.hidden&&selectedDocument?.document_id===${JSON.stringify(plan.document_id)},'a favourite opens its document and leaves the page');
          q('#open-glance').click();
          await wait(()=>!page.hidden&&page.querySelector('.glance-work'),'the page opens again');
          [...page.querySelectorAll('.glance-work')].find(w=>w.textContent==='정산 ↗').click();
          await wait(()=>page.hidden&&q('#task-board-title').textContent==='정산','the Work name on a card goes to that Work board');
          q('#open-glance').click();
          await wait(()=>!page.hidden,'the page opens once more');
          const star=()=>q('#work-document-list .document-favorite');
          q('.work-row[data-work=${JSON.stringify(settle)}] .fold').click();
          assert(!page.hidden,'unfolding a Work in the left list keeps the page');
          await wait(()=>star()?.getAttribute('aria-pressed')==='true','the left list shows the starred document of the Work');
          star().click();
          await wait(()=>star().getAttribute('aria-pressed')==='false','the star in the left list turns off');
          assert(!page.hidden,'a star in the left list keeps the page');
          q('#work-list .item').click();
          await wait(()=>page.hidden&&q('#agent-label').textContent!=='주간 보고','choosing a Work leaves the page');
          localStorage.setItem('jipsa.view.glancePeriod','7');
        `);
        console.log(
          JSON.stringify({
            result: "pass",
            dataDir,
            scenarios: [
              "memos with a date show under reminders in the left list, by date",
              "the AI adds a reminder with jipsa memo add --remind",
              "ticking a reminder marks the memo done",
              "the notepad sets a reminder date on a new memo",
              "the glance page shows recent cards of every Work by status",
              "the period and the board or list view can be changed",
              "starred documents of every Work are listed and open",
              "a star or a fold in the left list keeps the page; choosing a Work leaves it",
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
