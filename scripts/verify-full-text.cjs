require("./hidden-windows.cjs");
const { app } = require("electron");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { spawnSync } = require("node:child_process");
const { tmpdir } = require("node:os");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-full-text-"));
process.env.JIPSA_DATA_DIR = dataDir;
writeFileSync(join(dataDir, "language.json"), '"ko"');
const timeout = setTimeout(() => app.exit(1), 170000);
const story =
    "결제 승인 페이지에서 SMS 코드를 보내기 전에 reCAPTCHA를 확인하고 실패하면 다시 묻기",
  card =
    "신규 가입 온보딩 화면의 OTP 발송이 reCAPTCHA를 명시적으로 건너뛰게 하는 설정 넣기";
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const { Workspace, WorkTasks } = require("../dist/packages/application");
  const db = join(dataDir, "work.db");
  const repo = new SqliteRepository(db);
  const tasks = new WorkTasks(repo);
  const work = (
    await new Workspace(repo).dispatch("create_work", {
      title: "가입",
      brief: "b",
      references: [],
    })
  ).work.id;
  tasks.add(work, { title: story, criteria: "c", kind: "story" });
  tasks.add(work, {
    title: card,
    criteria: "c",
    due: new Date(Date.now() + 86400000).toLocaleDateString("sv-SE"),
  });
  tasks.add(work, { title: story, criteria: "c", story: 1 });
  for (const number of [2, 3]) {
    const url = "https://github.com/acme/app/pull/" + number;
    tasks.note(work, number, { prs: [url], pr_states: [[url, "merged"]] });
  }
  repo.close();
  for (const number of ["3", "2"]) {
    const out = JSON.parse(
      spawnSync(
        process.execPath,
        [
          join(__dirname, "../dist/apps/cli/index.js"),
          db,
          work,
          "deploy",
          "add",
          "11-24 배포",
          number,
          "--service",
          "api@a1b2c3" + number,
        ],
        {
          encoding: "utf8",
          env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
        },
      ).stdout,
    );
    if (out.error) throw Error(out.error.message);
  }
  app.once("browser-window-created", (_event, win) => {
    win.webContents.once("did-finish-load", async () => {
      try {
        await win.webContents.executeJavaScript(`(async () => {
          const wait=async(p,msg)=>{for(let i=0;i<1200;i++){if(await p())return;await new Promise(r=>setTimeout(r,25));}throw Error('Timed out: '+msg);};
          const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
          const over=(e)=>e.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));
          const cut=(e)=>e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).textOverflow==='ellipsis';
          const label=()=>document.querySelector('.full-text');
          await wait(()=>build&&document.querySelector('#deploys-list > .deploy'),'the deploy shows in the left list');
          const block=document.querySelector('#deploys-list > .deploy');block.open=true;
          await wait(()=>document.querySelector('#due-soon-list .decision-title'),'the card with a due date shows in the left list');
          const title=[...document.querySelectorAll('#due-soon-list .decision-title')].find(cut);
          assert(title,'a long title in the left list is cut to one line');
          assert(label().hidden,'nothing floats before the pointer is on a cut text');
          over(title);
          const at=title.getBoundingClientRect(),shown=label().getBoundingClientRect();
          assert(!label().hidden&&label().textContent===title.textContent&&title.textContent.includes(${JSON.stringify(card)}),'the pointer on a cut text shows the whole text');
          assert(Math.abs(shown.left-(at.left-5))<2&&Math.abs(shown.top-(at.top-3))<2&&shown.right<=innerWidth,'the whole text starts where the cut text starts and stays inside the window');
          assert(shown.width>at.width&&getComputedStyle(label()).pointerEvents==='none'&&getComputedStyle(label()).position==='fixed','it floats over the row, moves nothing below and takes no clicks');
          const whole=document.querySelector('#deploys > summary .deploys-label');
          assert(!cut(whole),'the section name is not cut');
          over(whole);
          assert(label().hidden,'a text that is not cut shows nothing');
          over(title);
          assert(!label().hidden,'it shows again');
          dispatchEvent(new KeyboardEvent('keydown',{key:'a',bubbles:true}));
          assert(label().hidden,'a key press takes it away');
          const chip=[...block.querySelectorAll('.deploy-svc-chip')].find(c=>c.querySelector('.deploy-shared'));
          const shared=chip.querySelector('.deploy-shared');
          shared.click();
          await wait(()=>chip.querySelector('.deploy-shared-items'),'pressing the count opens the items');
          const edge=chip.closest('details').getBoundingClientRect().right;
          assert(chip.getBoundingClientRect().right<=edge,'the opened chip stays inside its box: '+chip.getBoundingClientRect().right+' > '+edge);
          chip.style.maxWidth=chip.parentElement.style.maxWidth='none';
          assert(chip.getBoundingClientRect().right>edge,'the titles are long enough to push the chip out without the limit');
          chip.style.maxWidth=chip.parentElement.style.maxWidth='';
          assert(getComputedStyle(shared).backgroundColor!==getComputedStyle(block.querySelectorAll('.deploy-shared')[1]??document.body).backgroundColor||block.querySelectorAll('.deploy-shared').length===1,'an open count looks different from a closed one');
          const row=[...chip.querySelectorAll('.deploy-shared-items span')].find(cut);
          assert(row,'an item title inside the chip is cut');
          over(row);
          assert(!label().hidden&&label().textContent===row.textContent,'a cut item title inside the chip shows in full too');
          dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));
          assert(label().hidden,'a click takes it away');
        })()`);
        console.log(
          JSON.stringify({
            result: "pass",
            dataDir,
            scenarios: [
              "the pointer on a text cut to one line shows the whole text over it",
              "a text that is not cut shows nothing",
              "a key press or a click takes the whole text away",
              "an opened service chip stays inside the left list",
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
