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
    settle = await make("정산"),
    keep = await make("보관");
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
  tasks.flag(settle, 1, "어느 은행으로 보낼까요?");
  tasks.add(keep, { title: "언젠가 할 일", criteria: "c" });
  repo.update(
    "work_tasks",
    { work_id: keep, number: 1 },
    { status: "backlog", updated: Date.now() / 1000 - 20 * 86400 },
  );
  repo.update(
    "work_tasks",
    { work_id: pay, number: 2 },
    { updated: Date.now() / 1000 - 20 * 86400 },
  );
  const file = join(dataDir, "plan.md");
  writeFileSync(file, "# 설계");
  const plan = docs.register(settle, "plan", file);
  docs.favorite(settle, plan.document_id, true);
  for (const [title, minutes] of [
    ["방금 쓴 대화", 10],
    ["두 시간 전 대화", 120],
    ["그저께 대화", 2880],
  ]) {
    const id = (
      await space.dispatch("session", {
        agent: "claude",
        cwd: dataDir,
        work_id: pay,
        title,
      })
    ).session.id;
    repo.update(
      "sessions",
      { id },
      { title, last_used_at: Date.now() / 1000 - minutes * 60 },
    );
  }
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
          await wait(()=>build&&listing.works?.length===3,'the Works load');
          localStorage.removeItem('jipsa.recent.span');draw();
          const recent=()=>[...q('#recent-sessions-list').querySelectorAll('.session-name')].map(n=>n.textContent);
          await wait(()=>recent().join()==='방금 쓴 대화','recent conversations list those used in the last hour by default: '+recent());
          assert(q('#recent-sessions-count').textContent==='1'&&q('#recent-sessions-list .recent-item small')?.textContent.startsWith('결제 알림 · '),'the section counts them and names the Work of each');
          {const s=listing.sessions.find(x=>x.title==='방금 쓴 대화'),was={runtime:s.runtime,activity:s.activity};Object.assign(s,{runtime:'running',activity:{state:'waiting',step:null,since:Date.now()/1000-3600}});draw();
          const dot=q('#recent-sessions-list .recent-item .status-dot');Object.assign(s,was);draw();
          assert(dot?.classList.contains('turn'),'a conversation waiting on the person shows the same 내 차례 dot in recent conversations as in the Work list: '+dot?.className);}
          const spans=()=>[...q('#recent-sessions-list .recent-spans').children];
          const opened=q('#recent-sessions').open;spans()[1].click();
          assert(recent().join()==='방금 쓴 대화,두 시간 전 대화'&&q('#recent-sessions').open===opened&&localStorage.getItem('jipsa.recent.span')==='3','choosing 3시간 widens the list, newest first, keeps the fold as it was and is remembered');
          assert(q('#quick').lastElementChild===q('#recent-sessions'),'the recent conversations sit last in quick view, right above 업무');
          q('#recent-sessions > summary').click();
          assert(q('#recent-sessions').open!==opened,'the section folds and unfolds from its title');
          q('#recent-sessions > summary').click();
          q('#quick-choose').click();
          const choice=q('#quick-options input[value="recent-sessions"]');choice.click();
          assert(q('#recent-sessions').hasAttribute('data-off')&&getComputedStyle(q('#recent-sessions')).display==='none','the quick menu can turn the section off');
          choice.click();q('#quick-choose').click();
          assert(!q('#recent-sessions').hasAttribute('data-off'),'and back on');
          spans()[0].click();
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
          localStorage.removeItem('jipsa.glance.show');
          q('#open-glance').click();
          await wait(()=>!page.hidden&&page.querySelector('#glance .fold-row.work'),'the glance entry opens the page with one row per Work');
          await wait(()=>q('#agent-label').textContent==='주간 보고','the title line names the page');
          const works=()=>all('#glance .fold-row.work').map(r=>r.querySelector('.fold-name').firstChild.textContent+'|'+r.querySelector('.fold-sub').textContent+'|'+r.querySelector('.fold-num').textContent);
          assert(JSON.stringify(works())==='["결제 알림|알림 스토리 · 진행 중 1 · 시작 전 1|0 / 2","정산|정산 파일 · 시작 전 1|0 / 1"]','each Work names its main Story and what is left, and counts done over changed cards without the cancelled one: '+JSON.stringify(works()));
          const stats=()=>all('#glance .fold-stat').map(s=>s.textContent).join('|');
          assert(stats()==='2업무|3바뀐 카드 전체|0완료|1진행 중|3남음','the numbers on top count Works and changed cards: '+stats());
          q('#glance .fold-row.work').click();
          await wait(()=>all('#glance .fold-row.story').length===2,'a Work opens into its Stories in place');
          assert(JSON.stringify(all('#glance .fold-row.story .fold-name').map(n=>n.textContent))==='["알림 스토리","스토리 없음"]','Stories come first and cards without a Story last');
          all('#glance .fold-row.story')[1].click();
          const lines=()=>all('#glance .fold-card').map(c=>c.querySelector('.fold-mark').textContent+' '+c.querySelector('small').textContent+' '+c.querySelector('.fold-title').textContent);
          await wait(()=>lines().length===2,'a Story opens into its cards in place');
          assert(JSON.stringify(lines().sort())==='["× #5 안 하기로 한 일","◐ #1 재시도 설정"]'&&q('#glance .fold-card.cancelled small').textContent==='#5','each card shows its status mark, and a cancelled card is struck through: '+JSON.stringify(lines()));
          assert(!page.textContent.includes('오래된 일'),'cards changed before the period are left out');
          all('#glance .fold-stat')[3].click();
          await wait(()=>JSON.stringify(lines())==='["◐ #1 재시도 설정"]','the 진행 중 number keeps only cards in progress or in review');
          all('#glance .fold-stat')[4].click();
          await wait(()=>JSON.stringify(lines())==='["◐ #1 재시도 설정"]','the 남음 number keeps only cards still to do');
          all('#glance .fold-stat')[4].click();
          await wait(()=>lines().length===2,'pressing it again shows all');
          page.querySelector('.glance-bar .glance-view [data-view="all"]').click();
          await wait(()=>lines().includes('○ #2 오래된 일미진행'),'전체 보기 adds the open cards of those Works not touched in the period, marked 미진행: '+JSON.stringify(lines()));
          assert(stats()==='2업무|4전체|0완료|1진행 중|4남음'&&q('#glance .fold-row.work .fold-num small').textContent==='미진행 1','the numbers and the Work row count the untouched card: '+stats());
          page.querySelector('.glance-bar .glance-view [data-view="changed"]').click();
          await wait(()=>!page.textContent.includes('오래된 일'),'바뀐 카드만 leaves it out again');
          const pick=page.querySelector('.glance-bar select');
          assert(pick.value==='14','the period starts at two weeks');
          pick.value='28';pick.dispatchEvent(new Event('change'));
          await wait(()=>page.textContent.includes('오래된 일'),'a longer period brings older cards in');
          q('#glance .fold-stat').click();
          await wait(()=>!q('#glance .fold-row.story'),'the 업무 number folds every Work');
          const doc=page.querySelector('.glance-document');
          assert(doc&&doc.textContent.startsWith('★ plan')&&doc.textContent.includes('정산'),'a starred document of any Work is listed with its Work');
          doc.click();
          await wait(()=>page.hidden&&selectedDocument?.document_id===${JSON.stringify(plan.document_id)},'a favourite opens its document and leaves the page');
          q('#open-glance').click();
          await wait(()=>!page.hidden&&q('#glance .fold-row.work'),'the page opens again');
          q('#glance .fold-row.work').click();
          await wait(()=>q('#glance .fold-detail'),'the Work opens again');
          all('#glance .fold-detail')[1].click();
          await wait(()=>q('#glance .glance-crumb')&&page.querySelectorAll('.glance-row').length===3,'자세히 opens the Story on its own page as a list');
          assert(q('#glance h2').textContent==='스토리 없음'&&q('#glance .glance-crumb').textContent==='← 주간 보고 · 결제 알림','the page names the Story and the way back');
          assert([...page.querySelectorAll('.glance-row')].some(r=>r.textContent.includes('왜 운영 중에 못 바꾼다')),'a row shows why the card exists');
          page.querySelector('.glance-view [data-view="board"]').click();
          await wait(()=>page.querySelectorAll('.glance-columns .task-card').length===3,'the Story page can show a board');
          assert(localStorage.getItem('jipsa.glance.view')==='board','the chosen view is remembered');
          page.querySelector('.glance-columns .task-card').click();
          await wait(()=>q('dialog[open]'),'a card opens from the page');
          assert(!page.hidden,'opening a card keeps the page');
          q('dialog[open]').close();
          page.querySelector('.glance-view [data-view="list"]').click();
          q('#glance .glance-back').click();
          await wait(()=>q('#glance .fold-row.work')&&!q('#glance .glance-crumb'),'the way back returns to the report');
          all('#glance .fold-row.work')[1].click();
          await wait(()=>all('#glance .fold-detail').length===3,'the second Work opens too');
          all('#glance .fold-detail')[2].click();
          await wait(()=>q('#glance .glance-crumb')?.textContent.endsWith('정산'),'the Story page of the other Work opens');
          all('#glance .glance-crumb .glance-back')[1].click();
          await wait(()=>page.hidden&&q('#task-board-title').textContent==='정산','the Work name on the Story page goes to that Work board');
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
          await refreshMyDecisions();await refreshCardLists();
          {const host=q('#in-progress'),rows=all('#in-progress .backlog-item').map(b=>b.querySelector('.decision-title').textContent);
          if(host.hidden||host.previousElementSibling!==q('#open-daily')||host.nextElementSibling!==q('#my-decisions')||JSON.stringify(rows)!=='["#1 재시도 설정"]')throw Error('진행 중 sits above 결재판 with only cards in progress or in review: '+JSON.stringify(rows));}
          const folded=q('#my-decisions').open;
          for(const id of ['my-decisions','backlog']){const button=q('#'+id+' .glance-big'),big=button.getBoundingClientRect(),before=[...button.parentElement.children].filter(e=>e!==button&&e.textContent).at(-1).getBoundingClientRect();assert(big.left-before.right<12,id+' keeps its numbers next to the big-view button at the right: '+Math.round(big.left-before.right)+'px apart');}
          q('#my-decisions .glance-big').click();
          await wait(()=>!page.hidden&&q('#glance h2')?.textContent==='결재판'&&q('#glance .fold-row.work'),'the big-view button beside 결재판 opens it on the right');
          assert(q('#my-decisions').open===folded&&q('#agent-label').textContent==='결재판','the button does not fold the left list, and the title line names the page');
          assert(all('#glance .fold-stat').map(s=>s.textContent).join('|')==='1업무|1전체|1답 기다림|0확인하면 끝남'&&!q('#glance .fold-bar')&&!q('#glance .glance-bar select'),'결재판 counts what waits for an answer and what only needs a check, with no period: '+all('#glance .fold-stat').map(s=>s.textContent).join('|'));
          q('#glance .fold-row.work').click();
          await wait(()=>q('#glance .fold-card'),'a Work opens straight into its cards');
          assert(q('#glance .fold-card .fold-mark').textContent==='?'&&q('#glance .fold-card .fold-title').textContent==='정산 파일','a card waiting for an answer is marked ?');
          q('#backlog .glance-big').click();
          await wait(()=>q('#glance h2')?.textContent==='백로그'&&q('#glance .fold-row.work'),'the big-view button beside 백로그 opens it');
          assert(all('#glance .fold-stat').map(s=>s.textContent).join('|')==='1업무|1전체'&&q('#glance .fold-row.work .fold-name').firstChild.textContent==='보관','백로그 shows every backlog card however old');
          q('#glance .fold-row.work').click();
          await wait(()=>q('#glance .fold-detail'),'a backlog Work opens into its Stories');
          q('#glance .fold-detail').click();
          await wait(()=>q('#glance .glance-crumb')?.textContent==='← 백로그 · 보관'&&all('#glance .glance-row').length===1,'a backlog Story opens on its own page');
          q('#in-progress .glance-big').click();
          await wait(()=>q('#glance h2')?.textContent==='진행 중'&&q('#glance .fold-row.work'),'the big-view button beside 진행 중 opens it');
          assert(all('#glance .fold-stat').map(s=>s.textContent).join('|')==='1업무|1전체'&&q('#glance .fold-row.work .fold-name').firstChild.textContent==='결제 알림','진행 중 shows only the cards in progress or in review: '+all('#glance .fold-stat').map(s=>s.textContent).join('|'));
          q('#open-glance').click();
          await wait(()=>q('#glance h2')?.textContent==='주간 보고','the weekly report entry goes back to the report');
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
              "the weekly report folds Work, Story and card in place, with status marks and counts",
              "the numbers on top filter by status, and 전체 보기 adds untouched open cards as 미진행",
              "a Story page opens from 자세히 as a list or a board, with ways back to the report and the Work board",
              "starred documents of every Work are listed and open",
              "a star or a fold in the left list keeps the page; choosing a Work leaves it",
              "결재판 and 백로그 open large from a button beside their titles, folded by Work",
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
