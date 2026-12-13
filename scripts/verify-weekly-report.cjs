require("./hidden-windows.cjs");
const { app } = require("electron");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-weekly-"));
process.env.JIPSA_DATA_DIR = dataDir;
writeFileSync(join(dataDir, "language.json"), '"ko"');
const timeout = setTimeout(() => app.exit(1), 170000);
const helpers = `
  const wait=async(p,msg)=>{for(let i=0;i<1200;i++){if(await p()){window.passed=msg;return;}await new Promise(r=>setTimeout(r,25));}throw Error('Timed out: '+msg);};
  const assert=(ok,msg)=>{if(!ok)throw Error(msg);window.passed=msg};
  const q=(s)=>document.querySelector(s),all=(s)=>[...document.querySelectorAll(s)];
  const page=q('#glance'),dialog=q('#task-dialog');
  const kind=(k)=>page.querySelector('.glance-kind [data-kind="'+k+'"]').click();
  const view=(v)=>page.querySelector('.glance-view [data-view="'+v+'"]').click();
  const titles=()=>all('#glance .glance-row .glance-title').map(t=>t.firstChild.textContent+[...t.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join('').trim());
  const row=(text)=>all('#glance .glance-row').find(r=>r.textContent.includes(text));
  const iso=(d)=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
`;
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const {
    Workspace,
    WorkTasks,
    WorkDeploys,
  } = require("../dist/packages/application");
  const repo = new SqliteRepository(join(dataDir, "work.db"));
  const space = new Workspace(repo),
    tasks = new WorkTasks(repo),
    deploys = new WorkDeploys(repo);
  const pay = (
    await space.dispatch("create_work", {
      title: "결제 알림",
      brief: "b",
      references: [],
    })
  ).work.id;
  tasks.add(pay, { title: "알림 스토리", criteria: "c", kind: "story" });
  tasks.add(pay, { title: "묶어 보내기", criteria: "c", story: 1 });
  tasks.add(pay, { title: "두 번 가는 문제", criteria: "c", story: 1 });
  tasks.add(pay, { title: "문구 정리", criteria: "c" });
  tasks.add(pay, { title: "설정으로 빼기", criteria: "c" });
  tasks.add(pay, { title: "오래된 일", criteria: "c" });
  tasks.add(pay, { title: "남의 PR 보기", criteria: "c", type: "review" });
  const pr = (n, ...urls) => tasks.note(pay, n, { prs: urls });
  pr(
    2,
    "https://github.com/acme/payment-api/pull/418",
    "https://github.com/acme/web/pull/1042",
  );
  tasks.note(pay, 2, {
    pr_states: [["https://github.com/acme/payment-api/pull/418", "approved"]],
  });
  pr(3, "https://github.com/acme/notifier/pull/91");
  tasks.note(pay, 4, { type: "dev", note: "표현 검토" });
  tasks.flag(pay, 4, "문구를 바꿀까요?");
  pr(7, "https://github.com/acme/billing/pull/77");
  tasks.note(pay, 3, { merged: ["notifier@abc1234"] });
  pr(5, "https://github.com/acme/payment-api/pull/412");
  deploys.add(pay, 5, {
    name: "11-10 배포",
    services: [
      { service: "api", step: 1, merge_commit: "c0ffee1" },
      { service: "notifier", step: 2, merge_commit: "beef123" },
    ],
  });
  deploys.markServices(
    deploys.named("11-10 배포"),
    ["api", "notifier"],
    "deployed",
  );
  await space.dispatch("memo_save", {
    content: "PM 확인 뒤",
    work_id: pay,
    task: 4,
  });
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const base = midnight.getTime() / 1000;
  for (const number of [1, 2, 3, 4, 5])
    repo.update(
      "work_tasks",
      { work_id: pay, number },
      {
        updated: base + (10 - number) * 60,
        created: base - (10 - number) * 60,
      },
    );
  repo.update(
    "work_tasks",
    { work_id: pay, number: 6 },
    { updated: base - 40 * 86400, created: base - 41 * 86400 },
  );
  repo.update(
    "work_tasks",
    { work_id: pay, number: 7 },
    { updated: base - 400 * 86400, created: base - 401 * 86400 },
  );
  repo.close();
  app.once("browser-window-created", (_event, win) => {
    win.webContents.once("did-finish-load", async () => {
      try {
        const js = (code) =>
          win.webContents.executeJavaScript(
            `(async () => {${helpers}${code}})()`,
          );
        await js(`
          await wait(()=>build&&listing.works?.length===1,'the Work loads');
          await refreshOpenPrs();
          assert(q('#open-glance').textContent==='주간 보고','the entry in the left list is named');
          q('#open-glance').click();
          await wait(()=>!page.hidden&&q('#agent-label').textContent==='주간 보고'&&page.querySelector('h2')?.textContent==='주간 보고','the entry opens the report under its name');
          view('list');
          await wait(()=>all('#glance .glance-row').length===5,'the list shows the cards of the period');
          assert(all('#glance .glance-kind button').map(b=>b.textContent).join('|')==='전체|스토리|카드|스토리 없는 카드|메모 붙은 카드|PR 있는 카드|개발 카드|리뷰 카드','the filter offers Stories, cards, cards without a Story, with a note, with a PR and code changes');
          assert(!page.querySelector('.glance-cards'),'with everything shown no Story offers to open its cards');
          assert(row('알림 스토리').querySelector('.task-type.story')&&getComputedStyle(row('알림 스토리').querySelector('.task-type')).backgroundColor!==getComputedStyle(row('알림 스토리').querySelector('.glance-status')).backgroundColor,'the Story mark has its own colour');
          assert(row('문구 정리').querySelector('.task-caution')?.title==='표현 검토'&&row('문구 정리').querySelector('.task-flag'),'weekly rows show both notes and questions');
          const chips=()=>all('#glance .glance-row').map(r=>r.querySelector('.glance-title .pr-state')?.textContent??'');
          assert(JSON.stringify(chips())==='["Merge 전","Merge 전","Merge 됨","","배포됨 · 11-10 배포"]','a card with a PR carries its state in the list too, and a Story the least advanced state of its cards: '+JSON.stringify(chips()));
          const group=q('#glance .glance-group');
          assert(group&&all('#glance .glance-group').length===1&&[...group.querySelectorAll('.glance-row')].map(r=>r.querySelector('.glance-title small').textContent).join(',')==='#1,#2,#3'&&group.firstElementChild.querySelector('.task-type.story')&&!group.querySelector('.glance-story')&&['yellow','pink','sky','green','purple'].includes(group.dataset.color)&&row('문구 정리').parentElement.classList.contains('glance-list')&&row('문구 정리').querySelector('.glance-story'),'with everything shown a Story holds its cards in one coloured group without repeating its name, and a card without a Story stays a plain row');
          const paper=group.dataset.color;await globalThis.refreshGlance?.(true);assert(q('#glance .glance-group').dataset.color===paper,'a Story keeps its colour');
          kind('story');
          await wait(()=>all('#glance .glance-row').length===1,'the Story filter keeps Stories');
          const fold=()=>page.querySelector('.glance-cards');
          assert(fold().textContent==='카드 2⌄'&&fold().getAttribute('aria-expanded')==='false'&&!page.querySelector('.glance-tray'),'a Story has a button with the number of its cards, closed at first');
          fold().click();
          await wait(()=>page.querySelector('.glance-tray-row .glance-tray'),'pressing the button opens the cards under the Story');
          assert(!dialog.open,'the button does not open the Story card');
          assert(fold().getAttribute('aria-expanded')==='true'&&fold().textContent==='카드 2⌃','the open button says so');
          const lines=()=>all('#glance .glance-tray-line').map(l=>[l.querySelector('i').textContent,l.querySelector('small').textContent,l.querySelector('span').textContent,l.querySelector('.pr-state')?.textContent??''].join(' '));
          assert(JSON.stringify(lines())==='["○ #2 묶어 보내기 Merge 전","○ #3 두 번 가는 문제 Merge 됨"]','each card under the Story shows status, number, title and PR state: '+JSON.stringify(lines()));
          page.querySelector('.glance-tray-line').click();
          await wait(()=>dialog.open&&q('#task-dialog-title').textContent.startsWith('#2 '),'a card under the Story opens that card');
          const crumb=[...dialog.querySelectorAll('.paper-crumb-link')];
          assert(crumb.map(c=>c.firstChild.textContent).join('|')==='결제 알림|스토리 #1 알림 스토리','the card names its Work and its Story as places to go');
          crumb[1].click();
          await wait(()=>dialog.open&&q('#task-dialog-title').textContent.startsWith('#1 '),'the Story name opens the Story card');
          assert(dialog.querySelectorAll('.paper-crumb-link').length===1,'a Story card names only its Work');
          dialog.close();
          row('알림 스토리').click();
          await wait(()=>dialog.open&&q('#task-dialog-title').textContent.startsWith('#1 '),'the rest of the Story row still opens the Story card');
          dialog.close();
          fold().click();
          await wait(()=>!page.querySelector('.glance-tray'),'pressing the button again closes the cards');
          view('board');
          await wait(()=>page.querySelector('.task-card .glance-cards'),'on the board the Story card has the same button');
          page.querySelector('.task-card .glance-cards').click();
          await wait(()=>page.querySelectorAll('.task-card .glance-tray-line').length===2,'and opens its cards inside the Story card');
          assert(!dialog.open,'without opening the Story card');
          page.querySelectorAll('.task-card .glance-tray-line')[1].click();
          await wait(()=>dialog.open&&q('#task-dialog-title').textContent.startsWith('#3 '),'a line inside the Story card opens that card');
          dialog.querySelector('.paper-crumb-link').click();
          await wait(()=>!dialog.open&&page.hidden&&q('#task-board-title').textContent==='결제 알림'&&q('#task-columns [data-task="3"]'),'the Work name on a card goes to that card on the Work board');
          assert(q('#task-columns .task-story-kicker .task-important')?.title==='중요','a Story star does not promise permission before closure');
          assert(q('#task-columns .task-card[data-task="3"] .pr-state')?.textContent==='Merge 됨'&&q('#task-columns .task-card[data-task="5"] .pr-state')?.textContent==='배포됨','cards on the Work board carry their PR state');
          q('#open-glance').click();
          await wait(()=>!page.hidden,'the report opens again');
          view('list');kind('loose');
          await wait(()=>JSON.stringify(titles())==='["#4문구 정리","#5설정으로 빼기"]','cards without a Story: '+JSON.stringify(titles()));
          kind('memo');
          await wait(()=>JSON.stringify(titles())==='["#4문구 정리"]','cards with a note: '+JSON.stringify(titles()));
          kind('pr');
          await wait(()=>JSON.stringify(titles())==='["#2묶어 보내기","#3두 번 가는 문제","#5설정으로 빼기"]','cards with a PR, the finished one too: '+JSON.stringify(titles()));
          kind('code');
          await wait(()=>JSON.stringify(titles())==='["#2묶어 보내기","#3두 번 가는 문제","#4문구 정리","#5설정으로 빼기"]','code changes: a development card, cards with a PR or a merge: '+JSON.stringify(titles()));
          kind('task');
          const sort=()=>all('#glance .glance-bar select')[1];
          assert([...sort().options].map(o=>o.textContent).join('|')==='최근에 고친 순|오래 전에 고친 순|만든 순','the list can be sorted three ways');
          sort().value='old';sort().dispatchEvent(new Event('change'));
          await wait(()=>titles()[0]==='#5설정으로 빼기','oldest change first: '+JSON.stringify(titles()));
          sort().value='created';sort().dispatchEvent(new Event('change'));
          await wait(()=>titles()[0]==='#5설정으로 빼기'&&titles().at(-1)==='#2묶어 보내기','newest card first: '+JSON.stringify(titles()));
          sort().value='new';sort().dispatchEvent(new Event('change'));
          const period=()=>all('#glance .glance-bar select')[0];
          assert([...period().options].at(-1).textContent==='날짜 지정'&&!page.querySelector('.glance-range'),'the period offers dates of your own');
          const defaultPeriod=period().selectedOptions[0].textContent;
          period().value='custom';period().dispatchEvent(new Event('change'));
          await wait(()=>page.querySelectorAll('.glance-range input[type=date]').length===2,'choosing it shows a start and an end date');
          const [from,to]=page.querySelectorAll('.glance-range input');
          const dateLabel=i=>new Date(i.value+'T00:00:00').toLocaleDateString('ko-KR',{month:'numeric',day:'numeric'});
          assert(defaultPeriod.endsWith(dateLabel(from)+' ~ '+dateLabel(to)),'the default range labels match the calendar inputs');
          const d=(n)=>iso(new Date(Date.now()-n*86400000));
          from.value=d(45);from.dispatchEvent(new Event('change'));
          await new Promise(r=>setTimeout(r,300));
          assert(from.isConnected&&!titles().includes('#6오래된 일'),'a date still being typed changes nothing');
          from.dispatchEvent(new Event('blur'));
          await wait(()=>titles().includes('#6오래된 일'),'an earlier start brings older cards in');
          const end=()=>page.querySelectorAll('.glance-range input')[1];
          end().value=d(30);end().dispatchEvent(new Event('blur'));
          await wait(()=>JSON.stringify(titles())==='["#6오래된 일"]','an earlier end leaves newer cards out: '+JSON.stringify(titles()));
          {const start=()=>page.querySelectorAll('.glance-range input')[0];
            start().value=d(410);start().dispatchEvent(new Event('blur'));
            await wait(()=>titles().includes('#7남의 PR 보기')&&titles().includes('#6오래된 일'),'a start far back brings the old review card in: '+JSON.stringify(titles()));
            kind('review');
            await wait(()=>JSON.stringify(titles())==='["#7남의 PR 보기"]','review cards: only the card for looking at another person PR: '+JSON.stringify(titles()));
            kind('code');
            await wait(()=>!titles().length,'a review card with a PR is not a code change: '+JSON.stringify(titles()));
            kind('task');
            start().value=d(45);start().dispatchEvent(new Event('blur'));
            await wait(()=>JSON.stringify(titles())==='["#6오래된 일"]','the range is back: '+JSON.stringify(titles()));
            start().value='0025-01-01';start().dispatchEvent(new Event('blur'));
            await new Promise(r=>setTimeout(r,300));
            assert(start().value===d(45)&&JSON.stringify(titles())==='["#6오래된 일"]','a start date typed with a two-digit year is not taken and the box goes back to the date in use: '+start().value+' '+JSON.stringify(titles()));}
          const story=q('#open-prs-list .pr-story');
          assert(all('#open-prs-list .decision-item').length===2&&story.querySelector('.pr-state').textContent==='Merge 전'&&story.querySelector('.task-type.story')&&story.querySelector('.glance-cards').textContent.includes('카드 2')&&!q('#open-prs-list .glance-tray'),'the PR section shows a Story once, folded, with the least advanced state of its cards: '+q('#open-prs-list').textContent);
          assert(story.querySelector('.decision-title').getBoundingClientRect().width>80,'the Story row keeps room for its name beside the button: '+story.querySelector('.decision-title').getBoundingClientRect().width);
          story.querySelector('.glance-cards').click();
          await wait(()=>all('#open-prs-list .glance-tray-line').length===2,'the Story unfolds its cards');
          assert(all('#open-prs-list .glance-tray-line').map(l=>l.querySelector('.pr-state').textContent+' '+l.querySelector('small').textContent).join('|')==='Merge 전 #2|Merge 됨 #3','each card under the Story carries its own state');
          const picks=()=>all('#open-prs-list .pr-pick label').map(l=>l.textContent);
          assert(JSON.stringify(picks())==='["내 PR2","리뷰1"]'&&JSON.stringify(all('#open-prs-list .pr-group').map(g=>g.textContent))==='["내 PR","리뷰"]'&&q('#open-prs-count').textContent==='3','PR status splits my PRs and reviews under their own headings: '+JSON.stringify(picks()));
          all('#open-prs-list .pr-pick input')[0].click();
          await wait(()=>all('#open-prs-list .decision-item').length===1&&q('#open-prs-list .decision-title').textContent.startsWith('#7')&&q('#open-prs-count').textContent==='1'&&!q('#open-prs-list .pr-group'),'unchecking my PRs leaves only the reviews, and the count follows');
          all('#open-prs-list .pr-pick input')[0].click();
          await wait(()=>all('#open-prs-list .decision-item').length===2,'checking my PRs again brings them back');
          const roll=q('#open-prs .prs-roll');
          assert(roll.textContent==='명단 ›'&&!q('#open-prs').hidden,'the PR section in the left list offers the PR list');
          roll.click();
          await wait(()=>!page.hidden&&page.querySelector('h2')?.textContent==='PR 명단'&&q('#agent-label').textContent==='PR 명단','it opens the PR list page');
          const span=()=>all('#glance .glance-bar select')[0];
          span().value='14';span().dispatchEvent(new Event('change'));
          const prs=()=>all('#glance .pr-roll-row').map(r=>[r.querySelector('.pr-state').textContent,r.querySelector('.pr-roll-link').firstChild.textContent,r.querySelector('.pr-roll-card').textContent].join(' | '));
          await wait(()=>prs().length===4,'one line for each PR of the period: '+JSON.stringify(prs()));
          assert(JSON.stringify(prs())==='["Approved | payment-api #418 | #2묶어 보내기","Merge 전 | web #1042 | #2묶어 보내기","Merge 됨 | notifier #91 | #3두 번 가는 문제","배포됨 · 11-10 배포 | payment-api #412 | #5설정으로 빼기"]','each PR says its state, repository and number, and card: '+JSON.stringify(prs()));
          assert(page.querySelector('.pr-day').textContent.endsWith('PR 4'),'PRs are grouped by day with their number: '+page.querySelector('.pr-day').textContent);
          const grouping=()=>[...page.querySelectorAll('.glance-bar .glance-view button')];
          grouping()[1].click();
          const heads=()=>all('#glance .pr-day').map(d=>d.textContent);
          await wait(()=>heads()[0]?.startsWith('📦'),'the by-deploy view groups PRs under deploys');
          assert(JSON.stringify(heads())==='["📦 11-10 배포배포됨 · PR 1","배포에 안 든 PRMerge 됨 1 · Approved 1 · Merge 전 1"]','each deploy and every state outside a deploy are counted: '+JSON.stringify(heads()));
          assert(JSON.stringify(prs().map(p=>p.split(' | ')[1]))==='["payment-api #412","notifier #91","payment-api #418","web #1042"]','PRs not in a deploy come last, merged ones first: '+JSON.stringify(prs()));
          assert(all('#glance .pr-roll')[1].classList.contains('loose')&&q('#glance .pr-roll-work').textContent.endsWith(' · 결제 알림'),'the group of PRs not in a deploy is set apart and every line keeps its date');
          assert(grouping()[1].getAttribute('aria-pressed')==='true','the chosen grouping is shown');
          grouping()[0].click();
          await wait(()=>heads().length===1&&heads()[0].endsWith('PR 4'),'the by-date view comes back');
          const state=()=>all('#glance .glance-bar select')[1];
          state().value='out';state().dispatchEvent(new Event('change'));
          await wait(()=>prs().length===1&&prs()[0].startsWith('배포됨'),'the state filter keeps one state');
          state().value='approved';state().dispatchEvent(new Event('change'));
          await wait(()=>JSON.stringify(prs())==='["Approved | payment-api #418 | #2묶어 보내기"]'&&page.querySelector('.pr-day').textContent.endsWith('PR 1'),'the state filter goes by each PR, not by its card: '+JSON.stringify(prs()));
          state().value='out';state().dispatchEvent(new Event('change'));
          await wait(()=>prs().length===1&&prs()[0].startsWith('배포됨'),'the state filter keeps one state');
          page.querySelector('.pr-roll-card').click();
          await wait(()=>dialog.open&&q('#task-dialog-title').textContent.startsWith('#5 '),'the card on a PR line opens it');
          assert(dialog.querySelector('.paper-side-fold .pr-state')?.textContent==='배포됨 · 11-10 배포','the card window shows the PR state beside its PRs');
          assert(dialog.querySelector('.paper-pr .pr-state')?.textContent===page.querySelector('.pr-roll-row .pr-state').textContent,'the individual PR shows the same deployment on the card and the report');
          dialog.close();
          q('#open-glance').click();
          await wait(()=>page.querySelector('h2')?.textContent==='주간 보고'&&q('#open-glance').getAttribute('aria-pressed')==='true','the report entry goes back to the report');
        `);
        win.setSize(900, 600);
        await js(`
          await wait(()=>innerWidth<=900,'the window narrows');
          for(const shown of ['board','list']){view(shown);assert(page.scrollWidth<=page.clientWidth,'the report fits a 900 px wide window without scrolling sideways, '+shown+': '+page.scrollWidth+'/'+page.clientWidth);}
          q('#open-prs .prs-roll').click();
          await wait(()=>page.querySelector('h2')?.textContent==='PR 명단'&&page.querySelector('.pr-roll-row'),'the PR list page opens in the narrow window');
          for(const grouped of [1,0]){page.querySelectorAll('.glance-bar .glance-view button')[grouped].click();await wait(()=>!!page.querySelector('.pr-day')?.textContent.startsWith('📦')===!!grouped,'the PR list regroups in the narrow window');assert(page.scrollWidth<=page.clientWidth&&document.documentElement.scrollWidth<=innerWidth,'the PR list fits a 900 px wide window without scrolling sideways, '+(grouped?'by deploy':'by date')+': '+page.scrollWidth+'/'+page.clientWidth);}
        `);
        win.setSize(1400, 900);
        const later = new SqliteRepository(join(dataDir, "work.db")),
          laterTasks = new WorkTasks(later);
        laterTasks.add(pay, {
          title: "남은 리뷰",
          criteria: "c",
          type: "review",
        });
        laterTasks.note(pay, 8, {
          prs: ["https://github.com/acme/billing/pull/88"],
        });
        later.close();
        await js(`
          q('#open-glance').click();
          await wait(()=>page.querySelector('h2')?.textContent==='주간 보고','the report opens');
          q('#open-prs .prs-roll').click();
          await wait(()=>page.querySelector('h2')?.textContent==='PR 명단','the PR list opens');
          const state=all('#glance .glance-bar select')[1];
          state.value='all';state.dispatchEvent(new Event('change'));
          page.querySelectorAll('.glance-bar .glance-view button')[1].click();
          const heads=()=>all('#glance .pr-day').map(d=>d.textContent);
          await wait(()=>heads().some(h=>h.startsWith('배포에 안 든 PR')&&h.includes('Open 1')),'a review PR outside a deploy is counted under the name its line shows: '+JSON.stringify(heads()));
          assert(!heads().some(h=>h.includes('Merge 전 2')),'the review PR is not counted with my unmerged PRs: '+JSON.stringify(heads()));
        `);
        const closing = new SqliteRepository(join(dataDir, "work.db"));
        closing.update(
          "work_tasks",
          { work_id: pay, number: 8 },
          { status: "done" },
        );
        closing.close();
        await js(`
          await wait(async()=>{await refreshOpenPrs();return !q('#open-prs-list').textContent.includes('남은 리뷰');},'the finished review card leaves PR status');
          q('#open-glance').click();
          await wait(()=>page.querySelector('h2')?.textContent==='주간 보고','the report opens again');
          view('list');kind('pr');
          await wait(()=>titles().includes('#8남은 리뷰'),'a finished review card with a PR is a card with a PR: '+JSON.stringify(titles()));
          row('남은 리뷰').querySelector('.glance-title').click();
          await wait(()=>dialog.open&&q('#task-dialog-title').textContent.startsWith('#8 '),'the finished review card opens');
          assert(dialog.querySelector('.paper-pr .pr-state')?.textContent==='Open','a finished review card names its PR as the review chip does: '+dialog.querySelector('.paper-pr .pr-state')?.textContent);
          dialog.close();
        `);
        console.log(
          JSON.stringify({
            result: "pass",
            dataDir,
            scenarios: [
              "the report is named 주간 보고 and filters Stories, cards, cards without a Story, with a note, with a PR",
              "a Story opens its cards from its own button, in the list and on the board",
              "cards carry their PR state in the report, on the Work board and in the card window",
              "the list sorts three ways and takes a period of chosen dates",
              "the PR list page shows one line per PR by day, each with its own state, with a state filter",
              "the report and the PR list fit a narrow window without scrolling sideways",
              "a card's top line goes to its Story and to its place on the Work board",
              "a review PR keeps one name in the PR list count and the card window, and a finished review card stays a card with a PR",
            ],
          }),
        );
        clearTimeout(timeout);
        if (!process.argv.includes("--keep-open")) app.quit();
      } catch (error) {
        console.error(
          error,
          "after: " +
            (await win.webContents
              .executeJavaScript("window.passed")
              .catch(() => "")),
        );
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
