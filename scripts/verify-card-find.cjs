require("./hidden-windows.cjs");
const { app } = require("electron");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-card-find-"));
process.env.JIPSA_DATA_DIR = dataDir;
writeFileSync(join(dataDir, "language.json"), '"ko"');
const timeout = setTimeout(() => app.exit(1), 170000);
const helpers = `
  const wait=async(p,msg)=>{for(let i=0;i<900;i++){if(await p())return;await new Promise(r=>setTimeout(r,30));}throw Error('Timed out: '+msg);};
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  const q=(s)=>document.querySelector(s),all=(s)=>[...document.querySelectorAll(s)];
  const mac=/Mac/.test(navigator.platform);
  const press=(target,key,more={})=>target.dispatchEvent(new KeyboardEvent('keydown',{key,code:key.length===1?'Key'+key.toUpperCase():key,bubbles:true,cancelable:true,...more}));
  const command=(more={})=>({metaKey:mac,ctrlKey:!mac,...more});
  const find=()=>q('#card-find'),box=()=>find().querySelector('input');
  const rows=()=>all('#card-find .card-find-row').map(r=>[r.querySelector('.card-find-status').textContent,r.querySelector('.card-find-title').textContent,r.querySelector('.card-find-where').textContent].join(' | '));
  const whens=()=>all('#card-find .card-find-when').map(w=>w.textContent);
  const groups=()=>all('#card-find .card-find-group').map(g=>g.textContent);
  const ask=async(text,n)=>{box().value=text;box().dispatchEvent(new Event('input'));await wait(()=>rows().length===n&&find().querySelector('.card-find-bar small').textContent===n+'장','"'+text+'" finds '+n+' cards');};
`;
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const { Workspace, WorkTasks } = require("../dist/packages/application");
  const repo = new SqliteRepository(join(dataDir, "work.db"));
  const space = new Workspace(repo),
    tasks = new WorkTasks(repo);
  const make = async (title) =>
    (await space.dispatch("create_work", { title, brief: "b", references: [] }))
      .work.id;
  const pay = await make("결제 알림"),
    settle = await make("정산");
  tasks.add(pay, { title: "재시도 설정", criteria: "c" });
  tasks.add(pay, { title: "알림 스토리", criteria: "c", kind: "story" });
  tasks.add(pay, { title: "알림 묶기", criteria: "c", story: 2 });
  tasks.add(settle, { title: "정산 파일", criteria: "c", why: "알림이 늦다" });
  tasks.add(settle, { title: "휴일 미루기", criteria: "c" });
  tasks.move(pay, 3, "doing", "시작", "cli");
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  repo.update(
    "work_tasks",
    { work_id: settle, number: 1 },
    { updated: new Date(2020, 0, 2, 9).getTime() / 1000 },
  );
  repo.update(
    "work_tasks",
    { work_id: settle, number: 2 },
    { updated: yesterday.getTime() / 1000 },
  );
  const talk = (
    await space.dispatch("session", { agent: "claude", cwd: dataDir })
  ).session.id;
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
          openWorkBoard(${JSON.stringify(pay)});
          await wait(()=>q('#task-board-title').textContent==='결제 알림'&&q('.task-card'),'the Work board opens');
          q('#task-new').click();
          const title=q('.paper-create [name=title]'), originalConfirm=window.confirm;
          title.value='아직 적는 중';
          let confirmations=0;
          window.confirm=()=>++confirmations===2;
          press(title,'f',command({shiftKey:true}));
          assert(confirmations===1&&q('#task-dialog').open&&title.value==='아직 적는 중'&&!find().open,'declining to discard a new card keeps its draft when using the find shortcut');
          press(title,'f',command({shiftKey:true}));
          await wait(()=>find().open&&!q('#task-dialog').open,'confirming the discard opens the card find');
          window.confirm=originalConfirm;
          find().close();
          assert(q('#task-find').textContent==='카드 찾기 · 번호나 말'+(mac?'⌘F':'Ctrl+F'),'the board box names the card find and its shortcut');
          press(document.body,'f',command());
          await wait(()=>find().open&&document.activeElement===box(),'the find shortcut on the board opens the card find');
          assert(!rows().length&&find().querySelector('.card-find-foot').textContent.includes('Esc 닫기'),'it starts empty with the key hints');
          await ask('#1',2);
          assert(JSON.stringify(groups())==='["이 업무 · 결제 알림","다른 업무"]','cards of this Work come first, then other Works');
          assert(rows()[0]==='○ 시작 전 | #1재시도 설정 | 스토리 없음'&&rows()[1]==='○ 시작 전 | #1정산 파일 | 정산 · 스토리 없음','a number finds that card in every Work, with its status, Work and Story');
          assert(/^오늘 \\d\\d:\\d\\d$/.test(whens()[0])&&whens()[1]==='2020-01-02','each card shows when it last changed: the time for today, the full date for an older year');
          await ask('알림   묶기',1);
          assert(all('#card-find .card-find-row mark').map(m=>m.textContent).join()==='알림,묶기','the words used for matching are highlighted separately despite extra spaces');
          await ask('알림',3);
          assert(rows()[0]==='◐ 진행 중 | #3알림 묶기 | 스토리 #2 · 알림 스토리'&&rows()[1]==='○ 시작 전 | 스토리 #2알림 스토리 | 스토리','the card changed last comes first, a Story is marked as one and a card names its Story');
          assert(rows()[2]==='○ 시작 전 | #1정산 파일 | 정산 · 스토리 없음 · "왜"에서 찾음','a card found outside its title says where the words were found');
          assert(all('#card-find .card-find-row mark').map(m=>m.textContent).join()==='알림,알림','the found words are marked in the titles');
          assert(find().querySelector('[aria-selected="true"] .card-find-title').textContent==='#3알림 묶기','the first card is chosen');
          press(box(),'ArrowDown');
          assert(find().querySelector('[aria-selected="true"] .card-find-title').textContent==='스토리 #2알림 스토리','the down arrow chooses the next card');
          const third=(await rpc('task_list',{work_id:${JSON.stringify(pay)}})).tasks.find(t=>t.number===3);
          await rpc('task_edit',{work_id:${JSON.stringify(pay)},number:3,version:third.version,title:'알림 묶기 바뀜'});
          await wait(()=>rows()[0].includes('#3알림 묶기 바뀜')&&find().querySelector('[aria-selected="true"] .card-find-title')?.textContent==='스토리 #2알림 스토리','an open card find shows a change made elsewhere without typing, and keeps the chosen card');
          press(box(),'Enter');
          await wait(()=>!find().open&&q('#task-dialog').open&&q('#task-dialog-title').textContent.startsWith('#2 '),'Enter opens the chosen card');
          press(document.body,'f',command());
          assert(!find().open,'the plain find shortcut does not leave an open card');
          press(document.body,'f',command({shiftKey:true}));
          await wait(()=>find().open&&!q('#task-dialog').open,'with Shift the shortcut closes the open card and opens the card find');
          find().close();
          q('#task-find').click();
          await wait(()=>find().open&&box().value==='','the board box opens it again, empty');
          await ask('#3',1);
          box().value='휴일';box().dispatchEvent(new Event('input'));press(box(),'Enter');
          await wait(()=>!find().open&&q('#task-dialog').open&&q('#task-dialog-title').textContent.startsWith('#2 '),'Enter pressed before the list catches up opens the card that matches the words now in the box');
          q('#task-dialog').close();
          q('#task-find').click();
          await wait(()=>find().open&&box().value==='','the board box opens it again, empty');
          await ask('휴일',1);
          assert(whens()[0]==='어제','a card changed yesterday says so');
          press(box(),'Enter',command());
          await wait(()=>!find().open&&q('#task-board-title').textContent==='정산'&&!q('#task-dialog').open,'Enter with the command key goes to that Work board');
          q('#task-find').click();
          box().value='없는 말';box().dispatchEvent(new Event('input'));
          await wait(()=>find().querySelector('.card-find-none')?.textContent==='찾은 카드가 없습니다','no match says so');
          find().dispatchEvent(new MouseEvent('click',{bubbles:true}));
          assert(!find().open,'a click outside closes it');
          q('#open-glance').click();
          await wait(()=>!q('#glance').hidden,'the glance page opens');
          press(document.body,'f',command());
          await wait(()=>find().open,'the find shortcut on the glance page opens the card find');
          await ask('#1',2);
          assert(!groups().length&&rows().every(r=>/ \\| (결제 알림|정산) · /.test(r)),'without a Work on screen every card names its Work');
          find().close();
          await selectSession(${JSON.stringify(talk)});
          await wait(()=>q('.xterm'),'a conversation opens');
          press(q('.xterm'),'f',command());
          assert(!find().open,'the plain find shortcut in a conversation is not the card find');
          press(q('.xterm'),'f',command({shiftKey:true}));
          await wait(()=>find().open&&!q('.terminal-find:not([hidden])')&&!q('.conversation-find:not([hidden])'),'with Shift the shortcut opens the card find from a conversation too');
          find().close();
        `);
        console.log(
          JSON.stringify({
            result: "pass",
            dataDir,
            scenarios: [
              "the find shortcut and the board box open the card find",
              "a number or words find cards of every Work, this Work first",
              "each card shows its status, Work and Story, where the words were found, and when it last changed, newest first",
              "arrows choose, Enter opens the card that matches the words in the box, Enter with the command key goes to the Work board",
              "the plain shortcut stays with the conversation find, Shift opens the card find anywhere",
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
