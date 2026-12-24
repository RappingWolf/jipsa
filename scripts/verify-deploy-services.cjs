require("./hidden-windows.cjs");
const { app } = require("electron");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { spawnSync } = require("node:child_process");
const { tmpdir } = require("node:os");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-deploy-services-"));
process.env.JIPSA_DATA_DIR = dataDir;
writeFileSync(join(dataDir, "language.json"), '"ko"');
const timeout = setTimeout(() => app.exit(1), 170000);
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const {
    Workspace,
    WorkTasks,
    WorkDeploys,
  } = require("../dist/packages/application");
  const db = join(dataDir, "work.db");
  const repo = new SqliteRepository(db);
  const space = new Workspace(repo),
    tasks = new WorkTasks(repo);
  const make = async (title) =>
    (await space.dispatch("create_work", { title, brief: "b", references: [] }))
      .work.id;
  const pay = await make("결제 알림"),
    settle = await make("정산"),
    orders = await make("주문 연동");
  tasks.add(pay, { title: "알림 스토리", criteria: "c", kind: "story" });
  tasks.add(pay, { title: "스토리 없는 카드", criteria: "c" });
  tasks.add(pay, { title: "알림 묶어 보내기", criteria: "c", story: 1 });
  tasks.add(settle, { title: "정산 카드", criteria: "c" });
  tasks.add(orders, { title: "주문 상태 내려주기", criteria: "c" });
  tasks.add(orders, { title: "알림 글 바꾸기", criteria: "c" });
  for (const [work, number] of [
    [pay, 2],
    [pay, 3],
    [settle, 1],
    [orders, 1],
    [orders, 2],
  ]) {
    const url = "https://github.com/acme/app/pull/" + number;
    tasks.note(work, number, { prs: [url], pr_states: [[url, "merged"]] });
  }
  repo.close();
  const cli = (work, ...args) => {
    const out = JSON.parse(
      spawnSync(
        process.execPath,
        [join(__dirname, "../dist/apps/cli/index.js"), db, work, ...args],
        {
          encoding: "utf8",
          env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
        },
      ).stdout,
    );
    if (out.error) throw Error(out.error.message);
  };
  const addTo = (deploy, work, number, ...services) =>
    cli(
      work,
      "deploy",
      "add",
      deploy,
      number,
      ...services.flatMap((service) => ["--service", service]),
    );
  const add = (...args) => addTo("11-24 배포", ...args);
  const stored = new SqliteRepository(db);
  new WorkDeploys(stored).add(pay, 3, {
    name: "11-24 배포",
    services: [
      { service: "api", step: 1, merge_commit: "a1b2c3d" },
      { service: "notifier", step: 2, merge_commit: "e4f5a6b" },
      { service: "web", step: 2, merge_commit: "c7d8e9f" },
    ],
  });
  stored.close();
  add(pay, "2", "api@0a1b2c3");
  add(settle, "1", "batch@9f8e7d6", "api@5f6a7b8");
  addTo("11-25 배포", orders, "1", "orders@1a2b3c4", "gateway:orders@2b3c4d5");
  addTo(
    "11-25 배포",
    orders,
    "2",
    "bot@3c4d5e6",
    "chat:bot@4d5e6f7",
    "docs@5e6f7a8",
  );
  app.once("browser-window-created", (_event, win) => {
    win.webContents.once("did-finish-load", async () => {
      try {
        await win.webContents.executeJavaScript(`(async () => {
          const wait=async(p,msg)=>{for(let i=0;i<1200;i++){if(await p())return;await new Promise(r=>setTimeout(r,25));}throw Error('Timed out: '+msg);};
          const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
          const text=(e)=>e.innerText.replace(/\\s+/g,' ').trim();
          const named=(name)=>[...document.querySelectorAll('#deploys-list > .deploy')].find(b=>text(b.querySelector('summary')).startsWith(name));
          await wait(()=>build&&named('11-24')&&named('11-25'),'the deploys show in the left list');
          const block=named('11-24');block.open=true;
          const items=[...block.querySelectorAll('.deploy-item')];
          assert(items.map(i=>text(i.querySelector('.deploy-item-meta'))).join('|')==='스토리 #1 api→notifier, web|카드 #3 api→notifier, web|카드 #2 api|카드 #1 batch · api','a Story shows above its card in the deploy with the services its cards send out, and each card says its own, in order: '+items.map(i=>text(i.querySelector('.deploy-item-meta'))).join('|'));
          assert(text(items[0].querySelector('.deploy-item-title'))==='알림 스토리'&&items[1].classList.contains('child')&&block.querySelector('.deploy-story .glance-cards').textContent.includes('카드 1'),'the Story row is made from its card in this deploy and offers that card under it');
          const chain=block.querySelector('.deploy-orders .deploy-tinted');
          const chip=()=>[...chain.querySelectorAll('.deploy-svc-chip')].find(c=>c.firstChild.textContent==='api'||text(c).startsWith('api'));
          const shared=()=>chip().querySelector('.deploy-shared');
          assert(text(shared())==='항목 3'&&shared().getAttribute('aria-expanded')==='false','a service that several items send out says how many, closed at first');
          shared().click();
          await wait(()=>chip().querySelector('.deploy-shared-items'),'pressing the count opens the list');
          assert([...chip().querySelectorAll('.deploy-shared-items button')].map(text).join('|')==='카드 #3 알림 묶어 보내기|카드 #2 스토리 없는 카드|정산 · 카드 #1 정산 카드','the list names each item, with the Work name for items of another Work: '+[...chip().querySelectorAll('.deploy-shared-items button')].map(text).join('|'));
          chip().querySelector('.deploy-shared-items button').click();
          await wait(()=>document.querySelector('#task-dialog').open,'an item in the list opens its card');
          document.querySelector('#task-dialog').close();
          shared().click();
          assert(!chip().querySelector('.deploy-shared-items')&&shared().getAttribute('aria-expanded')==='false','pressing the count again closes the list');
          await openWorkBoard(${JSON.stringify(pay)});
          document.querySelector('#task-view [data-view="board"]').click();
          await refreshTaskBoard();
          await wait(()=>document.querySelector('.task-story-tools .deploy-services'),'the Story lane on the board shows its services');
          assert(text(document.querySelector('.task-story-tools .deploy-services'))==='api→notifier, web'&&text(document.querySelector('.task-story-tools .deploy-chip'))==='11-24 배포 배포 전','the Story lane shows the deploy its card is in and the services, in order');
          const inside=[...document.querySelectorAll('.task-card')].find(c=>c.textContent.includes('알림 묶어 보내기'));
          assert(inside.querySelector('.deploy-chip')&&text(inside.querySelector('.deploy-services'))==='api→notifier, web','a card inside a Story shows its own deploy and services');
          inside.querySelector('.deploy-chip').click();
          await wait(()=>document.querySelector('#deploy-dialog').open&&!document.querySelector('#task-dialog').open,'pressing a deploy mark opens that deploy, not the card');
          document.querySelector('#deploy-dialog').close();
          const loose=[...document.querySelectorAll('.task-card')].find(c=>c.textContent.includes('스토리 없는 카드'));
          assert(loose.querySelector('.deploy-chip')&&text(loose.querySelector('.deploy-services'))==='api','a card without a Story shows its deploy and its service on the board');
          const pairs=named('11-25');pairs.open=true;
          const order=pairs.querySelector('.deploy-orders .deploy-tinted');
          assert([...order.querySelectorAll('.deploy-svc-chip')].map(text).join('|')==='언제든 docs 항목 1|orders 항목 1|bot 항목 1|gateway 항목 1 orders 다음|chat 항목 1 bot 다음','in the left list a service names only the services it was written to come after, and one that waits for nothing and is waited for by nothing says any time: '+[...order.querySelectorAll('.deploy-svc-chip')].map(text).join('|'));
          pairs.querySelector('.deploy-name').click();
          const view=document.querySelector('#deploy-dialog');
          await wait(()=>view.open&&view.querySelector('.deploy-whole .deploy-graph'),'the deploy view opens');
          const arrows=(scope)=>[...view.querySelectorAll(scope+' .deploy-graph path[stroke]')].map(a=>a.dataset.from+'>'+a.dataset.to).sort().join('|');
          assert(arrows('.deploy-whole')==='bot>chat|orders>gateway'&&arrows('.deploy-work-order')==='bot>chat|orders>gateway','arrows join only the pairs that were written, in the whole order and in the Work order: '+arrows('.deploy-whole')+' / '+arrows('.deploy-work-order'));
          assert(text(view.querySelector('.deploy-work-order .deploy-chain'))==='언제든 docs 항목 1','a service outside every pair sits apart from the arrows');
          view.close();
        })()`);
        console.log(
          JSON.stringify({
            result: "pass",
            dataDir,
            scenarios: [
              "each item in the left deploy list shows its services in order",
              "the item count on a service opens and closes the list of items",
              "the Story lane and a card without a Story show their services on the board",
              "services written as coming after another are joined by arrows pair by pair, and one outside every pair sits apart",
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
