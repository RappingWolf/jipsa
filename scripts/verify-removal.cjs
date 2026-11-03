require("./hidden-windows.cjs");
const { app } = require("electron");
const {
  existsSync,
  mkdirSync,
  mkdtempSync,
  writeFileSync,
} = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-removal-"));
process.env.JIPSA_DATA_DIR = dataDir;
writeFileSync(join(dataDir, "language.json"), '"ko"');
const timeout = setTimeout(() => app.exit(1), 170000);
const helpers = `
  const wait=async(p,msg)=>{for(let i=0;i<1200;i++){if(await p())return;await new Promise(r=>setTimeout(r,30));}throw Error('Timed out: '+msg);};
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  const menuOf=(label)=>[...document.querySelectorAll('.navigation-more')].find(b=>b.getAttribute('aria-label')===label);
  const item=(text)=>[...document.querySelectorAll('.navigation-menu:popover-open button')].find(b=>b.textContent===text);
  const asked=[];let answer=false;window.confirm=(text)=>{asked.push(text);return answer;};
`;
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const { Workspace, WorkTasks } = require("../dist/packages/application");
  const repo = new SqliteRepository(join(dataDir, "work.db"));
  const space = new Workspace(repo);
  const make = async (title) =>
    (await space.dispatch("create_work", { title, brief: "b", references: [] }))
      .work.id;
  const open = async (work_id) =>
    (
      await space.dispatch("session", {
        agent: "claude",
        cwd: dataDir,
        work_id,
      })
    ).session.id;
  const gone = await make("지울 업무"),
    kept = await make("남을 업무"),
    inside = await open(gone),
    other = await open(kept),
    alone = await open();
  const tasks = new WorkTasks(repo);
  for (const title of ["카드 하나", "카드 둘"])
    tasks.add(gone, { title, criteria: "c" });
  tasks.add(kept, { title: "남는 카드", criteria: "c" });
  space.saveMemo({ content: "업무 메모", work_id: gone }, "user");
  space.saveMemo({ content: "대화 메모", session_id: inside }, "user");
  repo.update("sessions", { id: inside }, { title: "안쪽 대화" });
  repo.update("sessions", { id: alone }, { title: "혼자 대화" });
  repo.close();
  const attached = join(dataDir, "attachments", inside, "a.png");
  mkdirSync(join(attached, ".."), { recursive: true });
  writeFileSync(attached, "x");
  app.once("browser-window-created", (_event, win) => {
    win.webContents.once("did-finish-load", async () => {
      try {
        const js = (code) =>
          win.webContents.executeJavaScript(
            `(async () => {${helpers}${code}})()`,
          );
        await js(`
          await wait(()=>build&&listing.works?.length===2&&listing.sessions?.length===3,'two Works and three conversations load');
          await selectSession(${JSON.stringify(alone)});
          menuOf('대화 메뉴 · 혼자 대화').click();
          await wait(()=>item('대화 지우기…'),'the conversation menu has delete');
          assert(!item('대화 지우기…').disabled&&item('대화 종료').disabled,'a conversation that is not running can be deleted and has nothing to end');
          item('대화 지우기…').click();
          await wait(()=>asked.length===1,'deleting a conversation asks first');
          assert(asked[0].includes('혼자 대화')&&asked[0].includes('되돌릴 수 없습니다')&&asked[0].includes('그대로 남습니다'),'the question names the conversation and says what stays: '+asked[0]);
          await refresh();assert(listing.sessions.length===3,'answering no deletes nothing');
          answer=true;
          menuOf('대화 메뉴 · 혼자 대화').click();await wait(()=>item('대화 지우기…'));item('대화 지우기…').click();
          await wait(()=>listing.sessions.length===2&&!document.querySelector('.session-row[data-session="${alone}"]'),'answering yes removes the conversation from the list');
          await wait(()=>!$('welcome').hidden&&selected!==${JSON.stringify(alone)},'the deleted conversation leaves the screen');

          await selectSession(${JSON.stringify(inside)});
          answer=false;
          menuOf('업무 메뉴 · 지울 업무').click();
          await wait(()=>item('업무 지우기…'),'the Work menu has delete');
          item('업무 지우기…').click();
          await wait(()=>asked.length===3,'deleting a Work asks first');
          assert(asked[2].includes('지울 업무')&&asked[2].includes('대화 1 · 카드 2 · 문서 0 · 메모 2')&&asked[2].includes('되돌릴 수 없습니다'),'the question lists what goes with the Work: '+asked[2]);
          await refresh();assert(listing.works.length===2,'answering no deletes nothing');
          answer=true;
          menuOf('업무 메뉴 · 지울 업무').click();await wait(()=>item('업무 지우기…'));item('업무 지우기…').click();
          await wait(()=>listing.works.length===1&&listing.works[0].title==='남을 업무'&&listing.sessions.length===1,'answering yes removes the Work and its conversation');
          await wait(()=>!$('welcome').hidden,'its conversation leaves the screen');
          assert((await rpc('memo_list')).notes.length===0,'its notes are gone');
          await refresh();assert(listing.sessions[0].id===${JSON.stringify(other)},'the other Work keeps its conversation');
          const second=(await rpc('session',{agent:'claude',cwd:${JSON.stringify(dataDir)},work_id:${JSON.stringify(kept)},title:'둘째 대화'})).session.id;
          await refresh();await selectSession(second);
          collapsedWorks.delete(${JSON.stringify(kept)});draw();
          await wait(()=>menuOf('대화 메뉴 · 둘째 대화'),'the second conversation is listed: '+[...document.querySelectorAll('.navigation-more')].map(b=>b.getAttribute('aria-label')).join(' / '));
          menuOf('대화 메뉴 · 둘째 대화').click();await wait(()=>item('대화 지우기…'));item('대화 지우기…').click();
          await wait(()=>listing.sessions.length===1&&selected===${JSON.stringify(other)}&&$('welcome').hidden,'deleting the open conversation shows the next conversation of its Work');
        `);
        if (existsSync(attached)) throw Error("the attachment stayed on disk");
        console.log(
          JSON.stringify({
            result: "pass",
            dataDir,
            scenarios: [
              "the conversation menu deletes a conversation after asking",
              "the Work menu deletes a Work after listing what goes with it",
              "answering no deletes nothing",
              "deleting the open conversation shows the next conversation of its Work",
              "the deleted Work's conversations, notes and files are gone and the other Work stays",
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
