require("./hidden-windows.cjs");
const { app } = require("electron");
const { mkdirSync, mkdtempSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-back-buttons-"));
process.env.JIPSA_DATA_DIR = dataDir;
process.env.CLAUDE_CONFIG_DIR = join(dataDir, "claude");
writeFileSync(join(dataDir, "language.json"), '"ko"');
const timeout = setTimeout(() => app.exit(1), 170000);
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const { Workspace } = require("../dist/packages/application");
  const repo = new SqliteRepository(join(dataDir, "work.db"));
  const space = new Workspace(repo);
  const open = async () =>
    (await space.dispatch("session", { agent: "claude", cwd: dataDir })).session
      .id;
  const first = await open(),
    second = await open(),
    third = await open();
  const { WorkTasks } = require("../dist/packages/application");
  const work = (
    await space.dispatch("create_work", {
      title: "카드 오가기",
      brief: "b",
      references: [],
    })
  ).work.id;
  for (const title of ["앞 카드", "뒤 카드"])
    new WorkTasks(repo).add(work, { title, criteria: "c" });
  const other = (
    await space.dispatch("create_work", {
      title: "문서 받는 업무",
      brief: "b",
      references: [],
    })
  ).work.id;
  const removed = (
    await space.dispatch("create_work", {
      title: "지울 업무",
      brief: "b",
      references: [],
    })
  ).work.id;
  new WorkTasks(repo).add(removed, { title: "사라질 카드", criteria: "c" });
  const { WorkDocuments } = require("../dist/packages/application");
  const [movedDocument, keptDocument] = ["옮길 문서.md", "남는 문서.md"].map(
    (name) => {
      writeFileSync(join(dataDir, name), "# " + name);
      return new WorkDocuments(repo).register(work, "plan", join(dataDir, name))
        .document_id;
    },
  );
  const provider = require("node:crypto").randomUUID();
  repo.update("sessions", { id: first }, { provider_session_id: provider });
  repo.close();
  const project = join(dataDir, "claude", "projects", "-back-buttons"),
    agents = join(project, provider, "subagents");
  mkdirSync(agents, { recursive: true });
  const t0 = Date.UTC(2026, 9, 15, 3, 0, 0),
    lines = (entries) =>
      entries
        .map(([s, entry]) =>
          JSON.stringify({ ...entry, timestamp: new Date(t0 + s * 1000) }),
        )
        .join("\n") + "\n",
    said = (role, content, side = false) => ({
      ...(side && { isSidechain: true }),
      type: role,
      message: { role, content },
    });
  writeFileSync(
    join(agents, "agent-a1.meta.json"),
    JSON.stringify({ toolUseId: "u1" }),
  );
  writeFileSync(
    join(agents, "agent-a1.jsonl"),
    lines([[1, said("user", "맡긴 조사", true)]]),
  );
  writeFileSync(
    join(project, provider + ".jsonl"),
    lines([
      [0, said("user", "나눠서 해 주세요")],
      [
        1,
        said("assistant", [
          {
            type: "tool_use",
            id: "u1",
            name: "Agent",
            input: { description: "맡긴 조사", prompt: "맡긴 조사" },
          },
        ]),
      ],
      [
        2,
        {
          ...said("user", [
            { type: "tool_result", tool_use_id: "u1", content: "ok" },
          ]),
          toolUseResult: { agentId: "a1" },
        },
      ],
      [3, said("assistant", [{ type: "text", text: "맡겼습니다" }])],
    ]),
  );
  app.once("browser-window-created", (_event, win) => {
    win.webContents.once("did-finish-load", async () => {
      try {
        win.webContents.debugger.attach("1.3");
        const js = (code) =>
          win.webContents.executeJavaScript(
            `(async () => { const wait=async(p,msg)=>{for(let i=0;i<1200;i++){if(await p())return;await new Promise(r=>setTimeout(r,25));}throw Error('Timed out: '+msg);}; ${code} })()`,
          );
        const shows = (id, what) =>
          js(
            `await wait(()=>selected===${JSON.stringify(id)},${JSON.stringify(what)});`,
          );
        const side = async (button) => {
          for (const type of ["mousePressed", "mouseReleased"])
            await win.webContents.debugger.sendCommand(
              "Input.dispatchMouseEvent",
              { type, x: 700, y: 400, button, clickCount: 1 },
            );
        };
        await js(
          `await wait(()=>build&&listing.sessions.length===3,'the conversations load');
           await selectSession(${JSON.stringify(first)});await new Promise(r=>setTimeout(r,800));
           await selectSession(${JSON.stringify(second)});await new Promise(r=>setTimeout(r,800));`,
        );
        await side("back");
        await shows(first, "the back button of a mouse goes back");
        await side("forward");
        await shows(second, "the forward button of a mouse goes forward");
        win.emit("swipe", {}, "left");
        await shows(
          first,
          "a swipe to go back, as some mouse drivers send it, goes back",
        );
        win.emit("swipe", {}, "right");
        await shows(second, "a swipe to go forward goes forward");
        win.emit("swipe", {}, "up");
        await js(`await new Promise(r=>setTimeout(r,400));`);
        await shows(second, "a swipe up or down moves nowhere");
        await js(
          `await selectSession(${JSON.stringify(third)});await new Promise(r=>setTimeout(r,800));
           await rpc('hide_session',{session:${JSON.stringify(second)},hidden:true});await refresh();`,
        );
        await side("back");
        await shows(first, "going back skips a conversation hidden since");
        const card = (number, what) =>
          js(
            `await wait(()=>$('task-dialog').open&&$('task-dialog-title').textContent.startsWith('#${number} '),${JSON.stringify(what)});`,
          );
        await js(
          `await openWorkTask(${JSON.stringify(work)},1);await new Promise(r=>setTimeout(r,800));
           await openWorkTask(${JSON.stringify(work)},2);await new Promise(r=>setTimeout(r,800));`,
        );
        await side("back");
        await card(
          1,
          "going back over a card window shows the card seen before",
        );
        await side("back");
        await js(
          `await wait(()=>!$('task-dialog').open,'going back past the first card closes the card window');`,
        );
        await side("forward");
        await card(1, "going forward opens that card again");
        const pause = `await new Promise(r=>setTimeout(r,800));`;
        await js(
          `$('task-dialog').close();${pause}
           await selectSession(${JSON.stringify(third)});${pause}
           $('open-glance').click();${pause}
           await selectSession(${JSON.stringify(first)});${pause}`,
        );
        await side("back");
        await js(
          `await wait(()=>!$('glance').hidden,'going back shows the weekly report again');`,
        );
        await side("back");
        await js(
          `await wait(()=>$('glance').hidden&&selected===${JSON.stringify(third)},'going back from the weekly report reaches the conversation seen before it');`,
        );
        await side("forward");
        await js(
          `await wait(()=>!$('glance').hidden,'going forward shows the weekly report');`,
        );
        await side("forward");
        await js(
          `await wait(()=>$('glance').hidden&&selected===${JSON.stringify(first)},'going forward from the weekly report reaches the conversation opened after it');`,
        );
        await js(
          `$('open-glance').click();${pause}
           await openWorkTask(${JSON.stringify(work)},1);${pause}`,
        );
        await side("back");
        await js(
          `await wait(()=>!$('glance').hidden&&!$('task-dialog').open,'going back from a card opened over the weekly report closes the card and keeps the report');`,
        );
        await side("back");
        await js(
          `await wait(()=>$('glance').hidden&&selected===${JSON.stringify(first)},'going back again leaves the weekly report');`,
        );
        await js(
          `await openWorkBoard(${JSON.stringify(work)});${pause}
           await readWorkDocument(${JSON.stringify(work)},${JSON.stringify(movedDocument)});${pause}
           await readWorkDocument(${JSON.stringify(work)},${JSON.stringify(keptDocument)});${pause}
           await rpc('document_send',{work_id:${JSON.stringify(work)},document_id:${JSON.stringify(movedDocument)},to_work_id:${JSON.stringify(other)},mode:'move'});`,
        );
        await side("back");
        await js(
          `${pause}await wait(()=>selectedWork===${JSON.stringify(work)}&&!selectedDocument&&$('document-error').hidden,'going back skips a document moved to another Work since');`,
        );
        await side("back");
        await js(
          `await wait(()=>!selectedWork&&selected===${JSON.stringify(first)},'going back goes on past the place of the moved document');`,
        );
        await side("forward");
        await side("forward");
        await js(
          `await wait(()=>selectedDocument?.document_id===${JSON.stringify(keptDocument)},'going forward opens the document that is still there');`,
        );
        await js(
          `await selectSession(${JSON.stringify(third)});${pause}
           await openWorkTask(${JSON.stringify(removed)},1);${pause}
           $('task-dialog').close();await selectSession(${JSON.stringify(first)});${pause}
           await rpc('work_delete',{work_id:${JSON.stringify(removed)},sure:true});await refresh();`,
        );
        await side("back");
        await js(
          `await wait(()=>selected===${JSON.stringify(third)}&&!$('task-dialog').open,'going back reaches the conversation the card was opened over');`,
        );
        await side("back");
        await js(
          `await wait(()=>selectedDocument?.document_id===${JSON.stringify(keptDocument)},'going back skips a card that is gone with its Work, so each press moves somewhere');`,
        );
        await js(`
          ${pause}
          document.querySelector('.side-switch [data-side="daily"]').click();
          await wait(()=>$('document-split').dataset.pane==='daily'&&selectedDocument,'the daily panel covers the selected document');${pause}
        `);
        await side("back");
        await js(`
          await wait(()=>$('document-split').dataset.pane==='documents'&&selectedDocument?.document_id===${JSON.stringify(keptDocument)},'back from the daily panel returns to the document it covered');
        `);
        await side("forward");
        await js(`
          await wait(()=>!selectedDocument&&selectedWork===${JSON.stringify(work)},'forward to the place without a document does not reopen the hidden one');
        `);
        const board = (agent, what) =>
          js(
            `await wait(()=>$('document-split').dataset.pane==='step-board'&&$('document-split').dataset.view!=='conversation'&&stepBoardState.agent?.id===${JSON.stringify(agent)}&&$('step-board-title').textContent.includes('🤖')===${!!agent},${JSON.stringify(what)});`,
          );
        await js(
          `await selectSession(${JSON.stringify(first)});${pause}
           document.querySelector('#dock-pane .side-switch [data-side="step-board"]').click();
           await wait(()=>stepBoardState.boards.length===1,'the board shows the main record');${pause}
           [...$('step-board-steps').querySelectorAll('button')].find((b)=>b.textContent.includes('맡긴 조사')).click();
           await wait(()=>$('step-board-detail').querySelector('.step-board-open'),'the agent step shows its record button');
           $('step-board-detail').querySelector('.step-board-open').click();${pause}`,
        );
        await board("a1", "the agent record opens in the board");
        await side("back");
        await board(
          undefined,
          "going back from an agent record shows the main record in the board",
        );
        await side("forward");
        await board("a1", "going forward shows the agent record again");
        console.log(
          JSON.stringify({
            result: "pass",
            dataDir,
            scenarios: [
              "the back and forward buttons of a mouse move between places",
              "the back and forward swipes that mouse drivers and trackpads send move between places",
              "going back skips a place that is gone, such as a hidden conversation, a document moved to another Work or a card deleted with its Work",
              "back and forward pass through a report page to the places before and after it",
              "over a card window, back and forward move between the cards seen and close the window past the first",
              "the daily side panel does not record a hidden document in back and forward history",
              "in the board, back and forward move between the main record and an agent record opened from it",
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
