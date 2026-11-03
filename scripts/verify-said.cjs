require("./hidden-windows.cjs");
const { app } = require("electron");
const { mkdirSync, mkdtempSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-said-"));
process.env.JIPSA_DATA_DIR = dataDir;
process.env.CLAUDE_CONFIG_DIR = join(dataDir, "claude");
writeFileSync(join(dataDir, "language.json"), '"ko"');
const timeout = setTimeout(() => app.exit(1), 170000);
const helpers = `
  const wait=async(p,msg)=>{for(let i=0;i<1200;i++){if(await p())return;await new Promise(r=>setTimeout(r,30));}throw Error('Timed out: '+msg);};
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  const q=(s)=>document.querySelector(s),rows=()=>[...document.querySelectorAll('#said .said-row')],opened=()=>q('#said').matches(':popover-open');
`;
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const { Workspace } = require("../dist/packages/application");
  const repo = new SqliteRepository(join(dataDir, "work.db"));
  const space = new Workspace(repo);
  const work = (
    await space.dispatch("create_work", {
      title: "결제 개편",
      brief: "b",
      references: [],
    })
  ).work.id;
  const folder = join(dataDir, "claude", "projects", "p");
  mkdirSync(folder, { recursive: true });
  const talk = async (id, work_id, said) => {
    writeFileSync(
      join(folder, id + ".jsonl"),
      said
        .map(([ago, text]) =>
          JSON.stringify({
            type: "user",
            timestamp: new Date(Date.now() - ago * 1000).toISOString(),
            origin: { kind: "human" },
            message: { content: text },
          }),
        )
        .join("\n") + "\n",
    );
    const { session } = await space.dispatch("session", {
      agent: "claude",
      cwd: dataDir,
      work_id,
    });
    repo.update("sessions", { id: session.id }, { provider_session_id: id });
    return session.id;
  };
  const inWork = await talk("11111111-1111-4111-8111-111111111111", work, [
      [86400 + 60, "환불 금액 계산을 표로 비교해 주세요"],
      [30, "알림 문구는 그대로 둡시다"],
    ]),
    alone = await talk("22222222-2222-4222-8222-222222222222", undefined, [
      [20, "테스트부터 돌려 주세요"],
    ]);
  repo.close();
  app.once("browser-window-created", (_event, win) => {
    win.webContents.once("did-finish-load", async () => {
      try {
        const js = (code) =>
            win.webContents.executeJavaScript(
              `(async () => {${helpers}${code}})()`,
            ),
          press = async (selector) => {
            const { x, y } = await js(
              `const r=q(${JSON.stringify(selector)}).getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}`,
            );
            for (const type of ["mouseDown", "mouseUp"])
              win.webContents.sendInputEvent({
                type,
                x,
                y,
                button: "left",
                clickCount: 1,
              });
          };
        await js(`
          await wait(()=>listing.sessions.length===2,'the two conversations load');
          assert(q('#open-said').title==='내가 한 말'&&q('#open-said').nextElementSibling.id==='open-memos','the icon sits left of the memo icon at the bottom of the left list');
        `);
        await press("#open-said");
        await js(`
          await wait(()=>opened()&&rows().length===3,'the icon opens the list');
          const box=q('#said').getBoundingClientRect(),icon=q('#open-said').getBoundingClientRect();
          assert(box.bottom<=icon.top&&box.top>=0,'the list opens above the icon: '+box.top+' '+box.bottom+' '+icon.top);
          assert(q('#said header').textContent==='내가 한 말최근 20개','the title: '+q('#said header').textContent);
          assert(JSON.stringify(rows().map(r=>[r.querySelector('.said-text').textContent,r.querySelector('.said-where').textContent]))===JSON.stringify([
            ['테스트부터 돌려 주세요','업무 없는 대화 › '+sessionTitle(listing.sessions.find(s=>s.id==='${alone}'))+' · Claude'],
            ['알림 문구는 그대로 둡시다','결제 개편 › '+sessionTitle(listing.sessions.find(s=>s.id==='${inWork}'))+' · Claude'],
            ['환불 금액 계산을 표로 비교해 주세요','결제 개편 › '+sessionTitle(listing.sessions.find(s=>s.id==='${inWork}'))+' · Claude'],
          ]),'newest first, each with its Work, conversation and AI: '+q('#said').textContent);
          assert(rows().every(r=>/^\\d\\d:\\d\\d$/.test(r.querySelector('time').textContent)),'each line shows its time');
          const days=[...document.querySelectorAll('#said .said-day')].map(d=>d.textContent);
          assert(days.length>=2&&days.every(d=>/\\d\\d-\\d\\d \\(.\\)$/.test(d))&&days.at(-1).startsWith('어제 '),'lines are grouped by day: '+days);
        `);
        await press("#open-said");
        await js(`
          await wait(()=>!opened(),'the icon closes the list');
          await new Promise(r=>setTimeout(r,300));
          assert(!opened(),'and it stays closed');
        `);
        await press("#open-said");
        await js(
          `await wait(()=>opened()&&rows().length===3,'it opens again');`,
        );
        await press("#said .said-row:nth-of-type(3)");
        await js(`
          await wait(()=>!opened()&&selected==='${inWork}','pressing a line closes the list and opens that conversation');
        `);
        writeFileSync(
          join(folder, "22222222-2222-4222-8222-222222222222.jsonl"),
          Array.from({ length: 20 }, (_, i) =>
            JSON.stringify({
              type: "user",
              timestamp: new Date(Date.now() - i * 1000).toISOString(),
              origin: { kind: "human" },
              message: { content: "PROJ-" + (i + 1) + " 확인해 주세요" },
            }),
          ).join("\n") + "\n",
        );
        win.setSize(900, 600);
        await press("#open-said");
        await js(`
          await wait(()=>opened()&&rows().length===20,'a full list opens in a small window');
          const box=q('#said').getBoundingClientRect();
          assert(box.top>=0&&q('#said').scrollHeight>box.height,'a full list starts above a 900×600 window: '+box.top);
        `);
        console.log(
          JSON.stringify({
            result: "pass",
            dataDir,
            scenarios: [
              "the icon at the bottom of the left list opens the list above it and closes it again",
              "what was said in every conversation is one list, newest first, grouped by day, with the Work, conversation and AI of each",
              "pressing a line opens that conversation",
              "a full list stays inside a 900×600 window",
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
