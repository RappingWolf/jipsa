require("./hidden-windows.cjs");
const { app } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { execFileSync } = require("node:child_process");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jipsa-deploys-ui-"));
process.env.JIPSA_DATA_DIR = dir;
const timer = setTimeout(() => {
  console.error("Deploy UI timeout", dir);
  app.exit(1);
}, 170000);
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const {
    Workspace,
    WorkTasks,
    WorkDeploys,
  } = require("../dist/packages/application");
  const repo = new SqliteRepository(path.join(dir, "work.db")),
    workspace = new Workspace(repo),
    tasks = new WorkTasks(repo);
  const create = async (title, references) =>
    (
      await workspace.dispatch("create_work", {
        title,
        brief: "배포 기록을 확인합니다.",
        references,
      })
    ).work;
  const sorting = await create("고객 문의 자동 분류", [
    { kind: "ticket", value: "CS-1024" },
  ]);
  const refund = await create("환불 안내 문구 개편", []);
  const story = (title) =>
    tasks.add(sorting.id, { title, criteria: "c", kind: "story" }).number;
  const first = story("문의 유형 자동 분류"),
    second = story("담당 팀 자동 배정"),
    inside = tasks.add(sorting.id, {
      title: "분류 규칙 초안 작성",
      criteria: "c",
      story: first,
    }).number,
    team = tasks.add(sorting.id, {
      title: "배정 규칙 연결",
      criteria: "c",
      story: second,
    }).number;
  const draft = tasks.add(refund.id, {
    title: "문구 초안",
    criteria: "c",
  }).number;
  const card = tasks.add(refund.id, {
    title: "공휴일 포함 여부 확인",
    criteria: "c",
  }).number;
  for (const [work, number, url] of [
    [sorting.id, inside, "https://github.com/acme/server/pull/11"],
    [sorting.id, team, "https://github.com/acme/gateway/pull/12"],
    [refund.id, card, "https://github.com/acme/billing/pull/13"],
  ])
    tasks.note(work, number, { prs: [url], pr_states: [[url, "merged"]] });
  repo.close();
  const cli = (work, ...args) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          path.resolve("dist/apps/cli/index.js"),
          path.join(dir, "work.db"),
          work,
          ...args,
        ],
        {
          encoding: "utf8",
          env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
        },
      ),
    );
  cli(
    sorting.id,
    "deploy",
    "add",
    "10-28 배포",
    String(inside),
    "--service",
    "server@5d0e7a1",
  );
  cli(
    sorting.id,
    "deploy",
    "mark",
    "10-28 배포",
    String(inside),
    "rolled_back",
  );
  cli(sorting.id, "deploy", "close", "10-28 배포");
  const stored = new SqliteRepository(path.join(dir, "work.db"));
  new WorkDeploys(stored).add(sorting.id, inside, {
    name: "11-04 배포",
    planned_on: "2026-11-04",
    services: [
      { service: "protocol", step: 1, merge_commit: "a91c0e2" },
      { service: "server", step: 2, merge_commit: "b71e0d4" },
      { service: "events", step: 2, merge_commit: "e4c1a90" },
    ],
    why: "protocol에 새 RPC가 있어 먼저 나감",
  });
  stored.close();
  cli(
    sorting.id,
    "deploy",
    "add",
    "11-04 배포",
    String(team),
    "--service",
    "gateway:server+events@9c2a1f0",
  );
  cli(
    refund.id,
    "deploy",
    "add",
    "11-04 배포",
    String(card),
    "--service",
    "billing@3f9a1c2",
  );
  cli(
    refund.id,
    "task",
    "note",
    String(card),
    "--why",
    "공휴일 환불 문의가 많음",
    "--deploy-note",
    "18시 이후에 배포",
    "--deploy-note",
    "정산 배치가 끝난 뒤",
  );
  cli(
    refund.id,
    "task",
    "note",
    String(draft),
    "--pr",
    "https://github.com/acme/billing/pull/7",
    "--merged",
    "notify@abc1234",
  );
  app.once("browser-window-created", (_, win) => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const wait = `const wait=async(fn)=>{for(let i=0;i<1200;i++){if(await fn())return;await new Promise(r=>setTimeout(r,25));}throw Error('Timed out '+$('alert').textContent)};const assert=(ok,msg)=>{if(!ok)throw Error(msg)};const text=e=>e.innerText.replace(/\\s+/g,' ').trim();`;
    const ready = () =>
      js(
        `(async()=>{${wait} await wait(()=>build&&listing.works?.length&&!refreshPromise)})()`,
      );
    const shot = async (name) => {
      await js(
        "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))",
      );
      fs.writeFileSync(
        path.join(dir, name),
        (await win.webContents.capturePage()).toPNG(),
      );
    };
    win.webContents.once("did-finish-load", async () => {
      try {
        await ready();
        await js("window.jipsa.setLanguage('ko')");
        await new Promise((resolve) => {
          win.webContents.once("did-finish-load", resolve);
          win.webContents.reload();
        });
        await ready();
        win.setSize(1200, 850);
        await js(`(async()=>{${wait}
          await refreshDeploys();
          assert(!$('deploys').hidden&&$('deploys').open,'deploy list shown open');
          assert($('deploys-count').textContent==='1'&&$('deploys-extra').textContent==='배포 전 3','deploy count and pending');
          const block=document.querySelector('#deploys-list > .deploy');
          assert(!block.open&&text(block.querySelector('summary')).startsWith('11-04 배포 ⚠ 2 배포 전'),'an open deploy starts folded so the Work list stays in view');
          block.querySelector('summary').click();
          await wait(()=>block.open);
          await wait(()=>text(block.querySelector('.deploy-progress small'))==='서비스 0 / 5');
          const whole=block.querySelector('.deploy-orders .deploy-fold');
          assert([...whole.querySelectorAll('.deploy-svc-chip')].map(c=>text(c.querySelector(':scope > span'))).join('|')==='billing|protocol|server|events|gateway'&&text(whole.querySelector('.deploy-svc-chip'))==='언제든 billing 항목 1','whole order lists each service once, any-time ones first: '+[...whole.querySelectorAll('.deploy-svc-chip')].map(text).join('|'));
          assert([...whole.querySelectorAll('.deploy-after')].map(text).join('|')==='protocol 다음|protocol 다음|server · events 다음'&&[...whole.querySelectorAll('.deploy-after')].every(a=>a.parentElement.classList.contains('deploy-svc-chip')),'what each service waits for sits inside its box');
          const groups=[...block.querySelectorAll('.deploy-orders .deploy-fold')].slice(1).map(text);
          assert(groups.length===2&&groups[0]==='고객 문의 자동 분류 protocol 항목 1 server 항목 1 protocol 다음 events 항목 1 protocol 다음 gateway 항목 1 server · events 다음'&&groups[1]==='환불 안내 문구 개편 언제든 billing 항목 1','each Work order in its own box: '+JSON.stringify(groups));
          assert(text(block.querySelector(':scope > .deploy-rail-title'))==='업무별 배포 항목'&&block.querySelector(':scope > .deploy-rail-title').previousElementSibling.classList.contains('deploy-orders')&&block.querySelector(':scope > .deploy-rail-title').nextElementSibling.classList.contains('deploy-fold'),'the item groups sit under their own heading, apart from the order boxes');
          assert([...block.querySelectorAll(':scope > .deploy-fold > summary')].map(text).join('|')==='고객 문의 자동 분류 배포 전 2|환불 안내 문구 개편 배포 전 1','each Work item group is titled with its name, no ticket, and what is not out yet: '+[...block.querySelectorAll(':scope > .deploy-fold > summary')].map(text).join('|'));
          assert([...block.querySelectorAll('.deploy-orders > .deploy-fold, :scope > .deploy-fold')].slice(1).every(g=>g.classList.contains('deploy-tinted')&&g.style.getPropertyValue('--work')&&getComputedStyle(g).backgroundColor!==getComputedStyle(block.querySelector('.deploy-orders > .deploy-fold')).backgroundColor),'Work boxes carry a quiet tint of their Work colour');
          assert([...block.querySelectorAll('.deploy-item')].map(text).join('|')==='문의 유형 자동 분류 배포 전 스토리 #1 protocol→server, events|분류 규칙 초안 작성 배포 전 카드 #3 protocol→server, events|담당 팀 자동 배정 배포 전 스토리 #2 gateway|배정 규칙 연결 배포 전 카드 #4 gateway|공휴일 포함 여부 확인 배포 전 카드 #2 billing','each card shows its title, state and the services it sends out in order, and a Story row made from its cards sits above them: '+[...block.querySelectorAll('.deploy-item')].map(text).join('|'));
          assert(!document.querySelector('#deploys-list .deploy-candidates'),'the deploy section no longer lists merges that no deploy carries');
          await refreshOpenPrs();
          const merged=[...document.querySelectorAll('#open-prs-list .decision-item')].find(item=>item.querySelector('.pr-state').textContent==='Merge 됨');
          assert(merged?.querySelector('.decision-title').textContent.includes('문구 초안'),'a merge that no deploy carries shows as merged in the PR list: '+document.querySelector('#open-prs-list').textContent);
          merged.click();
          await wait(()=>$('task-dialog').open&&$('task-dialog').textContent.includes('notify@abc1234'));
          $('task-dialog').close();
          await refreshDueSoon();
          assert(!$('due-soon-list').textContent.includes('11-04 배포'),'an open deploy stays out of the card reminders; it has its own row');
          block.querySelector('.deploy-item').click();
          await wait(()=>$('task-dialog').open&&$('task-dialog').textContent.includes('문의 유형 자동 분류'));
          $('task-dialog').close();
          whole.querySelector('summary').click();
          await wait(()=>!whole.open);
          $('deploys').dataset.signature='';await refreshDeploys();
          const again=document.querySelector('#deploys-list > .deploy .deploy-orders .deploy-fold');
          assert(document.querySelector('#deploys-list > .deploy').open&&!again.open&&JSON.parse(localStorage.getItem('jipsa.deployFolds')).length===2,'the unfolded deploy and the folded order box are kept after a redraw and saved');
          again.querySelector('summary').click();
          const tag=document.querySelector('.work-row[data-work=${JSON.stringify(sorting.id)}]').parentElement.querySelector('.work-deploys');
          assert(tag&&text(tag)==='11-04 배포 배포 전','Work deploy tag');
          document.querySelector('#deploys-list > .deploy .deploy-name').click();
          await wait(()=>$('deploy-dialog').open);
          $('deploy-dialog').querySelector('.deploy-item-row .deploy-link:not(:first-child), .deploy-item-row .deploy-link').click();
          await wait(()=>$('task-dialog').open&&$('deploy-dialog').open,'a story title in the deploy view opens its card over the view');
          $('task-dialog').close();
          assert([...$('deploy-dialog').querySelectorAll('.deploy-node-item .deploy-link')].length>0,'service boxes link their Work and card');
          $('deploy-dialog').querySelector('.deploy-item-row .deploy-go').click();
          await wait(()=>!$('deploy-dialog').open&&document.querySelector('.task-lane[data-story="${first}"] > .task-lane-head.located'));
          const head=document.querySelector('.task-lane[data-story="${first}"] > .task-lane-head');
          assert(text(head.querySelector('.deploy-chip'))==='11-04 배포 배포 전','story head chip');
          assert(text(document.querySelector('.task-card[data-task="${inside}"] .deploy-chip'))==='11-04 배포 배포 전','a card inside a Story carries its own deploy mark');
          {const card=document.querySelector('.task-card[data-task="${inside}"]'),name=card.querySelector('.deploy-chip > span'),kept=name.textContent;name.textContent='긴이름'.repeat(20);
            const fits=[...card.querySelectorAll('.deploy-chip, .deploy-chip > span')].every(e=>e.getBoundingClientRect().right<=card.getBoundingClientRect().right);name.textContent=kept;
            assert(fits,'a long deploy name stays inside the board card');}
          for(const mode of ['map','list','board']) {
            document.querySelector('#task-view [data-view="'+mode+'"]').click();
            await locateTask(${JSON.stringify(sorting.id)},${first});
            const storyHead=document.querySelector('.task-lane[data-story="${first}"] > .task-lane-head');
            assert(storyHead.classList.contains('located')&&text(storyHead.querySelector('.deploy-chip'))==='11-04 배포 배포 전','deploy locates Story and keeps its chip in '+mode);
            await locateTask(${JSON.stringify(sorting.id)},${inside});
            const task=$('task-columns').querySelector('[data-task="${inside}"]');
            assert(task.classList.contains('located')&&task.getClientRects().length&&task.querySelectorAll('.deploy-chip').length<=1,'deploy locates child Task without a duplicate chip in '+mode);
          }
        })()`);
        await shot("deploy-list.png");
        const moved = cli(
          sorting.id,
          "task",
          "add",
          "분류 결과 안내 문구",
          "--criteria",
          "c",
        ).number;
        cli(
          sorting.id,
          "task",
          "note",
          String(moved),
          "--pr",
          "https://github.com/acme/server/pull/14",
          "--pr-state",
          "https://github.com/acme/server/pull/14",
          "merged",
        );
        cli(
          sorting.id,
          "deploy",
          "add",
          "11-04 배포",
          String(moved),
          "--service",
          "server:protocol@b71e0d4",
        );
        cli(
          sorting.id,
          "task",
          "note",
          String(moved),
          "--story",
          String(first),
        );
        await js(`(async()=>{${wait}
          $('deploys').dataset.signature='';await refreshDeploys();
          await wait(()=>document.querySelector('#deploys-list > .deploy .deploy-item.child'));
          const folds=[...document.querySelectorAll('#deploys-list > .deploy .deploy-story-fold')];
          assert(folds.length===2&&folds.every(f=>f.getAttribute('aria-expanded')==='true')&&folds[0].textContent.includes('카드 2')&&folds[0].nextElementSibling.textContent.includes('문의 유형 자동 분류')&&folds[1].textContent.includes('카드 1'),'each Story offers the cards it has in this deploy, open at first: '+folds.map(f=>f.textContent).join('|'));
        })()`);
        const cdp = win.webContents.debugger;
        cdp.attach("1.3");
        await cdp.sendCommand("Emulation.setFocusEmulationEnabled", {
          enabled: true,
        });
        const click = async (selector, left) => {
          const at = await js(
            `(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.x+(${left}?4:r.width/2),y:r.y+r.height/2}})()`,
          );
          for (const type of ["mouseMoved", "mousePressed", "mouseReleased"])
            await cdp.sendCommand("Input.dispatchMouseEvent", {
              type,
              ...at,
              button: type === "mouseMoved" ? "none" : "left",
              clickCount: type === "mouseMoved" ? 0 : 1,
            });
        };
        const storyFold = "#deploys-list > .deploy .deploy-story-fold",
          refundGroup = "#deploys-list > .deploy > .deploy-fold:last-of-type",
          folds = `const child=()=>document.querySelector('#deploys-list > .deploy .deploy-item.child'),group=()=>document.querySelector(${JSON.stringify(refundGroup)}),chevron=()=>document.querySelector(${JSON.stringify(storyFold)});`;
        await click(storyFold);
        await click(refundGroup + " > summary", true);
        await js(`(async()=>{${wait}${folds}
          await wait(()=>child().hidden&&!group().open&&localStorage.getItem('jipsa.deployFolds').includes('"items '));
          assert(chevron().getAttribute('aria-expanded')==='false'&&text(group().querySelector('summary'))==='환불 안내 문구 개편 배포 전 1','a folded Story hides its cards and a folded Work group still says what is not out yet');
          $('deploys').dataset.signature='';await refreshDeploys();
          assert(child().hidden&&!group().open&&chevron().getAttribute('aria-expanded')==='false','the folded Story and Work group stay folded after a redraw');
          const saved=JSON.parse(localStorage.getItem('jipsa.deployFolds'));
          assert(saved.some(k=>k.startsWith('story '))&&saved.some(k=>k.startsWith('items ')),'the new folds are saved with the other folds: '+saved.join('|'));
        })()`);
        await click(storyFold + " + .deploy-item");
        await js(`(async()=>{${wait}${folds}
          await wait(()=>$('task-dialog').open&&$('task-dialog').textContent.includes('문의 유형 자동 분류'));
          $('task-dialog').close();
          assert(child().hidden,'clicking the Story row opens its card and leaves the fold alone');
        })()`);
        await click(storyFold);
        await click(refundGroup + " > summary", true);
        await js(`(async()=>{${wait}${folds}
          await wait(()=>!child().hidden&&group().open&&!localStorage.getItem('jipsa.deployFolds').includes('"items '));
          $('deploys').dataset.signature='';await refreshDeploys();
          assert(!child().hidden&&group().open&&chevron().getAttribute('aria-expanded')==='true','unfolding also survives a redraw');
          await rpc('deploy_leave',{deploy:document.querySelector('#deploys-list > .deploy').dataset.deploy,work_id:${JSON.stringify(sorting.id)},number:${moved}});
          await refreshDeploys();
          await wait(()=>chevron().textContent.includes('카드 1'));
        })()`);
        await js(`(async()=>{${wait}
          const {session}=await rpc('session',{agent:'claude',cwd:${JSON.stringify(dir)},work_id:${JSON.stringify(refund.id)}});
          await refresh();await selectSession(session.id);
          const own=()=>sessionTitle(listing.sessions.find(s=>s.id===session.id));
          await wait(()=>$('conversation-work').textContent==='환불 안내 문구 개편 › '&&$('agent-label').textContent===own());
          chooseWork(${JSON.stringify(refund.id)});
          assert($('conversation-work').textContent==='환불 안내 문구 개편 › '&&$('agent-label').textContent===own()&&!$('rename-session').disabled,'the conversation keeps its header on its own Work board');
          document.querySelector('#deploys-list > .deploy .deploy-name').click();
          await wait(()=>$('deploy-dialog').open);
          $('deploy-dialog').querySelector('.deploy-item-row .deploy-go').click();
          await wait(()=>selectedWork===${JSON.stringify(sorting.id)});
          assert($('conversation-work').textContent==='고객 문의 자동 분류 › '&&$('agent-label').textContent==='업무 보드'&&!$('conversation-activity').textContent&&$('rename-session').disabled&&$('conversation-continue').disabled&&$('resume').disabled,'another Work board from a deploy item names that Work in the top bar');
          $('conversation-task-board').click();
          await wait(()=>!selectedWork);
          assert($('conversation-work').textContent==='환불 안내 문구 개편 › '&&$('agent-label').textContent===own()&&!$('rename-session').disabled,'the pressed board button returns to the conversation header');
          chooseWork(${JSON.stringify(sorting.id)});
          await wait(()=>document.querySelector('.task-lane[data-story="${first}"] .deploy-chip'));
        })()`);
        await js(`(async()=>{${wait}
          const row=document.querySelector('.work-row[data-work=${JSON.stringify(sorting.id)}]');
          row.querySelector('.navigation-more').click();
          const toggle=[...document.querySelectorAll('.navigation-menu:popover-open [role=menuitemcheckbox]')].find(b=>b.textContent==='배포 태그 보이기');
          assert(toggle&&toggle.getAttribute('aria-checked')==='true','tag toggle on');
          toggle.click();
          await wait(()=>!document.querySelector('.work-row[data-work=${JSON.stringify(sorting.id)}]').parentElement.querySelector('.work-deploys'));
          assert(document.querySelector('.task-lane[data-story="${first}"] .deploy-chip'),'board chip stays when the tag is hidden');
          chooseWork(${JSON.stringify(refund.id)});
          await wait(()=>document.querySelector('.task-card[data-task="${card}"] .deploy-chip'));
          assert(text(document.querySelector('.task-card[data-task="${card}"] .deploy-chip'))==='11-04 배포 배포 전','independent card chip');
          assert(!document.querySelector('.task-card[data-task="1"] .deploy-chip'),'no chip on a card not in a deploy');
          document.querySelector('#deploys-list > .deploy .deploy-name').click();
          await wait(()=>$('deploy-dialog').open);
          const d=$('deploy-dialog');
          assert(text(d.querySelector('.deploy-view-meta'))==='예정 11.04 · 업무 2 · 항목 3','view meta');
          assert(d.querySelector('.deploy-date').getBoundingClientRect().left-d.querySelector('.deploy-view-meta').getBoundingClientRect().right>=6,'the planned date label stands apart from the counts before it');
          const lines=(scope)=>[...d.querySelectorAll(scope+' .dn-line > span')].map(text).join('|');
          assert(text(d.querySelector('.dn-summary h4'))==='⚠ 배포 노트 2'&&lines('.dn-summary')==='18시 이후에 배포|정산 배치가 끝난 뒤'&&text(d.querySelector('.dn-summary small')).endsWith('카드 #${card}')&&d.querySelector('.dn-summary small').closest('button.deploy-link')?.title==='카드 열기','the deploy window gathers the deploy notes of its cards at the top with where each comes from');
          assert(lines('.deploy-item-row[data-item="${refund.id} ${card}"] .dn-item')==='18시 이후에 배포|정산 배치가 끝난 뒤'&&d.querySelectorAll('.dn-item').length===1,'each item shows the deploy notes of its own card under it');
          assert(text(document.querySelector('#deploys-list > .deploy .dn-count'))==='⚠ 2','the left list counts the deploy notes of each deploy');
          d.querySelector('#deploy-dialog-title').click();
          const nameInput=d.querySelector('.deploy-rename-input');
          assert(nameInput&&document.activeElement===nameInput&&nameInput.value==='11-04 배포','the title turns into a name field');
          nameInput.value='결제 배포';nameInput.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
          await wait(()=>d.querySelector('#deploy-dialog-title')?.textContent==='결제 배포'&&document.querySelector('#deploys-list > .deploy .deploy-name')?.textContent==='결제 배포');
          d.querySelector('#deploy-dialog-title').click();
          const back=d.querySelector('.deploy-rename-input');back.value='11-04 배포';back.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
          await wait(()=>d.querySelector('#deploy-dialog-title')?.textContent==='11-04 배포');
          const node=name=>d.querySelector('.deploy-whole .deploy-node[data-service="'+name+'"]');
          const badge=n=>text(d.querySelector('.deploy-item-row[data-item$=" '+n+'"]:not(:has(.task-type.story))').querySelector('.deploy-badge'));
          const listGroup=d.querySelector('.deploy-items details.deploy-fold');
          listGroup.querySelector('summary').click();
          await wait(()=>!listGroup.open&&localStorage.getItem('jipsa.deployFolds').includes('"list '));
          listGroup.querySelector('summary').click();
          await wait(()=>listGroup.open&&!localStorage.getItem('jipsa.deployFolds').includes('"list '));
          assert([...d.querySelectorAll('.deploy-whole .deploy-node')].map(n=>n.dataset.service).join('|')==='billing|protocol|server|events|gateway','every service is one box, any-time ones first');
          assert(d.querySelectorAll('.deploy-whole .deploy-graph path[stroke]').length===4,'an arrow for each earlier-to-later pair');
          assert(text(node('protocol'))==='protocol ⋯ 고객 문의 자동 분류 카드 #3 a91c0e2'&&text(node('billing')).startsWith('언제든 billing'),'a box names its service, items and commits: '+text(node('protocol')));
          const orders=[...d.querySelectorAll('.deploy-work-order')].map(text);
          assert(orders[0]==='고객 문의 자동 분류 protocol 항목 1 server 항목 1 events 항목 1 gateway 항목 1 배포 순서 선정 사유 protocol에 새 RPC가 있어 먼저 나감 수정AI에게 수정 요청'&&orders[1]==='환불 안내 문구 개편 언제든 billing 항목 1','each Work order with its reason: '+JSON.stringify(orders));
          assert(d.querySelectorAll('.deploy-work-order .deploy-graph path[stroke]').length===4&&!d.querySelector('.deploy-work-order .deploy-arrow'),'a Work order is drawn with the same arrows, one per earlier-to-later pair');
          {const copied=[],kept=navigator.clipboard.writeText;navigator.clipboard.writeText=async(value)=>{copied.push(value)};
          try{
            d.querySelectorAll('.deploy-why .deploy-why-edit')[1].click();
            const send=d.querySelector('.deploy-why button.primary');
            assert(d.querySelector('.deploy-why select')&&text(send)==='복사','asking the AI offers the conversations of that Work, and copying when it has none: '+text(d.querySelector('.deploy-why')));
            send.click();
            await wait(()=>copied.length===1);
            assert(copied[0].includes('"11-04 배포" 배포에서')&&copied[0].includes('지금 순서: protocol → server, protocol → events, server → gateway, events → gateway.')&&copied[0].includes('지금 사유: protocol에 새 RPC가 있어 먼저 나감.')&&copied[0].includes('jipsa deploy why "11-04 배포" "사유"'),'the request names the deploy, the order pair by pair, the reason now and the command: '+copied[0]);
            await wait(()=>text(d.querySelector('.deploy-why')).includes('복사했습니다'));
            [...d.querySelectorAll('.deploy-why .deploy-why-edit')].find(b=>text(b)==='취소').click();
            await wait(()=>!d.querySelector('.deploy-why select')&&text(d.querySelector('.deploy-why')).endsWith('AI에게 수정 요청'));
          }finally{navigator.clipboard.writeText=kept;}}
          d.querySelector('.deploy-why-edit').click();
          const whyInput=d.querySelector('.deploy-why textarea');
          assert(whyInput&&document.activeElement===whyInput,'edit opens a box in place');
          whyInput.value='protocol → server: 어기면 server가 없는 RPC를 부름\\nserver → gateway: 어기면 gateway가 새 응답을 못 읽음';
          whyInput.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
          await new Promise(r=>setTimeout(r,100));
          assert(d.querySelector('.deploy-why textarea'),'a plain Enter in the reason box starts a new line instead of saving');
          whyInput.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',metaKey:true,ctrlKey:true,bubbles:true}));
          await wait(()=>d.querySelector('.deploy-why span')?.innerText.trim()==='protocol → server: 어기면 server가 없는 RPC를 부름\\nserver → gateway: 어기면 gateway가 새 응답을 못 읽음');
          {const kept=navigator.clipboard.writeText;let copied='';navigator.clipboard.writeText=async v=>{copied=v};try{
            const head=label=>[...d.querySelectorAll('.deploy-view-head button')].find(b=>b.textContent===label);
            head('링크 복사').click();
            await wait(()=>copied);
            assert(/^jipsa:\\/\\/deploy\\/[0-9a-f-]{36}$/.test(copied),'copy link gives the deploy link: '+copied);
            const link=copied;copied='';
            head('릴리즈 노트 복사').click();
            await wait(()=>copied);
            assert(copied.startsWith('*11-04 배포* · 예정 2026-11-04\\n\\n*나가는 순서*\\n1. protocol\\n2. server (protocol 다음), events (protocol 다음)\\n3. gateway (server · events 다음)\\n언제든: billing\\n\\n*순서 이유*\\n*고객 문의 자동 분류*\\n• protocol → server: 어기면 server가 없는 RPC를 부름\\n• server → gateway: 어기면 gateway가 새 응답을 못 읽음\\n\\n*항목*\\n*고객 문의 자동 분류*\\n• 문의 유형 자동 분류\\n    ◦ #3 분류 규칙 초안 작성 · protocol a91c0e2, server b71e0d4, events e4c1a90 · https://github.com/acme/server/pull/11\\n• 담당 팀 자동 배정\\n    ◦ #4 배정 규칙 연결 · gateway 9c2a1f0 · https://github.com/acme/gateway/pull/12\\n*환불 안내 문구 개편*\\n• #2 공휴일 포함 여부 확인 — 공휴일 환불 문의가 많음 · billing 3f9a1c2 · https://github.com/acme/billing/pull/13 · 배포 노트: 18시 이후에 배포 / 정산 배치가 끝난 뒤'),'release notes list the order, each reason line and the items: '+copied);
            $('deploy-dialog').close();
            openLink(link);
            await wait(()=>$('deploy-dialog').open&&$('deploy-dialog-title').textContent==='11-04 배포');
          }finally{navigator.clipboard.writeText=kept;}}
          node('protocol').querySelector('input').click();
          await wait(()=>node('protocol')?.classList.contains('deployed'));
          assert(text(node('protocol')).startsWith('protocol 배포됨')&&badge(${inside})==='배포 중 1/3'&&$('deploys-extra').textContent==='배포 전 3','checking a service says deployed and its story follows as partly out: '+badge(${inside}));
          assert(text(document.querySelector('#deploys-list .deploy-progress small'))==='서비스 1 / 5','left progress follows');
          node('server').querySelector('input').click();
          await wait(()=>node('server')?.classList.contains('deployed'));
          node('events').querySelector('input').click();
          await wait(()=>badge(${inside})==='배포됨'&&$('deploys-extra').textContent==='배포 전 2');
          node('gateway').querySelector('.deploy-node-menu summary').click();
          [...node('gateway').querySelectorAll('.deploy-node-menu button')].find(b=>b.textContent==='지연됨').click();
          await wait(()=>node('gateway')?.classList.contains('delayed')&&badge(${team})==='지연됨');
          node('gateway').querySelector('.deploy-node-clear').click();
          await wait(()=>badge(${team})==='배포 전'&&!node('gateway').classList.contains('delayed'));
          const view=label=>[...d.querySelectorAll('.deploy-views button')].find(b=>b.textContent===label);
          view('칸').click();
          const columns=[...d.querySelectorAll('.deploy-column')].map(c=>text(c.querySelector('h3'))+':'+c.querySelectorAll('.deploy-post').length);
          assert(columns.join('|')==='배포 전 2:2|배포 중 0:0|배포됨 1:1|지연됨 · 롤백 0:0','columns follow the services: '+columns.join('|'));
          view('목록').click();
          d.querySelector('.deploy-whole > summary strong').click();
          await wait(()=>!d.querySelector('.deploy-whole').open);
          await new Promise(r=>setTimeout(r,60));
          view('칸').click();view('목록').click();
          assert(!d.querySelector('.deploy-whole').open&&d.querySelector('.deploy-works').open,'a folded section stays folded');
          d.querySelector('.deploy-whole > summary strong').click();
          d.querySelector('.deploy-loose-form summary').click();
          const form=d.querySelector('.deploy-loose-form form'),[svc,note,link]=form.querySelectorAll('input');
          svc.value='billing-api@f94d0a47';note.value='ABC-123 다른 사람 PR';link.value='https://github.com/example/billing-api/pull/89';
          form.requestSubmit();
          await wait(()=>node('billing-api')&&$('deploys-extra').textContent==='배포 전 3');
          const loose=[...d.querySelectorAll('.deploy-item-row')].find(r=>text(r).includes('카드 없음 L1'));
          assert(loose&&text(loose).includes('ABC-123 다른 사람 PR')&&text(loose).includes('f94d0a47')&&[...loose.querySelectorAll('button')].some(b=>b.textContent==='링크 열기'),'an item without a card shows its note, commit and a link button: '+(loose&&text(loose)));
          assert(text(loose).startsWith('카드 없음 L1 ABC-123 다른 사람 PR'),'its key and its note are apart: '+text(loose));
          assert(text(d.querySelector('.deploy-view-meta'))==='예정 11.04 · 업무 2 · 항목 4','services without a card are not counted as a Work: '+text(d.querySelector('.deploy-view-meta')));
          assert(text(node('billing-api').querySelector('.deploy-node-item'))==='카드 없음 L1 f94d0a47','a service box says once that its item has no card: '+text(node('billing-api').querySelector('.deploy-node-item')));
          view('칸').click();
          assert(text([...d.querySelectorAll('.deploy-post')].find(r=>text(r).includes('L1')).querySelector('.deploy-item-head')).startsWith('카드 없음 L1 '),'and so does its post-it in the columns: '+text([...d.querySelectorAll('.deploy-post')].find(r=>text(r).includes('L1'))));
          view('목록').click();
          d.querySelector('.deploy-all').click();
          await wait(()=>$('deploys-extra').textContent===''&&d.querySelectorAll('.deploy-whole .deploy-node.deployed').length===6);
          assert(d.querySelector('.deploy-whole').open,'the all-deployed button does not fold its section');
          node('billing').querySelector('input').click();
          await wait(()=>$('deploys-extra').textContent==='배포 전 1');
          const tight=d.querySelector('.deploy-node-item'),name=tight.querySelector('.deploy-link'),short=name.textContent;
          name.textContent='아주 긴 업무 이름이라서 한 줄에 다 들어가지 않는 업무';
          const label=tight.querySelectorAll('.deploy-link')[1].getBoundingClientRect(),code=tight.querySelector('code').getBoundingClientRect();
          assert(tight.scrollWidth<=tight.clientWidth+1&&name.getBoundingClientRect().right<=label.left+1&&label.right<=code.left+1,'a long Work name in a service box is cut short instead of running over the item and its commit');
          name.textContent=short;
        })()`);
        await shot("deploy-view.png");
        cli(
          refund.id,
          "task",
          "note",
          String(draft),
          "--pr-state",
          "https://github.com/acme/billing/pull/7",
          "merged",
        );
        cli(
          refund.id,
          "deploy",
          "add",
          "12-02 배포",
          String(draft),
          "--service",
          "notify@abc1234",
        );
        await js(`(async()=>{${wait}
          const d=$('deploy-dialog');
          await refreshDeploys();
          d.querySelector('#deploy-dialog-title').click();
          const taken=d.querySelector('.deploy-rename-input');taken.value='12-02 배포';taken.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
          await wait(()=>d.querySelector('.dialog-error'));
          assert(text(d.querySelector('.dialog-error')).startsWith('열린 배포 "12-02 배포"이 이미 있습니다')&&!/deploy add/.test(text(d.querySelector('.dialog-error')))&&text(d.querySelector('#deploy-dialog-title'))==='11-04 배포','a name another open deploy has is refused, and the window says why without naming a command: '+text(d.querySelector('.dialog-error')));
          d.close();
          [...document.querySelectorAll('#deploys-list .deploy-name')].find(b=>text(b)==='12-02 배포').click();
          await wait(()=>d.open&&text(d.querySelector('#deploy-dialog-title'))==='12-02 배포');
          d.querySelector('.deploy-loose-form summary').click();
          const form=d.querySelector('.deploy-loose-form form'),[svc,note]=form.querySelectorAll('input'),refusal=form.querySelector('.deploy-loose-error');
          note.value='감사 기록 변경';
          for(const [typed,said] of [['audit','머지 커밋이 없는 서비스'],['@1234567','서비스는 이름']]){
            refusal.textContent='';svc.value=typed;
            form.requestSubmit();
            await wait(()=>refusal.textContent);
            assert(refusal.textContent.startsWith(said)&&!/--service|deploy remove/.test(refusal.textContent),'a service typed wrongly in the window is refused in words for the form, not for the command: '+refusal.textContent);
          }
          svc.value='audit:notify@1234567';
          form.requestSubmit();
          await wait(()=>d.querySelector('.deploy-whole .deploy-node[data-service="audit"]'));
          const arrow=d.querySelector('.deploy-whole .deploy-graph path[stroke]');
          assert(!d.querySelector('.deploy-whole .deploy-free')&&arrow?.dataset.from==='notify'&&arrow.dataset.to==='audit','a service without a card that waits for a service of a card is drawn after it in the whole order, not as any time: '+text(d.querySelector('.deploy-whole')));
          const rail=[...document.querySelectorAll('#deploys-list > .deploy')].find(b=>text(b.querySelector('.deploy-name'))==='12-02 배포');
          rail.querySelector('summary').click();
          await wait(()=>rail.open);
          assert([...rail.querySelectorAll('.deploy-orders .deploy-svc-chip')].map(text).join('|')==='notify 항목 1|audit 항목 1 notify 다음|언제든 notify 항목 1|audit 항목 1 notify 다음','the left list says what it waits for, in the whole order and in its own group: '+[...rail.querySelectorAll('.deploy-orders .deploy-svc-chip')].map(text).join('|'));
          d.close();
        })()`);
        {
          const { SqliteRepository } = require("../dist/packages/persistence");
          const stored = new SqliteRepository(path.join(dir, "work.db")),
            [{ id }] = stored.rows("deploys", { name: "12-02 배포" });
          stored.update(
            "deploy_items",
            { deploy_id: id, work_id: refund.id, number: draft },
            {
              services_json: JSON.stringify([
                {
                  service: "notify",
                  step: null,
                  after: ["audit"],
                  merge_commit: "abc1234",
                },
                {
                  service: "audit",
                  step: null,
                  after: ["notify"],
                },
              ]),
            },
          );
          stored.close();
        }
        await js(`(async()=>{${wait}
          await refreshDeploys();
          const names=()=>[...document.querySelectorAll('#deploys-list > .deploy .deploy-name')].map(text).join('|');
          assert(names()==='11-04 배포|12-02 배포','a deploy stored with two services waiting for each other still leaves every deploy in the left list: '+names());
          [...document.querySelectorAll('#deploys-list .deploy-name')].find(b=>text(b)==='12-02 배포').click();
          await wait(()=>$('deploy-dialog').open&&$('deploy-dialog').querySelectorAll('.deploy-whole .deploy-node').length===2);
          const both=[...$('deploy-dialog').querySelectorAll('.deploy-works .deploy-svc-chip')].find(c=>text(c).startsWith('audit'));
          both.querySelector('.deploy-shared').click();
          const sharing=[...both.querySelectorAll('.deploy-shared-items button')].map(text);
          assert(sharing.includes('카드 없음 L1 감사 기록 변경'),'a service box of a Work lists an item without a card by its key alone, with no empty Work name before it: '+sharing.join('|'));
          {const kept=navigator.clipboard.writeText;let copied='';navigator.clipboard.writeText=async v=>{copied=v};try{
            [...$('deploy-dialog').querySelectorAll('.deploy-view-head button')].find(b=>b.textContent==='릴리즈 노트 복사').click();
            await wait(()=>copied);
            assert(copied.startsWith('*12-02 배포*'),'release notes of a deploy whose services wait for each other still copy: '+copied);
            assert(copied.includes('notify abc1234, audit · '),'a service without a commit is named without a trailing blank: '+JSON.stringify(copied));
          }finally{navigator.clipboard.writeText=kept;}}
        })()`);
        cli(refund.id, "deploy", "remove", "12-02 배포", String(draft));
        await js(`(async()=>{${wait}
          const d=$('deploy-dialog');
          await refreshDeploys();
          await wait(()=>d.querySelectorAll('.deploy-whole .deploy-node').length===1);
          const row=d.querySelector('.deploy-item-row');
          assert(text(d.querySelector('.deploy-whole .deploy-free .deploy-node'))==='언제든 audit ⋯ 카드 없음 L1 1234567'&&text(row.querySelector('.deploy-item-services'))==='언제든 audit 1234567','once the card whose service it waited for is taken out, a service is drawn as any time in the whole order and on its own item alike: '+text(d.querySelector('.deploy-whole'))+' / '+text(row));
          d.close();
        })()`);
        cli(
          refund.id,
          "deploy",
          "delete",
          "12-02 배포",
          "--confirmed",
          "확인에 쓴 배포",
        );
        await js(`(async()=>{${wait}
          await refreshDeploys();
          let still=0,last=null,place='';
          await wait(()=>{const chip=document.querySelector('.task-card[data-task="${card}"] .deploy-chip'),at=chip&&JSON.stringify(chip.getBoundingClientRect());still=chip&&chip===last&&at===place?still+1:0;last=chip;place=at;return document.querySelectorAll('#deploys-list > .deploy').length===1&&still>=8;});
        })()`);
        await click(`.task-card[data-task="${card}"] .deploy-chip`);
        await js(`(async()=>{${wait}
          await wait(()=>$('deploy-dialog').open||$('task-dialog').open);
          assert($('deploy-dialog').open&&!$('task-dialog').open&&text($('deploy-dialog-title'))==='11-04 배포','pressing the deploy mark on a board card opens that deploy, not the card');
        })()`);
        await click(".deploy-date input", true);
        for (const digit of await js(
          `new Intl.DateTimeFormat(navigator.language).formatToParts(new Date(2026,11,10)).map(p=>({year:'2026',month:'12',day:'10'})[p.type]||'').join('')`,
        )) {
          const key = {
            key: digit,
            windowsVirtualKeyCode: digit.charCodeAt(0),
          };
          await cdp.sendCommand("Input.dispatchKeyEvent", {
            type: "keyDown",
            text: digit,
            ...key,
          });
          await cdp.sendCommand("Input.dispatchKeyEvent", {
            type: "keyUp",
            ...key,
          });
        }
        await js(`(async()=>{${wait}
          const planned=async()=>(await rpc('deploy_list')).deploys.find(d=>d.name==='11-04 배포').planned_on;
          await new Promise(r=>setTimeout(r,300));
          assert(await planned()==='2026-11-04'&&document.activeElement.type==='date','a planned date being typed is not saved digit by digit: '+await planned());
          document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
          await wait(async()=>await planned()==='2026-12-10');
          await rpc('deploy_date',{deploy:document.querySelector('#deploys-list > .deploy').dataset.deploy,date:'2026-11-04'});
          await refreshDeploys();
        })()`);
        await click("#deploy-dialog-title");
        await cdp.sendCommand("Input.insertText", { text: "사람이 쓰는 이름" });
        cli(sorting.id, "deploy", "rename", "11-04 배포", "AI가 지은 이름");
        await js(`(async()=>{${wait}
          const d=$('deploy-dialog'),box=d.querySelector('.deploy-rename-input');
          await refreshDeploys();
          assert(text(document.querySelector('#deploys-list > .deploy .deploy-name'))==='AI가 지은 이름'&&d.querySelector('.deploy-rename-input')===box&&document.activeElement===box&&box.value==='사람이 쓰는 이름','a name being typed in the deploy window is not drawn over when the AI renames the deploy');
        })()`);
        for (const type of ["keyDown", "keyUp"])
          await cdp.sendCommand("Input.dispatchKeyEvent", {
            type,
            key: "Enter",
            code: "Enter",
            windowsVirtualKeyCode: 13,
            ...(type === "keyDown" ? { text: "\r" } : {}),
          });
        await js(`(async()=>{${wait}
          const d=$('deploy-dialog');
          await wait(()=>d.querySelector('.dialog-error'));
          assert((await rpc('deploy_list')).deploys.some(x=>x.name==='AI가 지은 이름')&&text(d.querySelector('#deploy-dialog-title'))==='AI가 지은 이름'&&text(d.querySelector('.dialog-error')).startsWith('그 사이 배포가 바뀌어'),'the typed name is not saved over the AI rename, and the window says so: '+text(d));
          d.querySelector('.dialog-error').click();
          d.querySelector('.deploy-loose-form summary').click();
          const svc=d.querySelector('.deploy-loose-form input');svc.focus();svc.value='반쯤 쓴 서비스';svc.blur();
        })()`);
        cli(sorting.id, "deploy", "rename", "AI가 지은 이름", "11-04 배포");
        await js(`(async()=>{${wait}
          const d=$('deploy-dialog'),svc=d.querySelector('.deploy-loose-form input');
          await refreshDeploys();
          assert(svc.isConnected&&svc.value==='반쯤 쓴 서비스'&&text(d.querySelector('#deploy-dialog-title'))==='AI가 지은 이름','a half-filled form stays when the AI changes the deploy');
          svc.value='';
          const body=d.querySelector('.deploy-view-body');body.scrollTop=150;const kept=body.scrollTop;
          await refreshDeploys();
          assert(text(d.querySelector('#deploy-dialog-title'))==='11-04 배포'&&kept>0&&d.querySelector('.deploy-view-body')!==body&&d.querySelector('.deploy-view-body').scrollTop===kept,'once nothing is being typed the window catches up with the change it held back and keeps its scroll: '+kept);
          const pick=d.querySelector('.deploy-date input');pick.focus();pick.value='2026-11-20';
        })()`);
        cli(sorting.id, "deploy", "date", "11-04 배포", "2026-11-25");
        await js(`(async()=>{${wait}
          const d=$('deploy-dialog'),pick=d.querySelector('.deploy-date input');
          await refreshDeploys();
          assert(pick.isConnected&&pick.value==='2026-11-20','a date being typed stays when the AI changes the deploy');
          pick.blur();
          await wait(()=>d.querySelector('.dialog-error'));
          assert((await rpc('deploy_list')).deploys.find(x=>x.name==='11-04 배포').planned_on==='2026-11-25'&&d.querySelector('.deploy-date input').value==='2026-11-25','a planned date typed over an AI change is not saved over it');
          d.querySelector('.dialog-error').click();
          await rpc('deploy_date',{deploy:document.querySelector('#deploys-list > .deploy').dataset.deploy,date:'2026-11-04'});
          await refreshDeploys();
        })()`);
        const escape = async () => {
          for (const type of ["rawKeyDown", "keyUp"])
            await cdp.sendCommand("Input.dispatchKeyEvent", {
              type,
              key: "Escape",
              code: "Escape",
              windowsVirtualKeyCode: 27,
            });
          await new Promise((resolve) => setTimeout(resolve, 300));
        };
        await js(`(async()=>{${wait}
          const d=$('deploy-dialog');
          d.querySelector('#deploy-dialog-title').click();
        })()`);
        await cdp.sendCommand("Input.imeSetComposition", {
          text: "한",
          selectionStart: 1,
          selectionEnd: 1,
        });
        await escape();
        const reason = await js(`(async()=>{${wait}
          const d=$('deploy-dialog');
          assert(d.open&&!d.querySelector('.deploy-rename-input')&&text(d.querySelector('#deploy-dialog-title'))==='11-04 배포','Escape in the name field gives up the rename and keeps the deploy window open, also while a Korean syllable is still being composed');
          const reason=text(d.querySelector('.deploy-why span'));
          d.querySelector('.deploy-why-edit').click();
          d.querySelector('.deploy-why textarea').value='버릴 사유';
          return reason;
        })()`);
        await escape();
        await js(`(async()=>{${wait}
          const d=$('deploy-dialog');
          assert(d.open&&!d.querySelector('.deploy-why textarea')&&text(d.querySelector('.deploy-why span'))===${JSON.stringify(reason)},'Escape in the order reason gives up that edit and keeps the deploy window open');
          const pick=d.querySelector('.deploy-date input');
          pick.focus();pick.value='2026-11-05';
        })()`);
        await escape();
        await js(`(async()=>{${wait}
          const d=$('deploy-dialog');
          assert(d.open&&d.querySelector('.deploy-date input').value==='2026-11-04'&&(await rpc('deploy_list')).deploys.find(d=>d.name==='11-04 배포').planned_on==='2026-11-04','Escape in the planned date takes the typed date back and keeps the deploy window open');
          const pick=d.querySelector('.deploy-date input');
          pick.value='0026-11-05';pick.dispatchEvent(new Event('blur'));
          await new Promise(r=>setTimeout(r,300));
          assert(d.querySelector('.deploy-date input').value==='2026-11-04'&&(await rpc('deploy_list')).deploys.find(d=>d.name==='11-04 배포').planned_on==='2026-11-04','a planned date typed with a two-digit year is not saved and the box goes back to the saved date');
          d.querySelector('.deploy-date input').focus();
        })()`);
        await escape();
        await js(`(async()=>{${wait}
          const d=$('deploy-dialog');
          assert(!d.open,'Escape with no edit open closes the deploy window');
          document.querySelector('#deploys-list > .deploy .deploy-name').click();
          await wait(()=>d.open&&text(d.querySelector('#deploy-dialog-title'))==='11-04 배포');
          d.querySelector('.deploy-loose-form').open=true;
          const box=d.querySelector('.deploy-loose-form input');
          box.focus();box.value='버릴 서비스';
        })()`);
        await escape();
        await js(`(async()=>{${wait}
          const d=$('deploy-dialog');
          assert(d.open&&d.querySelector('.deploy-loose-form input').value==='','Escape in a box with typed text takes the text back and keeps the deploy window open');
        })()`);
        for (const [pressed, pending, what] of [
          [".deploy-leave", ".deploy-leave.sure", "taking an item out"],
          [".deploy-close", ".deploy-confirm", "closing with items left"],
          [".deploy-delete", ".deploy-confirm", "deleting the deploy"],
          [
            ".deploy-why button:last-of-type",
            ".deploy-why select",
            "asking the AI about an order",
          ],
        ]) {
          await click("#deploy-dialog " + pressed);
          await js(`(async()=>{${wait}
            await wait(()=>$('deploy-dialog').querySelector(${JSON.stringify(pending)}));
          })()`);
          await escape();
          await js(`(async()=>{${wait}
            const d=$('deploy-dialog');
            assert(d.open&&!d.querySelector(${JSON.stringify(pending)}),'Escape while ${what} waits for a second press takes back only that and keeps the deploy window open');
          })()`);
        }
        await js(`(async()=>{${wait}
          const d=$('deploy-dialog');
          d.querySelector('.deploy-close').click();
          await wait(()=>d.querySelector('.deploy-confirm'));
          assert(text(d.querySelector('.deploy-confirm p'))==='서비스가 다 나가지 않은 항목 1개(카드 #2 공휴일 포함 여부 확인)가 있습니다. 그래도 닫을까요?','close confirm names the item');
        })()`);
        await shot("deploy-close.png");
        await js(`(async()=>{${wait}
          const d=$('deploy-dialog');
          [...d.querySelectorAll('.deploy-confirm button')].find(b=>b.textContent==='취소').click();
          await wait(()=>!d.querySelector('.deploy-confirm'));
          d.querySelector('.deploy-close').click();
          await wait(()=>d.querySelector('.deploy-confirm'));
          [...d.querySelectorAll('.deploy-confirm button')].find(b=>b.textContent==='닫기').click();
          await wait(()=>!d.open&&$('deploys-extra').textContent==='지난 배포 2');
          assert($('deploys-count').textContent==='0','no open deploy');
          const pastGroup=document.querySelector('#deploys-list > .deploys-past');
          assert(text(pastGroup.querySelector('summary'))==='지난 배포 2'&&!pastGroup.open,'past deploys follow in the same list in their own group that starts folded');
          pastGroup.querySelector('summary').click();
          await wait(()=>pastGroup.open);
          const past=[...pastGroup.querySelectorAll(':scope > .deploy')];
          assert(past.map(b=>text(b.querySelector('.deploy-name'))).join('|')==='11-04 배포|10-28 배포'&&!past[1].open,'newest closed first, and a past deploy starts folded');
          assert(text(past[0].querySelector('.deploy-state'))==='닫힘','closed label');
          past[1].querySelector('summary').click();
          await wait(()=>past[1].open);
          assert(past[1].querySelector('.deploy-item > small').textContent==='롤백','a rolled back item in a past deploy');
          past[0].querySelector('.deploy-name').click();
          await wait(()=>d.open);
          assert(!d.querySelector('input:not(:disabled)')&&!d.querySelector('.deploy-close')&&!d.querySelector('.deploy-all')&&!d.querySelector('.deploy-node-menu'),'a closed deploy is read only');
          d.close();
          assert(!document.querySelector('.work-deploys'),'no tag without an open deploy');
          chooseWork(${JSON.stringify(sorting.id)});
          await wait(()=>document.querySelector('.task-lane[data-story="${first}"] .deploy-chip'));
          assert(text(document.querySelector('.task-lane[data-story="${first}"] .deploy-chip'))==='11-04 배포 배포됨','latest deploy on the story head');
          if(!pastGroup.open)pastGroup.querySelector('summary').click();
          await wait(()=>pastGroup.open);
          [...pastGroup.querySelectorAll('.deploy-name')].find(b=>text(b)==='10-28 배포').click();
          await wait(()=>d.open);
          d.querySelector('.deploy-delete').click();
          await wait(()=>d.querySelector('.deploy-confirm'));
          [...d.querySelectorAll('.deploy-confirm button')].find(b=>b.textContent==='취소').click();
          await wait(()=>!d.querySelector('.deploy-confirm'));
          d.querySelector('.deploy-delete').click();
          await wait(()=>d.querySelector('.deploy-confirm'));
          [...d.querySelectorAll('.deploy-confirm button')].find(b=>b.textContent==='지우기').click();
          await wait(()=>!d.open&&$('deploys-extra').textContent==='지난 배포 1');
          assert(![...document.querySelectorAll('#deploys-list .deploy-name')].some(b=>text(b)==='10-28 배포'),'a deleted deploy leaves the list after a confirm');
          assert(document.documentElement.scrollWidth<=innerWidth,'no page overflow');
        })()`);
        await shot("deploy-past.png");
        console.log(
          JSON.stringify({
            result: "pass",
            dir,
            checks: [
              "the left list shows each open deploy with its service progress, the whole order (each service once, any-time ones first, what each waits for), each Work's order in its own foldable box and the items, and past deploys follow under their own heading",
              "each Work's items fold like its order box and say how many are not out yet, a Story with cards under it folds on its chevron while its row still opens the card, and both folds survive a redraw",
              "an item's board button in the deploy view opens its Work board and points at the story head",
              "a deploy item from another Work names that Work in the top bar, and the board button returns to the conversation's own header",
              "a story head carries the deploys of its cards and each card carries its own, with the state",
              "a Work card shows its open deploys until the Work menu hides the tag",
              "the deploy view draws every service as one box with its items and commits and an arrow for each earlier-to-later pair, and each Work's order with its reason, drawn with the same arrows, edited in place",
              "asking the AI about a Work order builds a request with the deploy, the order, the reason now and the command, and copies it when that Work has no conversation",
              "checking a service marks it deployed and says so, and stories and cards follow: partly out, deployed, delayed from the box menu and back",
              "the column view sorts items by where their services are, and folded sections stay folded",
              "an open deploy is renamed by clicking its title in the deploy view, and the left list follows; a name another open deploy has is refused with the reason",
              "Escape in the name, the order reason or the planned date gives up that edit and keeps the deploy window open; with no edit open it closes the window",
              "a service without a card that waits for a service of a card is drawn after it, and a stored deploy whose services wait for each other still draws and copies its release notes",
              "a real press on the deploy mark of a board card opens the deploy, not the card",
              "a planned date typed with the keyboard is saved whole on Enter",
              "while a name, a date or the form without a card is being typed, an AI change does not draw over the deploy window; a typed name or date that would overwrite the AI change is refused with the reason, and the window catches up afterwards at the same scroll",
              "an item without a card goes in from the deploy view with its note, commit and link button, and one button marks everything deployed",
              "closing with services not out asks first and names the items; a closed deploy is read only",
              "an item without a card is named once, apart from its note, and is not counted as a Work; once the card whose service it waited for is taken out it reads as any time everywhere",
              "1200/850px without page overflow",
            ],
          }),
        );
        clearTimeout(timer);
        app.quit();
      } catch (error) {
        console.error(error);
        clearTimeout(timer);
        app.exit(1);
      }
    });
  });
  require("../dist/apps/desktop/main");
})().catch((error) => {
  console.error(error);
  app.exit(1);
});
