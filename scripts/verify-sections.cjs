require("./hidden-windows.cjs");
const { app } = require("electron");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-sections-"));
process.env.JIPSA_DATA_DIR = dataDir;
writeFileSync(join(dataDir, "language.json"), '"ko"');
const timeout = setTimeout(() => app.exit(1), 80000);
const windows = process.platform === "win32";
const helpers = `
  const wait=async(p,msg)=>{for(let i=0;i<500;i++){if(await p())return;await new Promise(r=>setTimeout(r,30));}throw Error('Timed out: '+msg);};
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  const q=(s)=>document.querySelector(s),all=(s)=>[...document.querySelectorAll(s)];
  const box=(name)=>all('#work-list .work-section').find(b=>b.querySelector('.section-name').textContent===name);
  const menu=(name,item)=>[...box(name).querySelectorAll('.navigation-menu button')].find(b=>b.textContent===item);
`;
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const { Workspace, WorkSections } = require("../dist/packages/application");
  const repo = new SqliteRepository(join(dataDir, "work.db"));
  const space = new Workspace(repo),
    sections = new WorkSections(repo, () => {});
  const work = (
    await space.dispatch("create_work", {
      title: "결제 알림",
      brief: "b",
      references: [],
    })
  ).work.id;
  const { session } = await space.dispatch("session", {
    agent: "claude",
    cwd: dataDir,
    work_id: work,
  });
  repo.update("sessions", { id: session.id }, { title: "구현" });
  const print = (value) => ({ out: JSON.stringify(value), failed: null });
  const show = (text) =>
    windows ? `Write-Output '${text}'` : `printf '%s' '${text}'`;
  sections.save(
    work,
    {
      name: "이 업무의 PR",
      about: "GitHub에서 이 업무의 PR 상태",
      command: show(
        JSON.stringify({
          rows: [{ text: "새로 받은 줄", side: "승인 2", state: "good" }],
        }),
      ),
      cwd: dataDir,
    },
    print({
      rows: [
        { text: "재시도 횟수 수정", side: "승인 2", state: "good" },
        {
          text: "환불 문구 고치기",
          side: "빌드 실패",
          state: "bad",
          detail: "테스트 2개 실패\n리뷰 기다리는 사람: 김하나",
          link: "https://example.com/pr/2",
          say: "이 빌드 실패 고쳐줘",
        },
      ],
    }),
  );
  sections.save(
    work,
    {
      name: "QA 진행",
      about: "QA 카드",
      command: "exit 3",
      cwd: dataDir,
    },
    print({ done: 7, total: 12, label: "통과" }),
  );
  repo.close();
  app.once("browser-window-created", (_e, win) => {
    win.webContents.once("did-finish-load", async () => {
      const js = (code) =>
        win.webContents.executeJavaScript(
          `(async()=>{${helpers}${code}})()`,
          true,
        );
      const shot = async (name) => {
        if (!process.env.SHOTS) return;
        await new Promise((r) => setTimeout(r, 400));
        writeFileSync(
          join(process.env.SHOTS, name + ".png"),
          (await win.webContents.capturePage()).toPNG(),
        );
      };
      try {
        win.setSize(1120, 860);
        const checks = [];
        await js(`
          await wait(()=>build&&listing.sessions?.length===1,'list');
          await selectSession(listing.sessions[0].id);
          q('#work-list .fold').click();
          await wait(()=>box('이 업무의 PR'),'sections');
          assert(!box('이 업무의 PR').querySelector('.section-row'),'a section that is off showed rows');
          box('이 업무의 PR').querySelector('.section-turn-on').click();
          await wait(()=>q('.section-dialog[open]'),'dialog');
          assert(q('.section-dialog .section-command').textContent.length>5,'no command in the dialog');
          assert(q('.section-dialog').textContent.includes('빌드 실패'),'no result in the dialog');
        `);
        await shot("section-dialog");
        checks.push(
          "a new section shows only its name and Turn on, which opens its result and command first",
        );
        await js(`
          q('.section-dialog .primary').click();
          await wait(()=>box('이 업무의 PR').querySelectorAll('.section-row').length===2,'rows after turning on');
          const line=box('이 업무의 PR').querySelectorAll('.section-row')[1];
          line.click();
          await wait(()=>box('이 업무의 PR').querySelector('.section-detail'),'detail');
          const detail=box('이 업무의 PR').querySelector('.section-detail');
          assert(detail.textContent.includes('김하나'),'detail text');
          assert([...detail.querySelectorAll('button')].map(b=>b.textContent).join()==='열기,대화에 넣기','detail buttons');
          assert(box('이 업무의 PR').scrollWidth<=box('이 업무의 PR').clientWidth,'section wider than the list');
        `);
        checks.push("a row opens its detail with Open and Put in conversation");
        await js(`
          box('QA 진행').querySelector('.section-turn-on').click();
          q('.section-dialog .primary').click();
          await wait(()=>box('QA 진행').querySelector('.section-track'),'progress');
          assert(q('.section-track>span').style.width.startsWith('58.3'),'bar width');
        `);
        await shot("section-open");
        await js(`document.documentElement.dataset.mode='dark'`);
        await shot("section-dark");
        await js(`document.documentElement.dataset.mode='light';
          box('QA 진행').querySelector('.section-name').click();
          await wait(()=>!box('QA 진행').querySelector('.section-track'),'fold');
          assert(box('QA 진행').querySelector('.section-head small').textContent==='7 / 12','folded value');
          box('QA 진행').querySelector('.section-name').click();
          await wait(()=>box('QA 진행').querySelector('.section-track'),'unfold');
        `);
        checks.push("the name folds a section and the latest value stays");
        await js(`
          menu('이 업무의 PR','지금 새로 받기').click();
          await wait(()=>box('이 업무의 PR').textContent.includes('새로 받은 줄'),'refreshed row');
          menu('QA 진행','지금 새로 받기').click();
          await wait(()=>box('QA 진행').querySelector('div.section-failed'),'failure reason');
          assert(box('QA 진행').querySelector('.section-track'),'the last result went away on failure');
        `);
        await shot("section-failed");
        checks.push(
          "refresh runs the command, and a failure keeps the last result with a reason",
        );
        await js(`
          menu('QA 진행','위로 이동').click();
          await wait(()=>q('#work-list .section-name').textContent==='QA 진행','order');
          [...box('이 업무의 PR').querySelectorAll('.navigation-more')].at(-1).click();
          await wait(()=>!box('이 업무의 PR'),'delete');
        `);
        await shot("section-undo");
        await js(`
          q('#alert button').click();
          await wait(()=>box('이 업무의 PR'),'undo');
          assert(box('이 업무의 PR').textContent.includes('새로 받은 줄'),'undo lost the result');
        `);
        checks.push("sections move, × deletes at once and Undo brings it back");
        console.log(JSON.stringify({ result: "pass", dataDir, checks }));
        clearTimeout(timeout);
        app.exit(0);
      } catch (e) {
        console.log(JSON.stringify({ result: "fail", error: String(e) }));
        app.exit(1);
      }
    });
  });
  require("../dist/apps/desktop/main/index.js");
})().catch((e) => {
  console.log(e);
  app.exit(1);
});
