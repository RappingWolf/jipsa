require("./hidden-windows.cjs");
const { app } = require("electron");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { execFileSync } = require("node:child_process");
const { tmpdir } = require("node:os");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-notices-"));
process.env.JIPSA_DATA_DIR = dataDir;
writeFileSync(join(dataDir, "language.json"), '"ko"');
const timeout = setTimeout(() => app.exit(1), 170000);
const helpers = `
  const wait=async(p,msg)=>{for(let i=0;i<1200;i++){if(await p())return;await new Promise(r=>setTimeout(r,30));}throw Error('Timed out: '+msg);};
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  const q=(s)=>document.querySelector(s),rows=()=>[...document.querySelectorAll('#notices-list [data-notice]')],slip=()=>[...document.querySelectorAll('#notice-slips .notice-slip:not([data-leaving])')],tab=(label)=>[...document.querySelectorAll('#notices-tabs button')].find(b=>b.textContent.startsWith(label));
  const setting=(name)=>q('#notices-settings select[data-setting="'+name+'"]');
`;
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const { Workspace } = require("../dist/packages/application");
  const repo = new SqliteRepository(join(dataDir, "work.db"));
  const space = new Workspace(repo);
  const work = (
    await space.dispatch("create_work", {
      title: "결제 알림",
      brief: "b",
      references: [],
    })
  ).work.id;
  const open = async (work_id) =>
    (
      await space.dispatch("session", {
        agent: "claude",
        cwd: dataDir,
        work_id,
      })
    ).session.id;
  const here = await open(work),
    there = await open();
  repo.insert("notices", {
    id: "old",
    session_id: there,
    work_id: null,
    text: "사흘 전에 끝난 일",
    took: 4320,
    source: "auto",
    created: Date.now() / 1000 - 3 * 86400,
    read: 1,
  });
  repo.close();
  const notify = (session, text) =>
    execFileSync(
      process.execPath,
      [
        join(__dirname, "../dist/apps/cli/index.js"),
        join(dataDir, "work.db"),
        "",
        "notify",
        text,
      ],
      {
        env: {
          ...process.env,
          ELECTRON_RUN_AS_NODE: "1",
          JIPSA_SESSION: session,
        },
      },
    );
  app.once("browser-window-created", (_event, win) => {
    win.webContents.once("did-finish-load", async () => {
      try {
        const js = (code) =>
          win.webContents.executeJavaScript(
            `(async () => {${helpers}${code}})()`,
          );
        await js(`
          await wait(()=>build&&listing.sessions.length===2,'the two conversations load');
          await refreshNotices();
          assert(q('#notices-open').closest('.conversation-actions')&&q('#notices-count').textContent===''&&!slip().length,'the bell sits in the title row with no count when nothing is unread');
          q('#notices-open').click();
          await wait(()=>q('#notices').matches(':popover-open')&&rows().length===1,'pressing the bell opens the list with the kept notice');
          assert(rows()[0].matches('.notice-row')&&rows()[0].textContent.includes('사흘 전에 끝난 일')&&rows()[0].textContent.includes('3일 전')&&rows()[0].querySelector('small').textContent==='업무 없는 대화 › CLAUDE 대화 · ${there.slice(-6)} · Claude · 1시간 12분'&&q('#notices-read-all').hidden,'a read notice is a plain line with its text, when it came, where it came from and how long it took: '+rows()[0].textContent);
          assert(rows().every(r=>r.title&&r.title===(r.querySelector('.notice-text')||r.firstElementChild).textContent),'hovering a notification shows its whole text');
          assert(tab('전체').textContent==='전체 1'&&tab('안 읽음').textContent==='안 읽음 0'&&tab('전체').getAttribute('aria-pressed')==='true','the list shows all notices first and counts the unread ones');
          assert([...q('#notices-settings').querySelectorAll('label')].map(l=>l.firstChild.textContent+':'+l.querySelector('select').value).join('|')==='자동으로 남기기:5|AI가 알림 남기기:on|리마인더·마감 알림:1|새 알림 잠깐 띄우기:5|쪽지 자리:top|보관:7|최대 개수:100'&&!q('#notices-more').open&&q('#notices-more > summary').textContent==='알림 설정'&&q('#notices-more').getBoundingClientRect().bottom<=q('#notices-tabs').getBoundingClientRect().top+1&&getComputedStyle(q('#notices-top')).position==='sticky','the six settings sit folded under one line above the list, in the part that stays put while the list scrolls');
          const at=q('#notices').getBoundingClientRect(),bell=q('#notices-open').getBoundingClientRect();
          assert(at.top>=bell.bottom&&Math.abs(at.right-bell.right)<2,'the list hangs under the bell: '+at.top+' '+bell.bottom);
          q('#notices').hidePopover();
        `);
        notify(
          here,
          "배포 순서 정리 끝. #2를 검토로 올렸습니다 " + "알".repeat(200),
        );
        await js(`
          await refreshNotices();
          await wait(()=>q('#notices-count').textContent==='1'&&slip().length===1,'a notice the AI leaves with jipsa notify raises the count and sticks a slip under the bell');
          assert(slip()[0].textContent.includes('결제 알림 › CLAUDE 대화 · ${here.slice(-6)} · Claude')&&slip()[0].textContent.includes('AI가 남김')&&slip()[0].textContent.includes('배포 순서 정리 끝')&&slip()[0].dataset.color,'the slip is a post-it in the colour of its Work with the Work, the AI and the result: '+slip()[0].textContent);
          await wait(()=>slip()[0].getAnimations().every(a=>a.playState==='finished'),'the slip settles');
          const stuck=slip()[0].getBoundingClientRect(),under=q('#notices-open').getBoundingClientRect();
          assert(stuck.top>=under.bottom-3&&stuck.top<under.bottom+20&&Math.abs(stuck.right-under.right)<12,'the slip sticks right under the bell: '+[stuck.top,under.bottom,stuck.right,under.right]);
          q('#notices-open').click();
          await wait(()=>rows().length===2&&!slip().length,'opening the list puts the slip away');
          assert(q('#notices-list').scrollWidth<=q('#notices-list').clientWidth,'a long unbroken notice stays inside the list: '+q('#notices-list').scrollWidth+' > '+q('#notices-list').clientWidth);
          assert(rows()[0].matches('.notice-paper')&&rows()[0].querySelector('.notice-unread').textContent==='안 읽음'&&getComputedStyle(rows()[0],'::after').width==='12px'&&rows()[0].textContent.includes('AI가 남김')&&rows()[1].matches('.notice-row')&&!q('#notices-read-all').hidden,'the unread notice comes first as a post-it with a folded corner and the word, the read one stays a plain line');
          tab('안 읽음').click();
          await wait(()=>rows().length===1&&tab('안 읽음').getAttribute('aria-pressed')==='true','the unread filter keeps only the post-its');
          tab('전체').click();
          await wait(()=>rows().length===2);
          setting('ai').value='off';setting('ai').dispatchEvent(new Event('change'));
          await wait(()=>rows().length===1&&q('#notices-count').textContent==='','turning off AI notices hides the ones the AI left');
          setting('ai').value='on';setting('ai').dispatchEvent(new Event('change'));
          await wait(()=>rows().length===2&&q('#notices-count').textContent==='1','turning it back on shows them again');
          q('#open-glance').click();
          await wait(()=>!q('#glance').hidden,'the weekly report is open');
          if(!q('#notices').matches(':popover-open'))q('#notices-open').click();
          await wait(()=>q('#notices').matches(':popover-open')&&rows().length===2,'the list is open over the weekly report');
          rows()[0].click();
          await wait(()=>selected===${JSON.stringify(here)}&&!q('#notices').matches(':popover-open')&&q('#glance').hidden,'pressing a notice goes to its conversation, also from the weekly report, and closes the list');
          await wait(async()=>(await rpc('notice_list',{keep:7,max:100})).notices.every(n=>n.read)&&q('#notices-count').textContent==='','and marks it read');
        `);
        await js(`document.hasFocus=()=>true;await refreshNotices();`);
        notify(here, "보고 있던 대화의 AI가 남긴 알림");
        await js(`
          await refreshNotices();
          await wait(()=>q('#notices-count').textContent==='1'&&slip().some(n=>n.textContent.includes('보고 있던 대화의 AI가 남긴 알림')),'a notice the AI leaves from the conversation the person is looking at still raises the count and shows a slip');
          const mine=(await rpc('notice_list',{keep:7,max:100})).notices.find(n=>n.text==='보고 있던 대화의 AI가 남긴 알림');
          assert(!mine.read,'it stays unread');
          await rpc('notice_read',{id:mine.id});delete document.hasFocus;await refreshNotices();
          await wait(()=>q('#notices-count').textContent===''&&!slip().length,'the check leaves nothing unread and its slip goes away');
        `);
        await js(
          `setting('slip').value='0';setting('slip').dispatchEvent(new Event('change'));`,
        );
        notify(there, "전체 테스트 412개 통과");
        notify(there, "정산 조사 끝");
        await js(`
          await refreshNotices();
          await wait(()=>q('#notices-count').textContent==='2','two more notices count as two');
          assert(!slip().length&&localStorage.getItem('jipsa.notices.slip')==='0','with the slip turned off a new notice only raises the count');
        `);
        notify(here, "보던 대화에 온 답");
        await js(`
          q('#open-glance').click();
          await wait(()=>!q('#glance').hidden,'the weekly report is open again');
          await refreshNotices();
          q('#notices-open').click();
          await wait(()=>rows().length===6,'the list shows the notice of the conversation left open too');
          rows().find(r=>r.textContent.includes('정산 조사 끝')).click();
          await wait(()=>selected===${JSON.stringify(there)}&&!q('#notices').matches(':popover-open'),'pressing a notice of another conversation goes there');
          const left=(await rpc('notice_list',{keep:7,max:100})).notices;
          assert(left.find(n=>n.text==='정산 조사 끝').read&&!left.find(n=>n.text==='보던 대화에 온 답').read,'pressing a notice marks that notice read, not the unread ones of the conversation that was open');
          await selectSession(${JSON.stringify(here)});
          q('#notices-open').click();
          await wait(()=>rows().length===6);
          q('#notices-read-all').click();
          await wait(()=>q('#notices-count').textContent===''&&rows().every(r=>r.matches('.notice-row'))&&q('#notices-read-all').hidden,'"모두 읽기" marks every notice read');
          setting('keep').value='1';setting('keep').dispatchEvent(new Event('change'));
          await wait(()=>rows().length===5&&!rows().some(r=>r.textContent.includes('사흘 전')),'keeping one day drops the notice from three days ago');
          assert(localStorage.getItem('jipsa.notices.keep')==='1','the choice is remembered');
          setting('auto').value='0';setting('auto').dispatchEvent(new Event('change'));
          assert(localStorage.getItem('jipsa.notices.auto')==='0','leaving notices automatically can be turned off');
        `);
        await js(
          `q('#notices').hidePopover();setting('slip').value='30';setting('slip').dispatchEvent(new Event('change'));setting('place').value='bottom';setting('place').dispatchEvent(new Event('change'));`,
        );
        notify(here, "첫째 답");
        await js(
          `await refreshNotices();await wait(()=>slip().length===1,'a slip sticks again once the time is set');`,
        );
        notify(there, "둘째 답");
        await js(`
          await refreshNotices();
          await wait(()=>slip().length===2,'a second answer sticks a second slip');
          await wait(()=>slip().every(n=>n.getAnimations().every(a=>a.playState==='finished')),'the slips settle');
          const [newest,older]=slip().map(n=>n.getBoundingClientRect());
          assert(slip()[0].textContent.includes('둘째 답')&&q('#notice-slips').dataset.place==='bottom'&&innerHeight-newest.bottom<90&&older.bottom<=newest.top+8,'with the place set to the bottom the slips stack up from the bottom right, the newest lowest: '+[innerHeight,newest.top,newest.bottom,older.bottom]);
        `);
        notify(here, "셋째 답");
        await js(`
          await refreshNotices();
          await wait(()=>slip().length===2&&slip()[0].textContent.includes('셋째 답')&&!slip().some(n=>n.textContent.includes('첫째 답')),'a third answer takes the place of the oldest slip, so at most two show');
          slip()[1].click();
          await wait(()=>selected===${JSON.stringify(there)}&&!slip().length,'pressing a slip goes to its conversation');
        `);
        for (let i = 0; i < 12; i++) notify(here, "지난 답 " + i);
        await js(`
          await refreshNotices();
          await rpc('notice_read',{all:true});
          await refreshNotices();
          q('#notices-open').click();
          await wait(()=>q('#notices').matches(':popover-open')&&q('#notices-older'));
          const lines=()=>[...document.querySelectorAll('#notices-list .notice-row')],total=Number(q('#notices-tabs button').textContent.replace(/\\D/g,''));
          assert(lines().length===8&&q('#notices-older').textContent==='이전 알림 '+(total-8)+'개 더 보기','read notices show eight lines and fold the rest under one line: '+lines().length+' '+q('#notices-older').textContent);
          q('#notices').style.maxHeight='320px';q('#notices').scrollTop=400;
          await wait(()=>q('#notices').scrollTop>0&&Math.abs(q('#notices-top').getBoundingClientRect().top-q('#notices').getBoundingClientRect().top)<3,'the title, settings line and filter stay put while the list scrolls');
          q('#notices-older').click();
          await wait(()=>lines().length===total&&!q('#notices-older'),'the fold opens to every notice');
          q('#notices').style.maxHeight='';q('#notices').hidePopover();
        `);
        await js(`
          const day=(n)=>{const d=new Date(Date.now()+n*864e5);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
          window.toasts=[];window.Notification=class{constructor(title,options){this.title=title;this.body=options.body;toasts.push(this);}};
          document.hasFocus=()=>false;
          window.note=(await rpc('memo_save',{content:'차 점검 예약',remind_on:day(-1)})).note;
          window.cardNumber=(await rpc('task_add',{work_id:${JSON.stringify(work)},title:'환불 고치기',due:day(-1)})).task.number;
          window.later=(await rpc('memo_save',{content:'한참 뒤',remind_on:day(9)})).note;
        `);
        {
          const past = new SqliteRepository(join(dataDir, "work.db"));
          for (const { id } of past.rows("memos"))
            past.update("memos", { id }, { updated_at: 1 });
          past.update("work_tasks", { work_id: work }, { updated: 1 });
          past.close();
        }
        await js(`
          setting('place').value='top';setting('place').dispatchEvent(new Event('change'));
          await refreshMemos();await refreshDueSoon();await refreshNotices();
          const mine=async()=>(await rpc('notice_list',{keep:7,max:100})).notices.filter(n=>n.source==='reminder');
          await wait(async()=>(await mine()).length===2,'the note and the card whose day has come each leave a notice, and the far one does not');
          await wait(()=>slip().some(n=>n.textContent.includes('메모 리마인더')&&n.textContent.includes('D+1 · 차 점검 예약'))&&slip().some(n=>n.textContent.includes('카드 마감 · 결제 알림')&&n.textContent.includes('환불 고치기')),'both stick as slips: '+slip().map(n=>n.textContent));
          assert(toasts.length>=1&&toasts[0].title&&toasts.reduce((n,x)=>n+1+Number((x.body.match(/ \\+(\\d+)$/)||[0,0])[1]),0)===2,'with the window behind other apps the computer shows them too: '+JSON.stringify(toasts));
          const shown=toasts.length;await refreshNotices();await refreshNotices();
          assert((await mine()).length===2&&toasts.length===shown,'they come only once');
          if(window.shotReminders)return 'shot';
          slip().find(n=>n.textContent.includes('환불 고치기')).click();
          await wait(()=>q('[data-remind="task:'+${JSON.stringify(work)}+':'+cardNumber+'"]'),'pressing the card notice opens its card, where the time can be chosen');
          const pick=q('[data-remind^="task:"]');
          assert(pick.selectedOptions[0].textContent==='기본값 (1일 전)','a card starts with the default');
          pick.value='3';pick.dispatchEvent(new Event('change'));
          await refreshNotices();
          assert((await rpc('reminder_check',{before:1})).before['task:'+${JSON.stringify(work)}+':'+cardNumber]===3,'its own choice is kept');
        `);
        console.log(
          JSON.stringify({
            result: "pass",
            dataDir,
            scenarios: [
              "the bell sits in the title row and opens the list under it",
              "a notice from jipsa notify raises the count and shows a slip",
              "an unread notice is marked in words; pressing it goes to the conversation and marks it read, and leaves the unread ones of the conversation that was open",
              "AI notices can be turned off and on",
              "모두 읽기 marks every notice read",
              "a long list keeps its top in place and folds older read notices",
              "slips stack to two, from the top or the bottom as chosen",
              "the keep period drops older notices and is remembered",
              "a note reminder and a card due date leave one notice each, also outside the window, and open what they name",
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
