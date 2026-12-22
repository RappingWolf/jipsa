require("./hidden-windows.cjs");
const { app } = require("electron");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { execFileSync } = require("node:child_process");
const { tmpdir } = require("node:os");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-daily-"));
process.env.JIPSA_DATA_DIR = dataDir;
process.env.JIPSA_APPS = mkdtempSync(join(tmpdir(), "jipsa-daily-apps-"));
writeFileSync(join(process.env.JIPSA_APPS, ".Jipsa.update-failed"), "");
writeFileSync(join(dataDir, "language.json"), '"ko"');
const timeout = setTimeout(() => app.exit(1), 170000);
const helpers = `
  const wait=async(p,msg)=>{for(let i=0;i<1200;i++){if(await p())return;await new Promise(r=>setTimeout(r,30));}throw Error('Timed out: '+msg);};
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  const q=(s)=>document.querySelector(s);
  const notes=(host)=>[...document.querySelectorAll(host+' .daily-note')];
  const ids=(host)=>notes(host).map(n=>n.dataset.id).join();
  const note=(host,id)=>q(host+' .daily-note[data-id="'+id+'"]');
  const marker=(host,id)=>{
    const paper=note(host,id),title=paper.querySelector('header > span');
    const ink=getComputedStyle(title,'::before');
    return [ink.content,ink.getPropertyValue("--paper").trim(),getComputedStyle(paper).getPropertyValue('--paper').trim()];
  };
  const drag=(host,from,to,side)=>{
    const data=new DataTransfer(),source=note(host,from).querySelector('header'),target=note(host,to),at=target.getBoundingClientRect();
    const fire=(node,type,x,y)=>node.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:data,clientX:x,clientY:y}));
    fire(source,'dragstart',0,0);
    const x=side==='after'?at.right-4:at.left+4,y=side==='after'?at.bottom-4:at.top+4;
    fire(target,'dragover',x,y);fire(target,'drop',x,y);fire(source,'dragend',0,0);
  };
`;
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const { Workspace, WorkTasks } = require("../dist/packages/application");
  const {
    dailyMarkers,
    reportCellRules,
    reportCells,
  } = require("../dist/packages/contracts");
  const repo = new SqliteRepository(join(dataDir, "work.db"));
  const space = new Workspace(repo);
  const make = async (title) =>
    (await space.dispatch("create_work", { title, brief: "b", references: [] }))
      .work.id;
  const pay = await make("결제 실패 알림"),
    settle = await make("정산 자동화");
  const tasks = new WorkTasks(repo);
  const mine = tasks.add(pay, {
      title: "재시도 횟수 설정",
      criteria: "c",
    }).number,
    other = tasks.add(settle, {
      title: "정산 파일 만들기",
      criteria: "c",
    }).number;
  tasks.note(settle, other, { due: "2020-01-01" });
  tasks.note(pay, mine, { due: "2099-01-01" });
  const session = (
      await space.dispatch("session", {
        agent: "codex",
        cwd: dataDir,
        work_id: pay,
      })
    ).session.id,
    alone = (await space.dispatch("session", { agent: "claude", cwd: dataDir }))
      .session.id;
  const shell = (
    await space.dispatch("session", { agent: "shell", cwd: dataDir })
  ).session.id;
  repo.close();
  const jipsa = (from, ...args) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          join(__dirname, "../dist/apps/cli/index.js"),
          join(dataDir, "work.db"),
          "",
          ...args,
        ],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            ELECTRON_RUN_AS_NODE: "1",
            JIPSA_SESSION: from,
          },
        },
      ),
    );
  app.once("browser-window-created", (_event, win) => {
    win.webContents.once("did-finish-load", async () => {
      await win.webContents.executeJavaScript(
        `localStorage.setItem("jipsa.session", ${JSON.stringify(shell)})`,
      );
      win.webContents.reload();
      await new Promise((done) =>
        win.webContents.once("did-finish-load", done),
      );
      try {
        const js = (code) =>
          win.webContents.executeJavaScript(
            `(async () => {${helpers}${code}})()`,
          );
        await js(`
          await wait(()=>build&&listing.works?.length===2,'the Works load');
          await wait(()=>q('#terminal-status').textContent,'the last open conversation is restored at start');
          if (${process.platform !== "win32"}) await wait(()=>!q('#alert').hidden&&q('#alert').classList.contains('notice')&&q('#alert').textContent.includes('업데이트를 적용하지 못했습니다'),'a start after an update that could not be applied tells the person, also when it restores the last conversation: '+q('#alert').textContent);
          const rows=[...q('#quick').children].filter(n=>n.matches('button')).map(n=>n.id).join();
          assert(rows==='open-glance,open-daily'&&q('#open-daily').textContent==='당일 보고','"당일 보고" sits right under "주간 보고": '+rows);
          q('#open-daily').click();
          await wait(()=>q('#glance .daily-empty'),'with no report the page says how to get one');
          assert(q('#agent-label').textContent==='당일 보고'&&q('#open-daily').getAttribute('aria-pressed')==='true','the page is named in the top row');
        `);
        jipsa(session, "daily", "new");
        jipsa(
          session,
          "daily",
          "note",
          "summary",
          "--title",
          "오늘",
          "--text",
          "리뷰 3건이 오늘까지입니다. https://example.com/a jipsa://task/7을 보세요",
          "--width",
          "wide",
        );
        jipsa(
          session,
          "daily",
          "note",
          "reviews",
          "--title",
          "리뷰 대기",
          "--big",
          "3",
          "--width",
          "narrow",
          "--color",
          "sky",
          "--marker",
          "pink",
        );
        for (const marker of dailyMarkers) {
          const paper = marker === "sky" ? "green" : "sky";
          jipsa(
            session,
            "daily",
            "move",
            "reviews",
            "--color",
            paper,
            "--marker",
            marker,
          );
          await js(`
            await refreshDaily(true);
            const card=note('#glance','reviews'),title=card.querySelector('header > span');
            const ink=getComputedStyle(title,'::before');
            const expected=${JSON.stringify(marker === "auto" ? paper : marker)};
            const swatch=document.createElement('span');
            swatch.style.backgroundColor='var(--memo-'+expected+')';
            card.append(swatch);
            const colour=getComputedStyle(swatch).backgroundColor;
            swatch.remove();
            assert(card.dataset.color===${JSON.stringify(paper)}&&ink.content!=='none'&&ink.getPropertyValue('--memo-'+expected).trim()&&ink.backgroundColor===colour,
              'title marker ${marker} on ${paper} should be '+expected+' ('+colour+'), got '+ink.backgroundColor);
          `);
        }
        jipsa(
          session,
          "daily",
          "move",
          "reviews",
          "--color",
          "sky",
          "--marker",
          "pink",
        );
        jipsa(
          alone,
          "daily",
          "list",
          "prs",
          "--title",
          "오늘 리뷰할 PR",
          "--column",
          "PR:text",
          "--column",
          "상태:state",
          "--column",
          "기한:time",
          "--column",
          "링크:link",
          "--row",
          "api #1|warn:리뷰 대기|오늘|https://example.com/1",
          "--row",
          "web #2|ok:승인||",
          "--row",
          "cli #3|bad:CI 실패|내일|",
          "--show",
          "2",
          "--color",
          "green",
        );
        jipsa(
          session,
          "daily",
          "board",
          "cards",
          "--title",
          "내 카드",
          "--column",
          "할 일",
          "--column",
          "검토",
          "--card",
          "할 일",
          String(mine),
          "--card",
          "검토",
          "정산 자동화#" + other,
          "--item",
          "검토",
          "PROJ-1 쿠폰",
        );
        await js(`
          await refreshDaily();
          await wait(()=>notes('#glance').length===4,'the post-its the AI wrote from two conversations show up');
          assert(ids('#glance')==='summary,reviews,prs,cards','they sit in the order written: '+ids('#glance'));
          assert(/ · 결제 실패 알림 › .+ · Codex · .+ · 방금$/.test(q('#glance .daily > header p').textContent),'the header says which Work and conversation wrote it, which AI, when, and how long ago: '+q('#glance .daily > header p').textContent);
          assert(q('#glance .daily > header p button')?.textContent.startsWith('결제 실패 알림 › '),'the Work and conversation are a link to the conversation that wrote the report');
          const painted=marker('#glance','reviews'),auto=marker('#glance','summary');
          assert(painted[0]!=='none'&&painted[1]!==painted[2]&&painted[1]===getComputedStyle(note('#glance','reviews')).getPropertyValue('--memo-pink').trim(),'the title uses pink on sky paper: '+painted);
          assert(auto[0]!=='none'&&auto[1]===auto[2],'without a marker the title inherits the paper colour');
          const wide=note('#glance','summary').getBoundingClientRect(),narrow=note('#glance','reviews').getBoundingClientRect(),normal=note('#glance','prs').getBoundingClientRect();
          const columns=getComputedStyle(q('#glance .daily-grid')).gridTemplateColumns.split(' ').length;
          assert([4,2].includes(columns)&&Math.abs(wide.width/narrow.width-columns)<0.4&&Math.abs(normal.width/narrow.width-2)<0.2,'narrow is one column, normal two and wide the whole row, of four columns or of two in a narrow window: '+[columns,wide.width,normal.width,narrow.width]);
          assert(note('#glance','summary').querySelector('p a')?.href==='https://example.com/a','an address in the text is a link');
          assert(note('#glance','summary').querySelectorAll('p a')[1]?.textContent==='jipsa://task/7'&&note('#glance','summary').querySelectorAll('p a')[1].getAttribute('href')==='jipsa://task/${pay}/7'&&note('#glance','summary').querySelector('p').textContent.endsWith(' jipsa://task/7을 보세요'),'a jipsa link in the text reads as the AI wrote it, opens the card of its Work and ends at its ID, before a Korean particle: '+note('#glance','summary').querySelector('p').textContent);
          assert(note('#glance','reviews').querySelector('.daily-big').textContent==='3'&&note('#glance','reviews').dataset.color==='sky','a number post-it shows its big number in its colour');
          const list=()=>note('#glance','prs'),row=()=>[...list().querySelectorAll('.daily-row:not(.daily-columns)')];
          assert([...list().querySelectorAll('.daily-columns span')].map(n=>n.textContent).join()==='PR,상태,기한,링크'&&row().length===2,'a list shows the columns the AI named and the first rows only');
          assert(row()[0].querySelector('.daily-state').dataset.state==='warn'&&row()[0].querySelector('.daily-state').textContent==='리뷰 대기'&&row()[0].querySelector('[data-type="link"] a').href==='https://example.com/1'&&!row()[1].querySelector('[data-type="link"] a'),'state cells are pills with their meaning and link cells an arrow, empty cells stay empty');
          list().querySelector('.daily-more').click();
          await wait(()=>row().length===3&&list().querySelector('.daily-more').textContent==='접기','"더 보기" unfolds the rest');
          row()[1].querySelector('.daily-check').click();
          await wait(()=>row()[1].matches('.daily-done'),'clicking the box before a row checks it off');
          const by=row()[1].querySelector('.daily-by');
          assert(/^내가 완료 · \\d\\d:\\d\\d · 되돌리기$/.test(by.textContent)&&by.parentNode===row()[1].querySelector('.daily-cell'),'a checked row says who finished it and when, under its first cell: '+by.textContent);
          assert([...row()[1].querySelectorAll('.daily-cell')].every(n=>getComputedStyle(n).textDecorationLine==='line-through')&&!row()[0].matches('.daily-done')&&row()[0].querySelector('.daily-check').textContent==='','only the checked row is struck through');
        `);
        await new Promise((done) => {
          win.webContents.once("did-finish-load", done);
          win.webContents.reload();
        });
        await js(`
          await wait(()=>build&&listing.works?.length===2,'the Works load again');
          q('#open-daily').click();
          await wait(()=>note('#glance','prs')?.querySelectorAll('.daily-row.daily-done').length===1,'the check survives a reload');
          assert(note('#glance','prs').querySelector('.daily-done .daily-check').textContent==='✓','and its box stays ticked');
          const board=note('#glance','cards');
          assert([...board.querySelectorAll('.daily-column > b')].map(n=>n.textContent).join()==='할 일,검토'&&board.querySelectorAll('.daily-card').length===3,'a board shows its columns with cards and plain lines');
          const far=[...board.querySelectorAll('button.daily-card')][1];
          assert(far.textContent.includes('정산 파일 만들기')&&far.textContent.includes('정산 자동화')&&far.querySelector('.task-due').dataset.due==='late','a card from another Work shows its title, Work and due mark read from the card');

          drag('#glance','cards','summary','before');
          await wait(()=>ids('#glance')==='cards,summary,reviews,prs','dragging a post-it by its head moves it: '+ids('#glance'));
          note('#glance','reviews').querySelector('.daily-width').click();
          await wait(()=>note('#glance','reviews').dataset.width==='normal','the width button steps to the next width');

          await selectSession(${JSON.stringify(session)});
          q('.side-switch [data-side="daily"]').click();
          await wait(()=>notes('#daily-side').length===4,'the side panel shows the same report');
          assert(note('#daily-side','reviews').querySelector('header > span').dataset.color==='pink','the side panel keeps the independent marker');
          assert(ids('#daily-side')==='summary,reviews,prs,cards','the side panel keeps its own order, untouched by the page: '+ids('#daily-side'));
          assert(!q('#daily-side .daily-width')&&!q('#daily-side .daily-columns'),'the side panel has no width button and no column heads');
          const srow=note('#daily-side','prs').querySelector('.daily-row');
          assert([...srow.querySelector('.daily-line').children].map(n=>n.dataset.type).join()==='text,state'&&[...srow.querySelector('.daily-rest').children].map(n=>n.dataset.type).join()==='time,link','a narrow list puts the first text and the state on one line and the other cells under it');
          const sdone=()=>note('#daily-side','prs').querySelector('.daily-done');
          assert(sdone()?.querySelector('.daily-line .daily-by')&&getComputedStyle(sdone().querySelector('.daily-main')).textDecorationLine==='line-through','the side panel shows the same check');
          sdone().querySelector('.daily-undo').click();
          await wait(()=>!sdone(),'되돌리기 unchecks the row');
          assert(!Object.keys((await rpc('daily_read')).notes.find(n=>n.id==='prs').done).length,'and the report forgets the check');
          drag('#daily-side','cards','reviews','before');
          await wait(()=>ids('#daily-side')==='summary,cards,reviews,prs','dragging in the side panel reorders it: '+ids('#daily-side'));
          assert((await rpc('daily_read')).notes.map(n=>n.id).join()==='cards,summary,reviews,prs','and leaves the page order alone');
          const sideWidth=q('#daily-pane').getBoundingClientRect().width;
          $('document-resizer').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
          await wait(()=>{const now=q('#daily-pane').getBoundingClientRect().width;return now<sideWidth&&now>sideWidth-60},'the border key narrows the daily side panel a step from its own width: '+sideWidth+' -> '+q('#daily-pane').getBoundingClientRect().width);
          await openWorkBoard(${JSON.stringify(settle)});
          await wait(()=>taskBoardWork===${JSON.stringify(settle)},'another Work opens');
          assert($('document-split').dataset.view==='both'&&$('document-split').dataset.pane==='daily'&&notes('#daily-side').length===4,'opening another Work keeps the daily side panel open');
          await selectSession(${JSON.stringify(session)});
        `);
        win.setSize(760, 850);
        await js(
          `await new Promise(r=>setTimeout(r,300));const talk=$('terminal-area').getBoundingClientRect(),side=$('daily-pane').getBoundingClientRect(),split=$('document-split').getBoundingClientRect();
          if(side.left<talk.right-1||Math.abs(side.top-talk.top)>1||split.right-side.right>20||talk.width<200)throw Error('in a narrow window the side panel sits beside the conversation: '+JSON.stringify({talk,side,split}));`,
        );
        win.setSize(1200, 850);
        jipsa(session, "task", "send", String(mine), "정산 자동화");
        await js(`
          await refreshDaily();
          const sent=()=>note('#daily-side','cards').querySelector('button.daily-card');
          await wait(()=>sent().querySelector('.paper-status')?.textContent==='↗ 넘어감','a card the AI sent to another Work shows as sent on the board post-it, as on the board: '+sent().textContent);
          assert(!sent().querySelector('.task-due'),'a sent card shows no due mark');
        `);
        jipsa(
          session,
          "daily",
          "row",
          "prs",
          "--set",
          "2",
          "web #2|ok:Merge 됨||",
          "--remove",
          "3",
        );
        const before = jipsa(session, "daily")
          .notes.map((n) => n.id)
          .join();
        const started = jipsa(alone, "daily", "new");
        jipsa(
          alone,
          "daily",
          "note",
          "reviews",
          "--title",
          "리뷰 대기",
          "--big",
          "1",
        );
        jipsa(
          alone,
          "daily",
          "note",
          "cards",
          "--title",
          "카드",
          "--text",
          "없음",
        );
        await js(`
          await refreshDaily();
          await wait(()=>ids('#daily-side')==='cards,reviews','a new report shows only what was written again, in the places the person left: '+ids('#daily-side'));
          assert(note('#daily-side','reviews').dataset.width==='normal'&&note('#daily-side','reviews').dataset.color==='sky','the width the person set and the colour stay');
          assert(/업무 없는 대화 › .+ · Claude · /.test(q('#daily-side .daily > header p').textContent),'the header names the conversation and AI that wrote the new report: '+q('#daily-side .daily > header p').textContent);
          q('#open-daily').click();
          await wait(()=>q('#glance .daily > header p button')?.textContent.startsWith('업무 없는 대화 › '),'the full report names the new writer');
          q('#glance .daily > header p button').click();
          await wait(()=>selected===${JSON.stringify(alone)}&&q('#glance').hidden,'pressing the name goes to the conversation that wrote it and leaves the report');
        `);
        if (
          before !== "cards,summary,reviews,prs" ||
          started.previous.map((n) => n.id).join() !== before
        )
          throw Error(
            "daily new should list the previous IDs in page order: " + before,
          );
        for (const kind of reportCells.filter(
          (k) => reportCellRules[k].display === "input",
        )) {
          jipsa(
            alone,
            "daily",
            "list",
            "hours",
            "--title",
            "시간",
            "--column",
            "티켓:text",
            "--column",
            "시간:" + kind,
            "--row",
            "PROJ-1 12-10|h",
            "--row",
            "PROJ-2 12-10|h",
          );
          await js(`
          if(q('#glance').hidden||q('#glance').dataset.mode!=='daily')q('#open-daily').click();
          await refreshDaily(true);
          await wait(()=>note('#glance','hours')?.querySelectorAll('.daily-input').length===2,'an input column draws a box in each row');
          assert(note('#glance','hours').querySelector('header .ask-open')?.textContent.startsWith('묻기')&&!note('#glance','hours').querySelector('.daily-row .ask-open'),'a daily list has one ask button on its title, none on the rows');
          note('#glance','hours').querySelector('header .ask-open').click();
          assert(note('#glance','hours').querySelectorAll('.ask-menu:popover-open .ask-row').length===2,'its menu lists each row');
          note('#glance','hours').querySelector('.ask-menu').hidePopover();
          const box=()=>note('#glance','hours').querySelectorAll('.daily-input')[1],pass=()=>note('#glance','hours').querySelector('.daily-pass');
          assert(box().placeholder==='h'&&pass().disabled,'the empty box shows the AI hint and nothing can be passed on yet');
          box().focus();box().value='1.5';
          await refreshDaily(true);
          assert(box().value==='1.5'&&document.activeElement===box(),'a redraw while the person is typing keeps the box and what is in it');
          box().dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true}));
          await new Promise(r=>setTimeout(r,300));
          assert(!q('#glance .daily-note[data-id="hours"] .daily-input[data-saved]'),'Enter that finishes a Korean syllable does not save');
          box().dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
          await wait(()=>box()?.hasAttribute('data-saved'),'Enter saves what the person typed');
          assert(box().value==='1.5'&&/내가 입력 · \\d\\d:\\d\\d/.test(note('#glance','hours').querySelectorAll('.daily-row:not(.daily-columns)')[1].textContent),'the row says the person typed it and when');
          assert(!pass().disabled&&/1$/.test(pass().textContent),'pass on counts the typed row: '+pass().textContent);
          assert(new XMLSerializer().serializeToString(note('#glance','hours')).includes('value="1.5"'),'the picture the AI takes of the daily report carries the typed value, not only the hint');
        `);
          if (
            jipsa(alone, "daily").notes.find((n) => n.id === "hours").entered[2]
              .value !== "1.5"
          )
            throw Error("jipsa daily should show the AI what the person typed");
          await js(`
            const input=note('#glance','hours').querySelector('.daily-input');
            input.focus();input.value='3';
          `);
          jipsa(
            alone,
            "daily",
            "list",
            "hours",
            "--title",
            "시간",
            "--column",
            "티켓:text",
            "--column",
            "시간:" + kind,
            "--row",
            "PROJ-2 12-10|h",
            "--row",
            "PROJ-1 12-10|h",
          );
          await js(`
            await refreshDaily(true);
            const box=document.activeElement,inputs=()=>note('#glance','hours').querySelectorAll('.daily-input');
            assert(box===inputs()[0]&&box.closest('.daily-row').textContent.includes('PROJ-1'),'the original row stays visible while typing');
            box.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
            await wait(()=>inputs()[1]?.value==='3'&&inputs()[0]?.value==='1.5','the typed answer follows its ticket, preserving the other answer');
          `);
          jipsa(
            alone,
            "daily",
            "row",
            "hours",
            "--remove",
            "1",
            "--remove",
            "1",
          );
          const left = jipsa(alone, "daily").notes.find(
            (n) => n.id === "hours",
          );
          if (
            left.rows.length !== 1 ||
            left.rows[0][0] !== "PROJ-1 12-10" ||
            left.entered[1]?.value !== "3"
          )
            throw Error(
              "a repeated removal names one row, and leaves the next answer intact",
            );
          jipsa(alone, "daily", "remove", "hours");
        }

        jipsa(
          session,
          "daily",
          "list",
          "short",
          "--column",
          "할 일:text",
          "--column",
          "카드:link",
          "--row",
          `재시도 카드 jipsa://task/${mine}|jipsa://task/${mine}`,
        );
        const stored = jipsa(session, "daily").notes.find(
          (n) => n.id === "short",
        ).rows[0];
        if (
          stored.join() !==
          `재시도 카드 jipsa://task/${pay}/${mine},jipsa://task/${pay}/${mine}`
        )
          throw Error(
            "a short card link written into the report should carry the Work of the conversation that wrote it: " +
              stored,
          );
        await js(`
          await refreshDaily(true);
          if(q('#glance').hidden||q('#glance').dataset.mode!=='daily')q('#open-daily').click();
          await wait(()=>note('#glance','short')?.querySelector('a[title]'));
          note('#glance','short').querySelector('a[title]').click();
          await wait(()=>q('#task-dialog').open&&q('#task-dialog').textContent.includes('재시도 횟수 설정'),'a card link in the report opens that card of its Work');
          q('#task-dialog').close();
        `);
        const whole = join(dataDir, "whole.md");
        require("node:fs").writeFileSync(whole, "# 전체 내역\n");
        const saved = JSON.parse(
          execFileSync(
            process.execPath,
            [
              join(__dirname, "../dist/apps/cli/index.js"),
              join(dataDir, "work.db"),
              settle,
              "save",
              "report",
              whole,
              "--purpose",
              "전체 내역",
            ],
            {
              encoding: "utf8",
              env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
            },
          ),
        );
        jipsa(
          alone,
          "daily",
          "list",
          "whole",
          "--column",
          "할 일:text",
          "--row",
          "하나",
          "--doc",
          saved.document_id,
        );
        await js(
          `
          await refreshDaily(true);
          if(q('#glance').hidden||q('#glance').dataset.mode!=='daily')q('#open-daily').click();
          await wait(()=>[...document.querySelectorAll('#glance .daily-more')].some(b=>b.textContent.startsWith('전체 내역')));
          [...document.querySelectorAll('#glance .daily-more')].find(b=>b.textContent.startsWith('전체 내역')).click();
          await wait(()=>q('#glance').hidden&&selectedDocument?.document_id===${JSON.stringify("__ID__")}&&q('#document-split').dataset.view!=='conversation','"전체 내역" on the full report page leaves the page and opens that document, also when it belongs to another Work');
        `.replace("__ID__", saved.document_id),
        );
        jipsa(
          alone,
          "daily",
          "times",
          "schedule",
          "--title",
          "오늘 일정",
          "--slot",
          "23:58-23:59|나중 일",
          "--slot",
          "00:02-23:57|지금 일",
          "--slot",
          "00:00-00:01|지난 일",
        );
        await js(`
          await refreshDaily(true);
          q('#open-daily').click();
          const times=()=>q('#glance .daily-note[data-id="schedule"] .daily-times');
          await wait(()=>times(),'the timetable post-it is drawn');
          const Calendar=Date, written=(await rpc('daily_read')).written;
          const showAt=async (hour,minute,day=0)=>{
            const clock=new Calendar(written*1000);
            clock.setDate(clock.getDate()+day);
            clock.setHours(hour,minute,0,0);
            window.Date=class extends Calendar {constructor(...args){super(...(args.length?args:[clock.getTime()]))}};
            try{await refreshDaily(true)}finally{window.Date=Calendar}
          };
          await showAt(12,0);
          const boxes=[...times().querySelectorAll('.daily-time-box')],rect=b=>b.getBoundingClientRect(),shown=boxes.map(b=>b.textContent).join('/');
          if(shown!=='00:00–00:01지난 일/00:02–23:57지금 일/23:58–23:59나중 일')throw Error('slots are drawn in time order with their times: '+shown);
          if(!boxes[0].dataset.past||!boxes[1].dataset.now||boxes[2].dataset.past||boxes[2].dataset.now)throw Error('the past, current and coming slots are marked apart');
          if(!(rect(boxes[0]).top<rect(boxes[1]).top&&rect(boxes[1]).bottom<=rect(boxes[2]).top+1&&rect(boxes[1]).height>rect(boxes[0]).height*10))throw Error('a slot sits at its time and is as tall as it is long');
          for(const [hour,minute] of [[0,0],[0,2],[12,0],[23,56],[23,58]]) {
            await showAt(hour,minute);
            const mark=rect(times().querySelector('.daily-time-now > small')),current=rect(times().querySelector('.daily-time-box[data-now]'));
            assert(mark.top>=current.top-0.5&&mark.bottom<=current.bottom+0.5,'the now label sits inside the current slot at '+hour+':'+minute);
          }
          await showAt(23,57);
          const hours=times().querySelectorAll('.daily-time-hour'),last=rect(hours[23]).top;
          const expected=last+(rect(hours[24]).top-last)*57/60;
          assert(!times().querySelector('.daily-time-box[data-now]')&&Math.abs(rect(times().querySelector('.daily-time-now')).top-expected)<1,'between slots the clock stays on the time axis');
          await showAt(12,0,1);
          assert(!times().querySelector('.daily-time-now,.daily-time-box[data-now]'),'a past report has no now marker');
        `);
        const today = new Date(),
          ym =
            today.getFullYear() +
            "-" +
            String(today.getMonth() + 1).padStart(2, "0");
        jipsa(
          alone,
          "daily",
          "calendar",
          "month",
          "--title",
          "이번 달",
          "--width",
          "wide",
          "--day",
          ym + "-10|!계약 마감|pink",
          "--day",
          ym + "-10|파트너 회의",
          "--day",
          ym + "-15~" + ym + "-17|팀 워크숍|green",
          "--day",
          ym + "-21~" + ym + "-25|QA 기간|sky",
          "--day",
          ym + "-22~" + ym + "-26|코드 프리즈",
          "--day",
          ym + "-23~" + ym + "-24|외부 감사|purple",
          "--day",
          ym + "-24~" + ym + "-28|!배포 동결|pink",
        );
        const calendar = `
          const paper=()=>note('#glance','month'),all=(s)=>[...paper().querySelectorAll(s)];
          const days=()=>all('.daily-week>div>i'),cell=(n)=>days().find(i=>i.textContent===String(n)).parentNode;
          const long=(text)=>all('.daily-week>em').filter(e=>(e.textContent||e.title)===text).reduce((sum,e)=>{const [a,b]=e.style.gridColumn.split('/').map(Number);return sum+b-a},0);
          const thick=()=>[...new Set(all('.daily-week>em').map(e=>Math.round(e.getBoundingClientRect().height)))].join();
          await refreshDaily(true);
          await wait(()=>paper()?.querySelector('.daily-calendar'),'the calendar post-it is drawn');
        `;
        await js(
          calendar +
            `
          const now=new Date(),last=new Date(now.getFullYear(),now.getMonth()+1,0).getDate();
          assert(all('.daily-week[data-head]>b').length===7&&days().length===last,'a calendar draws seven weekday names and every day of its month: '+days().length);
          const marked=all('.daily-week>div[data-today]>i').map(i=>i.textContent).join();
          assert(marked===String(now.getDate()),'only today is marked as today: '+marked);
          assert(cell(10).dataset.key==='true'&&cell(10).dataset.tone==='pink','a day with a must-keep item is highlighted in the colour of that item');
          const texts=all('.daily-week>p').map(p=>[p.textContent,p.dataset.key||'',p.dataset.tone].join(':')).sort().join('/');
          assert(texts==='계약 마감:true:pink/파트너 회의::','a wide calendar writes one-day items in their day, the must-keep one marked: '+texts);
          assert(long('팀 워크숍')===3&&long('배포 동결')===5,'an item over several days is a bar as long as its days: '+long('팀 워크숍')+','+long('배포 동결'));
          assert(thick()==='20','every bar is equally thick, must-keep or not: '+thick());
          const bars=all('.daily-week>em').length,more=all('.daily-day-more');
          assert(more.length&&more.every(b=>b.textContent==='+1'),'a week shows three rows and says how many more each day has: '+more.map(b=>b.textContent));
          more[0].click();
          await wait(()=>all('.daily-week>em').length>bars&&!all('.daily-day-more').length&&all('.daily-more').some(b=>b.textContent==='접기'),'"+1" opens every row of the calendar');
          all('.daily-more').find(b=>b.textContent==='접기').click();
          await wait(()=>all('.daily-week>em').length===bars&&all('.daily-day-more').length,'"접기" folds the calendar back to three rows');
        `,
        );
        jipsa(alone, "daily", "move", "month", "--width", "normal");
        await js(
          calendar +
            `
          await wait(()=>paper().dataset.width==='normal'&&paper().querySelector('.daily-days'),'a narrower calendar lists its items under the month');
          assert(!all('.daily-week>p').length&&cell(10).querySelectorAll('u').length===2,'a narrower calendar marks one-day items with a dot each');
          assert(long('팀 워크숍')===3&&thick()==='5','a narrower calendar draws several days as lines of one thickness: '+thick());
          const lines=()=>all('.daily-days>li').map(li=>li.textContent);
          assert(lines().length===6&&lines().some(l=>/^15–17 .+–.+팀 워크숍$/.test(l)),'the list shows six items with their days: '+lines().join('/'));
          assert(all('.daily-days>li[data-key]').length===1,'a must-keep item is highlighted in the list too');
          all('.daily-more').find(b=>b.textContent==='더 보기 1').click();
          await wait(()=>lines().length===7,'"더 보기" opens the rest of the list');
        `,
        );
        jipsa(alone, "daily", "move", "month", "--width", "wide");
        await js(`await refreshDaily(true);`);
        const longWord = [
          "daily",
          "note",
          "tight",
          "--big",
          "아주긴한단어ABCDEFGHIJKLMNOP",
          "--width",
          "narrow",
        ];
        let refused = "";
        try {
          jipsa(alone, ...longWord, "--first", "no");
        } catch (error) {
          refused = error.stdout;
        }
        if (!refused.includes("--first accepts only yes"))
          throw Error(
            "--first takes only yes, so 'no' is refused instead of putting the post-it first: " +
              refused,
          );
        jipsa(alone, ...longWord);
        jipsa(
          alone,
          "daily",
          "times",
          "schedule",
          "--title",
          "오늘 일정",
          "--slot",
          "09:00-09:15|스탠드업",
          "--slot",
          "09:15-11:45|집중 작업",
          "--slot",
          "11:45-11:50|정리",
          "--slot",
          "11:50-12:00|공유",
        );
        jipsa(
          alone,
          "daily",
          "times",
          "quick",
          "--title",
          "짧은 일정",
          "--width",
          "narrow",
          "--slot",
          "09:00-09:05|5분",
          "--slot",
          "09:05-09:06|띄어쓰기없이길게쓴일분짜리일정이름",
        );
        jipsa(
          alone,
          "daily",
          "calendar",
          "crowd",
          "--title",
          "몰린 날",
          "--width",
          "narrow",
          ...Array.from({ length: 15 }, (_, index) => [
            "--day",
            ym + "-10|일정 " + (index + 1),
          ]).flat(),
        );
        jipsa(
          alone,
          "daily",
          "board",
          "lanes",
          "--title",
          "칸",
          "--width",
          "narrow",
          "--column",
          "아주긴칸이름ABCDEFGHIJKLMNOPQRSTUVWXYZ",
          "--item",
          "아주긴칸이름ABCDEFGHIJKLMNOPQRSTUVWXYZ",
          "할 일",
        );
        await js(`
          await refreshDaily(true);
          await wait(()=>note('#glance','crowd')&&note('#glance','tight')&&note('#glance','lanes')&&note('#glance','schedule').querySelectorAll('.daily-time-box').length===4,'the rewritten post-its are drawn');
          const times=note('#glance','schedule').querySelector('.daily-times'),boxes=[...times.querySelectorAll('.daily-time-box')].map(b=>b.getBoundingClientRect());
          assert(boxes.every((b,i)=>b.height>=20&&(!i||boxes[i-1].bottom<=b.top+1)),'a slot too short for a line of text keeps its line and the next one starts under it: '+boxes.map(b=>Math.round(b.top)+'-'+Math.round(b.bottom)));
          assert(boxes.at(-1).bottom<=times.getBoundingClientRect().bottom+1,'the timetable grows to hold slots pushed past its last hour');
          note('#glance','quick').style.width='193px';
          const [brief,quick]=note('#glance','quick').querySelectorAll('.daily-time-box'),label=quick.querySelector('span'),words=label.getBoundingClientRect(),slot=quick.getBoundingClientRect();
          assert(words.right<=slot.right+1&&words.width>10&&label.scrollWidth>label.clientWidth&&getComputedStyle(label).textOverflow==='ellipsis','a word too long for a short slot of a narrow timetable ends in an ellipsis inside the slot, not cut through a letter: '+[words.right,slot.right,words.width,label.scrollWidth].map(Math.round));
          assert(brief.querySelector('span').scrollWidth<=brief.querySelector('span').clientWidth,'and a short word beside it still shows whole in a post-it 193px wide: '+[brief.querySelector('span').scrollWidth,brief.querySelector('span').clientWidth]);
          note('#glance','quick').style.width='';
          const day=[...note('#glance','crowd').querySelectorAll('.daily-week>div')].find(d=>d.querySelectorAll('u').length===15),within=(node,box)=>node.getBoundingClientRect().left>=box.getBoundingClientRect().left-1&&node.getBoundingClientRect().right<=box.getBoundingClientRect().right+1;
          assert(day&&[...day.querySelectorAll('u')].every(u=>within(u,day)),'many dots on one day wrap inside their day');
          const big=note('#glance','tight').querySelector('.daily-big');
          assert(big.scrollWidth<=big.clientWidth,'a long word written big wraps inside a narrow post-it: '+big.scrollWidth+'>'+big.clientWidth);
          const lanes=note('#glance','lanes');
          assert(lanes.scrollWidth<=lanes.clientWidth,'a long word as a board column name wraps inside a narrow post-it: '+lanes.scrollWidth+'>'+lanes.clientWidth);
          await selectSession(${JSON.stringify(alone)});
          q('.side-switch [data-side="daily"]').click();
          await wait(()=>note('#daily-side','tight'),'the side panel shows the report');
          assert(q('#daily-side').scrollWidth<=q('#daily-side').clientWidth,'the side panel does not scroll sideways: '+q('#daily-side').scrollWidth+'>'+q('#daily-side').clientWidth);
        `);
        const picture = await new Promise((resolve, reject) =>
          require("node:child_process").execFile(
            process.execPath,
            [
              join(__dirname, "../dist/apps/cli/index.js"),
              join(dataDir, "work.db"),
              "",
              "daily",
              "picture",
            ],
            {
              encoding: "utf8",
              env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
            },
            (failed, out) =>
              failed
                ? reject(Error(out || failed.message))
                : resolve(JSON.parse(out)),
          ),
        );
        const png = require("node:fs").readFileSync(picture.path);
        if (
          png.subarray(1, 4).toString() !== "PNG" ||
          png.readUInt32BE(16) !== 2400 ||
          png.readUInt32BE(20) < 200 ||
          png.length < 20000
        )
          throw Error(
            "jipsa daily picture should hand the AI a PNG of the report as the person sees it: " +
              [png.readUInt32BE(16), png.readUInt32BE(20), png.length],
          );
        const replaceReport = (from, title) => {
          jipsa(from, "daily", "new");
          jipsa(
            from,
            "daily",
            "list",
            "same",
            "--title",
            title,
            "--column",
            "티켓:text",
            "--column",
            "시간:input",
            "--row",
            "PROJ-1|h",
            "--row",
            "PROJ-2|h",
          );
        };
        win.webContents.debugger.attach("1.3");
        await win.webContents.debugger.sendCommand(
          "Emulation.setFocusEmulationEnabled",
          { enabled: true },
        );
        replaceReport(session, "이전 보고");
        await js(`
          q('#open-daily').click();
          await refreshDaily(true);
          const input=note('#glance','same').querySelector('.daily-input');
          input.focus(); input.value='1.5'; input.dispatchEvent(new Event('input',{bubbles:true}));
        `);
        replaceReport(alone, "새 보고");
        await js(`
          await refreshDaily(true);
          const draft=document.activeElement;
          draft.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
          await wait(()=>!q('#alert').hidden&&q('#alert').textContent.includes('표가 바뀌어'),'saving across reports warns of a conflict');
          assert(document.activeElement===draft&&draft.value==='1.5'&&!draft.readOnly,'the old answer stays available to copy');
          draft.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
          await refreshDaily(true);
          const latest=note('#glance','same');
          assert(latest.textContent.includes('새 보고')&&latest.querySelector('.daily-input').value==='','Escape shows the new report without the previous answer');
          const first=latest.querySelector('.daily-input'),check=latest.querySelectorAll('.daily-check')[1];
          first.focus();first.value='2';first.dispatchEvent(new Event('input',{bubbles:true}));
          check.focus();
          await wait(()=>first.defaultValue==='2'&&!first.readOnly,'leaving the input saves the answer');
          await refreshDaily(true);
          assert(check.isConnected&&document.activeElement===check,'a save between press and release or after Tab must keep the focused control');
          check.click();
          await wait(()=>note('#glance','same').querySelectorAll('.daily-check')[1].textContent==='✓','one click checks the next row');
        `);
        await js(`
          const light=async()=>{const image=new Image();image.src=await dailyPicture();await image.decode();const c=document.createElement('canvas');c.width=300;c.height=Math.round(300*image.height/image.width);const p=c.getContext('2d');p.drawImage(image,0,0,c.width,c.height);const d=p.getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<d.length;i+=4)if(d[i]+d[i+1]+d[i+2]>600)n++;return n/(d.length/4);};
          const root=document.documentElement,mode=root.dataset.mode;root.dataset.mode='dark';
          try{const share=await light();if(share>0.1)throw Error('the picture of the daily report follows dark mode: '+share);}finally{root.dataset.mode=mode;}
        `);
        console.log(
          JSON.stringify({
            result: "pass",
            dataDir,
            scenarios: [
              "당일 보고 sits under 주간 보고 and opens the report page",
              "post-its written with jipsa daily from any conversation show up by kind, colour and width",
              "every title marker draws its own colour on a different paper, and auto inherits the paper",
              "a list shows the AI's columns, pills, links and 더 보기; a board shows cards of any Work",
              "the person checks a list row off, it is struck through with 내가 완료 and the time, stays after a reload, shows in the side panel and 되돌리기 clears it",
              "dragging reorders the page; the side panel has its own order",
              "a new report keeps the places, widths and colours of reused IDs",
              "jipsa daily picture hands the AI a picture of the report",
              "전체 내역 on the full report page opens its document",
              "a timetable post-it draws its slots on an hour axis and marks the past, the current one and now",
              "a calendar post-it draws its month: must-keep days, bars for several days, three rows a week with the rest behind +N, and a list when it is not wide",
              "--first takes only yes; short slots, many dots on one day and a long big word stay readable inside their post-it",
              "a word too long for a slot of a narrow timetable ends in an ellipsis",
            ],
          }),
        );
        clearTimeout(timeout);
        if (!process.argv.includes("--keep-open")) app.quit();
      } catch (error) {
        console.error(error);
        app.exit(1);
      }
    });
  });
  require("../dist/apps/desktop/main");
})().catch((error) => {
  console.error(error);
  app.exit(1);
});
