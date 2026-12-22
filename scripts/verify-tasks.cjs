require("./hidden-windows.cjs");
const toward = (n) => (/[036]$/.test(String(n)) ? "으로" : "로");
const { app } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { execFileSync } = require("node:child_process");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jipsa-tasks-ui-"));
process.env.JIPSA_DATA_DIR = dir;
fs.writeFileSync(path.join(dir, "language.json"), '"en"');
const timer = setTimeout(() => {
  console.error("Task board UI timeout", dir);
  app.exit(1);
}, 170000);
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const {
    DocumentList,
    Workspace,
    WorkDocuments,
    WorkTasks,
  } = require("../dist/packages/application");
  const repo = new SqliteRepository(path.join(dir, "work.db")),
    workspace = new Workspace(repo);
  const create = async (title) =>
    (
      await workspace.dispatch("create_work", {
        title,
        brief: "Task 보드로 끝난 일과 막힌 일을 한눈에 봅니다.",
        references: [{ kind: "link", value: "https://example.com/brief" }],
      })
    ).work;
  const w = await create("Agile 보드 검증");
  const other = await create("다른 업무");
  const { session } = await workspace.dispatch("session", {
    agent: "claude",
    cwd: dir,
    work_id: w.id,
  });
  const goal = path.join(dir, "목표.md");
  fs.writeFileSync(goal, "# 목표\n\n보드에서 끝난 일과 막힌 일을 본다.");
  const doc = new WorkDocuments(repo).register(w.id, "plan", goal);
  const tasks = new WorkTasks(repo);
  for (const [title, criteria, status, important, why] of [
    [
      "운영 설치 확인",
      "DB v18과 백업이 있다",
      "doing",
      true,
      "새 저장 구조가 운영에서 도는지 사람이 확인한다",
    ],
    ["Task 보드 화면", "업무를 고르면 보드가 보인다", "doing"],
    ["내 판단 목록", "막힘과 검토가 모인다", "todo"],
    [
      "범위 질문",
      "범위가 정해진다",
      "todo",
      false,
      "어디까지 만들지 정해야 다음 일을 나눈다",
    ],
    ["백로그 후보", "나중에 정한다", "backlog"],
    ["끝난 일", "근거가 있다", "doing"],
  ])
    tasks.add(w.id, { title, criteria, status, important, why });
  tasks.note(w.id, 1, {
    did: "운영에 새 저장 구조를 설치했다",
    results: [
      { line: 1, state: "met", text: "설치 로그에서 DB v18과 백업을 봤다" },
    ],
    see: ["설치 로그 › DB 버전 줄"],
    images: [
      {
        file: "11111111-1111-4111-8111-111111111111.png",
        title: "설치 뒤 화면",
      },
    ],
  });
  fs.mkdirSync(path.join(dir, "task-images"));
  fs.writeFileSync(
    path.join(dir, "task-images", "11111111-1111-4111-8111-111111111111.png"),
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
      "base64",
    ),
  );
  tasks.move(w.id, 1, "review", "설치 로그 확인 · DB v18", "cli");
  const legacyRecord = tasks.read(w.id, 1).record;
  delete legacyRecord.note;
  repo.update(
    "work_tasks",
    { work_id: w.id, number: 1 },
    {
      record_json: JSON.stringify({
        ...legacyRecord,
        judgment: "설치 로그와 DB 버전으로 검증까지 마친 상태입니다",
      }),
    },
  );
  tasks.flag(w.id, 4, "범위를 정해 주세요");
  tasks.note(w.id, 6, {
    did: "끝냈다",
    results: [{ line: 1, state: "met", text: "커밋 abc를 봤다" }],
    see: ["커밋 abc"],
  });
  tasks.move(w.id, 6, "done", "커밋 abc", "cli");
  tasks.add(other.id, { title: "다른 업무 질문", criteria: "답이 있다" });
  tasks.flag(other.id, 1, "다른 업무 답을 주세요");
  const otherPlan = path.join(dir, "다른 계획.md");
  fs.writeFileSync(otherPlan, "# 다른 업무 계획\n\n다른 업무의 문서");
  const otherDoc = new WorkDocuments(repo).register(
    other.id,
    "plan",
    otherPlan,
  );
  tasks.note(other.id, 1, { docs: [otherDoc.document_id] });
  repo.close();
  const fixture = path.join(dir, "fixture-cli"),
    commands = path.join(dir, "commands.jsonl");
  fs.writeFileSync(
    fixture,
    `#!${path.resolve("node_modules/node/bin/node")}
const {spawn}=require('node:child_process');
const args=process.argv.slice(2),settings=JSON.parse(args[args.indexOf('--settings')+1]);
const resumed=args.includes('--resume'),id=args[args.indexOf(resumed?'--resume':'--session-id')+1];
const hook=event=>new Promise(resolve=>{const child=spawn('/bin/sh',['-c',settings.hooks[event][0].hooks[0].command],{stdio:['pipe','ignore','ignore']});child.stdin.end(JSON.stringify({session_id:id,hook_event_name:event,source:resumed?'resume':'startup',cwd:process.cwd()}));child.on('exit',resolve)});
let line='';process.stdin.setRawMode(true);process.stdin.resume();
process.stdin.on('data',data=>{for(const ch of data.toString()){if(ch==='\\r'){require('node:fs').appendFileSync(${JSON.stringify(commands)},JSON.stringify(line)+'\\n');process.stdout.write('\\r\\n입력 확인\\r\\n› ');line=''}else line+=ch}});
hook('SessionStart').then(()=>process.stdout.write('\\x1b[?2004h대화 ID: '+id+'\\r\\n› '));
`,
  );
  fs.chmodSync(fixture, 0o700);
  require("../dist/packages/agents").executable = () => fixture;
  let receivedOffset = 0;
  const received = async (text) => {
    for (let i = 0; i < 1200; i++) {
      if (fs.existsSync(commands)) {
        const at = fs
          .readFileSync(commands, "utf8")
          .indexOf(text, receivedOffset);
        if (at !== -1) {
          receivedOffset = at + text.length;
          return;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw Error("conversation did not receive " + text);
  };
  const cli = (...args) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          path.resolve("dist/apps/cli/index.js"),
          path.join(dir, "work.db"),
          w.id,
          ...args,
        ],
        {
          encoding: "utf8",
          env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
        },
      ),
    );
  const check = (ok, message) => {
    if (!ok) throw Error(message);
  };
  app.once("browser-window-created", (_, win) => {
    const js = (code) =>
      win.webContents.executeJavaScript(code).catch(async (error) => {
        const last = await win.webContents
          .executeJavaScript("window.lastPassed")
          .catch(() => "");
        throw Error(error.message + " :: last passed: " + last);
      });
    const wait = `const wait=async(fn)=>{for(let i=0;i<2400;i++){if(await fn()){window.lastPassed=fn.toString().slice(0,160);return;}await new Promise(r=>setTimeout(r,25));}throw Error('Timed out '+$('alert').textContent+' :: '+fn.toString().slice(0,200))};const assert=(ok,msg)=>{if(!ok)throw Error(msg);window.lastPassed=msg};const board=async()=>{await refreshTaskBoard();return taskBoardTasks};`;
    const ready = () =>
      js(
        `(async()=>{${wait} await wait(()=>build&&listing.works?.length&&!refreshPromise)})()`,
      );
    const frame = () =>
      js("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
    const shot = async (name) => {
      await frame();
      fs.writeFileSync(
        path.join(dir, name),
        (await win.webContents.capturePage()).toPNG(),
      );
    };
    win.webContents.once("did-finish-load", async () => {
      try {
        await ready();
        const { mock } = require("node:test");
        const cards = mock.method(WorkTasks.prototype, "list"),
          documents = mock.method(DocumentList.prototype, "forWork"),
          reads = mock.method(SqliteRepository.prototype, "rows");
        try {
          await js(`(async()=>{${wait}
            await Promise.all(['task_attention','task_due','task_backlog','pr_progress','deploy_list'].map(action=>rpc(action)));
            for(const [work_id,count,doc] of ${JSON.stringify([
              [w.id, 6, doc.document_id],
              [other.id, 1, otherDoc.document_id],
            ])}) {
              for(let i=0;i<2;i++){
                const [a,b]=await Promise.all([rpc('task_list',{work_id}),rpc('document_list',{work_id})]);
                assert(a.tasks.length===count&&b.documents[0].document_id===doc,'lists follow the selected Work');
              }
            }
          })()`);
          const scans = (table) =>
            reads.mock.calls.filter(
              ({ arguments: [name, filter = {}] }) =>
                name === table && !Object.keys(filter).length,
            ).length;
          check(
            scans("work_tasks") <= 1,
            "the sidebar sections share a single read of all cards",
          );
          check(
            scans("sessions") <= 1,
            "refreshing the sidebar does not scan every conversation per request",
          );
          check(
            cards.mock.callCount() === 2 && documents.mock.callCount() === 2,
            "refreshing an unchanged Work does not read the cards and document versions twice",
          );
        } finally {
          reads.mock.restore();
          cards.mock.restore();
          documents.mock.restore();
        }
        await js(`(async()=>{${wait}
          chooseWork(${JSON.stringify(w.id)}); await refreshTaskBoard();
          await refreshMyDecisions();
          assert($('my-decisions-list').querySelector('.decision-batch')?.textContent==='Ask together','the Work action is translated');
          for (const id of ['story-new','task-new']) {
            $(id).click();
            const dialog=$('task-dialog'), form=dialog.querySelector('.paper-create');
            assert(document.documentElement.lang==='en'&&form&&!/[가-힣]/.test(form.textContent),id+' has English labels');
            for (const input of form.querySelectorAll('textarea'))
              assert(input.placeholder&&!/[가-힣]/.test(input.placeholder),id+' needs an English hint for '+input.name+': '+input.placeholder);
            dialog.close();
          }
        })()`);
        await js("window.jipsa.setLanguage('ko')");
        await new Promise((resolve) => {
          win.webContents.once("did-finish-load", resolve);
          win.webContents.reload();
        });
        await ready();
        win.setSize(1200, 850);
        await js(`(async()=>{${wait}
          chooseWork(${JSON.stringify(w.id)});await refreshDocuments();
          await wait(()=>document.querySelectorAll('#task-columns .task-card').length===6);
          assert($('terminal-area').dataset.work===${JSON.stringify(w.id)},'board not shown');
          assert(getComputedStyle($('task-board')).display!=='none','board hidden');
          assert(getComputedStyle($('welcome')).display==='none','welcome still visible');
          const col=s=>document.querySelector('.task-column[data-status="'+s+'"]');
          const nums=s=>[...col(s).querySelectorAll('.task-card')].map(c=>c.dataset.task);
          assert(JSON.stringify(nums('todo'))==='["3","4"]','column follows the server position order');
          assert(col('todo').querySelector('.task-column-count').textContent==='2','column count');
          const grid=col('todo').parentElement;
          assert(getComputedStyle(grid).gridTemplateColumns.split(' ').length===grid.children.length,'each board status is in its own column');
          assert(col('backlog').textContent.includes('백로그 후보'),'backlog column');
          assert(col('review').textContent.includes('★')&&col('review').textContent.includes('설치 로그 확인'),'review card');
          assert(col('todo').textContent.includes('🚩 범위를 정해 주세요'),'blocked question');
          assert(col('done').textContent.includes('AI가 완료'),'done by AI');
          assert(document.querySelector('.work-row[data-work=${JSON.stringify(w.id)}] .work-task-count').textContent==='완료 1/5','Work card count');
          assert($('task-board-count').textContent==='스토리 0 · Task 6 · 완료 1 · 취소됨 0 · 업무 문서 1','board counts include all Tasks and documents');
          assert(document.querySelector('#work-references .task-doc').title==='https://example.com/brief'&&$('work-references').textContent.includes('example.com/brief'),'reference row');
          assert($('task-goal-line').textContent.includes('아직 목표 문서가 없습니다'),'goal prompt');
          assert(!$('task-goal').querySelector('select'),'no goal picker');
          error(Error('경고 유지 확인'));
          await new Promise(r=>setTimeout(r,3000));
          assert(!$('alert').hidden,'screen refresh hid the alert');
          $('alert').click();
          const link=$('work-reference-link'),enter=()=>link.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
          assert(link.maxLength===-1,'long reference links must not be silently truncated');
          link.value='https://example.com/thread';enter();
          await wait(()=>$('work-references').textContent.includes('example.com/thread')&&!link.value);
          [...document.querySelectorAll('#work-references .task-doc')].find(e=>e.title==='https://example.com/brief').querySelector('button:last-child').click();
          await wait(()=>!$('work-references').textContent.includes('example.com/brief'));
          link.value='notalink';enter();
          await wait(()=>!$('alert').hidden);
          assert(link.value==='notalink','a rejected link stays in the box');
          $('alert').click();link.value='';
        })()`);
        cli("ref", "https://example.com/from-ai");
        await js(`(async()=>{${wait}
          await wait(()=>$('work-references').textContent.includes('example.com/from-ai'));
          assert([...document.querySelectorAll('#work-references .task-doc')].map(e=>e.title).join()==='https://example.com/thread,https://example.com/from-ai','references added on the board and by the AI');
        })()`);
        await shot("board-1200.png");
        const goalFile = path.join(dir, "goal.md");
        fs.writeFileSync(
          goalFile,
          "# 보드 검증 목표\n\n끝난 일과 막힌 일을 한눈에 본다.\n",
        );
        cli("save", "goal", goalFile);
        const renamedGoal = path.join(dir, "새 목표.md");
        fs.writeFileSync(
          renamedGoal,
          "# 보드 검증 목표\n\n끝난 일과 막힌 일을 한눈에 본다.\n",
        );
        const goalV2 = cli("save", "goal", renamedGoal);
        check(
          goalV2.version === 2 &&
            new Set(cli("list").map((d) => d.document_id)).size === 2,
          "one goal document per Work",
        );
        await js(`(async()=>{${wait}
          await refreshDocuments();
          await wait(()=>$('task-goal-line').textContent==='목표 보드 검증 목표 — 끝난 일과 막힌 일을 한눈에 본다.');
          assert($('task-goal').textContent.includes('새 목표.md · v2'),'latest goal version');
        })()`);
        await js(`(async()=>{${wait}
          const work=${JSON.stringify(w.id)},d=$('task-dialog');
          const open=async(number)=>{await refreshTaskBoard();openTaskCard((await board()).find(task=>task.number===number));};
          await open(4);
          const box=d.querySelector('.task-reply');
          assert(box.querySelector('h2').textContent==='AI 질문'&&box.querySelector('p').textContent==='범위를 정해 주세요','question box only presents the AI question');
          assert(!box.textContent.includes('어디까지 만들지')&&!box.textContent.includes('범위가 정해진다'),'background and criteria stay outside the question box');
          assert(d.querySelector('[data-field="why"]')&&d.querySelector('[data-field="criteria"]')&&d.querySelector('.paper-sidebar'),'all card fields visible while blocked');
          assert(!box.querySelector('.paper-conversation select')&&box.querySelector('.paper-conversation')?.textContent.startsWith('보낼 대화 · '),'a single conversation is named instead of picked');
          const request=rpc,calls=[];
          rpc=async(action,data)=>{if(action==='task_reply')calls.push(data);return request(action,data);};
          try {
            box.querySelector('textarea').value='화면 범위만';
            box.querySelector('[data-reply="answer"]').click();
            await wait(()=>!d.open);
            assert(calls.length===1&&calls[0].kind==='answer'&&calls[0].session===${JSON.stringify(session.id)},'answer saves the selected conversation id');
          } finally {rpc=request;}
        })()`);
        check(
          cli("task", "4").record.replies.at(-1).text === "화면 범위만",
          "answer stored on card",
        );
        await js(`(async()=>{${wait}
          await openWorkBoard(${JSON.stringify(w.id)});
          const d=$('task-dialog');openTaskCard((await board()).find(task=>task.number===1));
          assert([...d.querySelectorAll('[data-reply]')].map(b=>b.textContent).join('|')==='AI에게 묻기|수정 요청|✓ 완료','review buttons read ask the AI, request changes and complete');
          assert(!d.querySelector('.paper-footer button'),'the card footer still has a close button');
          assert(d.scrollHeight>d.clientHeight,'the review card does not scroll at this size');
          d.scrollTop=d.scrollHeight;await new Promise(r=>setTimeout(r,50));
          const x=d.querySelector('.paper-close button')?.getBoundingClientRect(),box=d.getBoundingClientRect();
          assert(x&&d.scrollTop>0&&x.top>=box.top&&x.bottom<=box.bottom&&x.right<=box.right,'the close button does not stay in view at the top right');
          d.querySelector('.paper-close button').click();await wait(()=>!d.open);
        })()`);
        await js(`(async()=>{${wait}
          await openWorkBoard(${JSON.stringify(w.id)});
          const d=$('task-dialog'),task=(await board()).find(task=>task.number===1);
          openTaskCard({...task,record:{...task.record,results:[]}});
          assert(d.querySelector('.paper-note [data-field="note"]').textContent.includes('검증까지 마친 상태입니다'),'an older completion note is preserved in the editable memo');
          d.close();openTaskCard(task);
          assert(d.querySelector('.task-paper .task-link-copy'),'a card has a copy-link button: '+[...d.querySelector('.paper-ask').parentElement.children].map(e=>e.className).join('|'));
          const report=d.querySelector('.task-report');
          const blocks=[...report.querySelectorAll('.paper-report-part h3')].map(h=>h.textContent).join('|');
          assert(blocks==='완료 조건별 결과|사진|볼 곳'&&d.querySelector('.paper-activity'),'criterion results, pictures and where to look precede the activity record');
          await wait(()=>report.querySelector('.task-images img').naturalWidth===1,'the picture the AI attached shows on the card');
          assert(report.querySelector('.task-images figcaption').textContent==='설치 뒤 화면','the picture has its caption');
          assert(d.querySelector('[data-field="why"]').textContent.includes('새 저장 구조가 운영에서 도는지')&&d.querySelector('[data-field="why"]').closest('section').nextElementSibling.querySelector('[data-field="did"]').textContent.includes('운영에 새 저장 구조를 설치했다')&&!report.textContent.includes('운영에 새 저장 구조를 설치했다'),'what it is, then what was done right under it');
          assert(!report.textContent.includes('검증까지 마친 상태입니다')&&d.querySelector('.paper-note').textContent.includes('검증까지 마친 상태입니다'),'legacy completion notes stay in the memo rather than criterion results');
          const line=report.querySelector('.task-results li');
          assert(line.textContent.startsWith('DB v18과 백업이 있다')&&line.querySelector('.task-state.met').textContent.startsWith('확인함')&&line.textContent.includes('설치 로그에서 DB v18과 백업을 봤다'),'an acceptance line with its result');
          assert([...report.querySelectorAll('.paper-report-part')].find(part=>part.querySelector('h3').textContent==='볼 곳').textContent.includes('설치 로그 › DB 버전 줄')&&d.querySelector('.paper-activity').textContent.includes('설치 로그 확인 · DB v18'),'where to look and the evidence');
          assert(d.querySelector('[data-field="why"] .paper-prose')&&d.querySelector('[data-field="criteria"] .paper-prose')&&!d.querySelector('.paper-create'),'review fields are directly editable without a separate edit form');
          assert(d.querySelectorAll('[data-reply="done"]').length===1,'one complete button');
          assert([...d.querySelectorAll('[data-reply]')].map(b=>b.dataset.reply).join('|')==='question|return|done'&&[...d.querySelector('select[data-field="status"]').options].some(o=>o.value==='cancelled'),'review offers ask, return and complete with cancellation in the status field');
          assert(d.querySelector('[data-field="did"]').textContent.includes('운영에 새 저장 구조를 설치했다')&&d.querySelector('.task-results').textContent.includes('설치 로그에서 DB v18'),'review shows what was done and criterion results');
          assert([...d.querySelectorAll('[data-reply]')].map(node=>node.dataset.reply).join()==='question,return,done','one review composer has ask, return and done');
          d.querySelector('[data-reply-text]').value='로그 위치가 어디인가요?';
          d.querySelector('[data-reply="question"]').click();await wait(()=>!d.open);
          assert(document.activeElement===terminalSessions.get(selected)?.term.textarea,'after asking from a card the cursor is in the conversation, not on '+(document.activeElement?.className||document.activeElement?.tagName));
        })()`);
        cli("task", "note", "1", "--note", "");
        check(cli("task", "1").status === "review", "asking preserves review");
        cli("task", "note", "1", "--answer", "설치 로그 첫 줄입니다");
        await js(`(async()=>{${wait}
          await openWorkBoard(${JSON.stringify(w.id)});
          const d=$('task-dialog');openTaskCard((await board()).find(task=>task.number===1));
          const group=d.querySelector('.paper-activity-group[data-activity-kind="status"]');
          assert(group&&group.textContent.includes('로그 위치가 어디인가요?')&&group.textContent.includes('설치 로그 첫 줄입니다'),'review activity nests the question and AI answer');
          group.open=false;assert(group.querySelector('summary').textContent.includes('답 2'),'collapsed activity summarizes replies');
          d.querySelector('[data-reply-text]').value='다시 확인해 주세요';d.querySelector('[data-reply="return"]').click();await wait(()=>!d.open);
        })()`);
        check(
          cli("task", "1").status === "doing" &&
            cli("task", "1").record.replies.at(-1).kind === "return",
          "return changes state and retains reason",
        );
        cli("task", "move", "1", "review", "--evidence", "재검토");
        await js(`(async()=>{${wait}
          await openWorkBoard(${JSON.stringify(w.id)});
          const d=$('task-dialog');openTaskCard((await board()).find(task=>task.number===1));
          assert(!d.querySelector('[data-reply-text]').value,'empty completion note is allowed');
          assert(!d.querySelector('[data-reply-text]').required&&d.querySelector('[data-reply-text]').placeholder.includes('완료 메모'),'review composer accepts an optional completion note');
          d.querySelector('[data-reply="done"]').click();await wait(()=>!d.open);
        })()`);
        check(
          cli("task", "1").status === "done",
          "review completes with no note",
        );
        await js(`(async()=>{${wait}
          await openWorkBoard(${JSON.stringify(w.id)});
          await wait(()=>document.querySelector('.task-column[data-status="done"] .task-card[data-task="1"]')?.textContent.includes('내가 완료'));
          await wait(()=>document.querySelector('.work-row[data-work=${JSON.stringify(w.id)}] .work-task-count').textContent==='완료 2/5');
        })()`);
        await js(`(async()=>{${wait}
          await openWorkBoard(${JSON.stringify(w.id)});
          const d=$('task-dialog');openTaskCard((await board()).find(task=>task.number===2));
          const request=rpc,edits=[];
          rpc=async(action,data)=>{if(action==='task_edit')edits.push({...data});return request(action,data);};
          try {
            d.querySelector('[data-field="why"] .paper-prose').click();
            const area=d.querySelector('[data-field="why"] textarea');area.value='필드 하나만 바꿉니다';area.dispatchEvent(new Event('blur'));
            await wait(()=>d.querySelector('[data-field="why"] .paper-prose')?.textContent==='필드 하나만 바꿉니다');
            assert(edits.length===1&&Object.keys(edits[0]).sort().join()==='number,version,why,work_id','blur saves only the changed field and version');
            const previous=edits[0].version;
            d.querySelector('[data-field="note"] .paper-prose').click();
            const note=d.querySelector('[data-field="note"] textarea');note.value='저장한 메모';note.dispatchEvent(new Event('blur'));
            await wait(()=>d.querySelector('[data-field="note"] .paper-prose')?.textContent==='저장한 메모');
            assert(edits[1].version>previous,'next edit uses the returned version');
          } finally {rpc=request;}
          d.querySelector('[data-field="why"] .paper-prose').click();
          const area=d.querySelector('[data-field="why"] textarea');area.value='오래된 편집';
          const latest=(await rpc('task_list',{work_id:${JSON.stringify(w.id)}})).tasks.find(task=>task.number===2);
          await rpc('task_edit',{work_id:${JSON.stringify(w.id)},number:2,version:latest.version,why:'다른 사람이 고쳤습니다'});
          area.dispatchEvent(new Event('blur'));
          await wait(()=>d.querySelector('.dialog-error'));
          const kept=d.querySelector('[data-field="why"] textarea');
          assert(kept?.value==='다른 사람이 고쳤습니다\\n\\n오래된 편집'&&document.activeElement===kept,'a refused save shows the newer text of that box followed by what was typed, ready to save again: '+JSON.stringify(kept?.value));
          kept.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));kept.dispatchEvent(new Event('blur'));
          assert(d.querySelector('[data-field="why"] .paper-prose').textContent==='다른 사람이 고쳤습니다','conflict reports an error and redraws latest data');
          d.close();
        })()`);
        const story = cli(
          "story",
          "add",
          "카드 창 스토리",
          "--criteria",
          "연결된 Task를 본다",
        ).number;
        cli("task", "note", "2", "--story", String(story));
        cli("task", "note", "2", "--ticket", "QA-77");
        cli(
          "task",
          "note",
          "2",
          "--subtask",
          "첫 확인",
          "--subtask",
          "둘째 확인",
        );
        await js(`(async()=>{${wait}
          await openWorkBoard(${JSON.stringify(w.id)});
          const d=$('task-dialog');openTaskCard((await board()).find(task=>task.number===2));
          [...d.querySelectorAll('button')].find(button=>button.textContent==='＋ 하위 Task').click();
          await wait(()=>d.querySelector('.paper-create'));
          const form=d.querySelector('.paper-create');
          form.querySelector('[name="title"]').value='실제 하위 카드';
          form.querySelector('[name="why"]').value='하위 카드 배경';
          form.querySelector('[name="criteria"]').value='하위 카드 완료 조건';
          form.querySelector('.paper-plan textarea').value='하위 작업';
          form.requestSubmit();await wait(()=>!d.open);
          await refreshTaskBoard();
          const child=(await board()).find(task=>task.title==='실제 하위 카드');
          assert(child.parent===2&&child.story===${story}&&child.record.plan[0].text==='하위 작업','new child keeps parent and story and saves its plan');
          let refused=false;
          try {await rpc('task_place',{work_id:${JSON.stringify(w.id)},number:child.number,story:null});} catch {refused=true;}
          assert(refused,'server rejects moving a child away from its parent Story');
          assert(document.querySelector('.task-card[data-task="'+child.number+'"]').textContent.includes('↳ #2'),'board child shows parent number');
          assert(document.querySelector('.task-card[data-task="2"]').textContent.includes('하위 Task 0/1'),'board parent counts real children');
          openTaskCard((await board()).find(task=>task.number===2));
          assert(d.querySelector('.paper-children [data-child-task="'+child.number+'"]')&&d.querySelector('.paper-checklist').textContent.includes('첫 확인'),'real children and checklist are separate');
          const check=d.querySelector('.paper-checklist input[type="checkbox"]');check.click();
          await wait(()=>d.querySelector('.paper-checklist-count').textContent==='1/2');
          d.querySelector('.paper-check-row .paper-drag').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
          await wait(()=>d.querySelector('.paper-check-row label').textContent==='둘째 확인');
          {const cards=await board(),shut=cards.find(task=>task.number===${story}),loose={...cards.find(task=>task.number===2),story:null};
          const offered=(status)=>{d.close();openTaskCard(loose,${JSON.stringify(w.id)},[],[loose,{...shut,status}]);d.querySelector('button.paper-story-chip').click();return [...d.querySelector('select[data-field="story"],[data-field="story"] select').options].length;};
          const kinds=[offered('doing'),offered('done')];
          assert(kinds.join()==='2,1','a closed Story cannot be picked for a card: '+kinds);}
          d.close();openTaskCard((await board()).find(task=>task.number===${story}));
          assert(d.querySelector('.paper-children').textContent.includes('실제 하위 카드'),'story lists connected Tasks');
          await rpc('task_add',{work_id:${JSON.stringify(w.id)},title:'밖에서 붙은 카드',why:'',criteria:'c',kind:'task',parent:null,story:${story},status:'todo'});
          await wait(()=>d.querySelector('.paper-children').textContent.includes('밖에서 붙은 카드'));
          assert(true,'an open Story shows a card added to it elsewhere');
          const added=(await rpc('task_list',{work_id:${JSON.stringify(w.id)}})).tasks.find(task=>task.title==='밖에서 붙은 카드');
          await rpc('task_edit',{work_id:${JSON.stringify(w.id)},number:added.number,version:added.version,title:'밖에서 바뀐 카드'});
          await wait(()=>d.querySelector('.paper-children').textContent.includes('밖에서 바뀐 카드'));
          assert(true,'an open Story shows a card renamed elsewhere');
          await rpc('memo_save',{content:'밖에서 붙인 메모',work_id:${JSON.stringify(w.id)},task:${story}});
          await wait(()=>d.querySelector('.memo-card-note')?.textContent.includes('밖에서 붙인 메모'));
          assert(true,'an open card shows a memo stuck on it elsewhere');
          const memo=d.querySelector('.memo-card-note');memo.click();
          const memoArea=memo.querySelector('textarea');memoArea.value='밖에서 붙인 메모 사람 줄';
          const stuck=(await rpc('memo_list')).notes.find(n=>n.content==='밖에서 붙인 메모');
          await rpc('memo_save',{id:stuck.id,version:stuck.version,content:'밖에서 고친 메모'});
          memoArea.dispatchEvent(new Event('blur'));
          await wait(()=>d.querySelector('.dialog-error')&&memoArea.value==='밖에서 고친 메모\\n\\n사람 줄'&&document.activeElement===memoArea);
          assert(true,'a refused card memo shows the newer memo with what was typed under it');
          memoArea.dispatchEvent(new Event('blur'));
          await wait(async()=>(await rpc('memo_list')).notes.some(n=>n.content==='밖에서 고친 메모\\n\\n사람 줄'));
          assert(true,'leaving the memo again saves both');
          await rpc('memo_delete',{id:stuck.id});
          await wait(()=>!d.querySelector('.memo-card-note'));
          assert(true,'a memo deleted elsewhere leaves the open card');
          const below=[...d.querySelectorAll('.paper-side-fold')].find(f=>f.querySelector('summary').textContent.includes('하위 Task 자료'));
          assert(below&&!below.open&&below.querySelector('.paper-child-source').textContent.startsWith('#2 ')&&below.textContent.includes("QA-77"),'a story shows the material of its Tasks folded, each under its Task');
          below.querySelector('.paper-child-source').click();
          await wait(()=>d.open&&d.querySelector('.paper-number')?.textContent.trim()==='#2');
          d.close();
        })()`);
        const cancelledLoose = cli(
          "task",
          "add",
          "취소할 질문",
          "--criteria",
          "c",
        ).number;
        cli("task", "flag", String(cancelledLoose), "진행할까요?");
        await js(`(async()=>{${wait}
          await wait(async()=>{await refreshTaskBoard();return taskBoardTasks.find(task=>task.number===${cancelledLoose})?.blocked;});
          const d=$('task-dialog');openTaskCard(taskBoardTasks.find(task=>task.number===${cancelledLoose}));
          await wait(()=>[...d.querySelectorAll('button')].some(button=>button.textContent==='답하지 않고 취소'));
          [...d.querySelectorAll('button')].find(button=>button.textContent==='답하지 않고 취소').click();
          const text=d.querySelector('[data-reply-text]');assert(text.placeholder==='취소 이유를 적어 주세요','cancel reason replaces the answer in place');
          text.value='쓰던 취소 이유';
          const kind=d.querySelector('select[data-field="type"]');kind.value='dev';kind.dispatchEvent(new Event('change'));
          await wait(()=>!text.isConnected&&!d.querySelector('.task-paper').inert);
          const kept=d.querySelector('[data-reply-text]');
          assert(kept.value==='쓰던 취소 이유'&&kept.placeholder==='취소 이유를 적어 주세요'&&d.querySelector('[data-reply="cancel"]'),'a save that redraws the card keeps the cancel reason being written in place of the answer');
          kept.value='화면에서 하지 않기로 함';d.querySelector('[data-reply="cancel"]').click();await wait(()=>!d.open);
        })()`);
        check(
          cli("task", String(cancelledLoose)).status === "cancelled",
          "question cancellation closes card",
        );
        const handed = cli(
          "task",
          "add",
          "넘김 연결 확인",
          "--criteria",
          "c",
        ).number;
        const destination = cli("task", "send", String(handed), "다른 업무")
          .sent.number;
        await js(`(async()=>{${wait}
          await openWorkBoard(${JSON.stringify(w.id)});
          const d=$('task-dialog');openTaskCard((await board()).find(task=>task.number===${handed}));
          assert(d.querySelector('select[data-field="status"]').selectedOptions[0].textContent==='↗ 넘어감','sent card status is handover');
          assert(d.querySelector('.paper-activity').textContent.includes('↗ 넘어감'),'the activity log shows a handover');
          const status=d.querySelector('select[data-field="status"]');status.value='todo';status.dispatchEvent(new Event('change'));
          await wait(()=>d.querySelector('.dialog-error')&&!d.querySelector('.task-paper').inert,'a sent card refuses another status');
          assert(d.querySelector('.dialog-error').textContent==='넘긴 Task는 다시 열지 않습니다. 받은 업무의 Task에서 이어 가세요'&&d.querySelector('select[data-field="status"]').selectedOptions[0].textContent==='↗ 넘어감'&&(await board()).find(task=>task.number===${handed}).status==='cancelled','a sent card set to another status says why not and still shows as sent: '+d.querySelector('.dialog-error').textContent);
          assert(d.querySelector('.paper-sidebar .paper-handover')&&d.querySelector('.paper-last-record'),'sent destination is also an automatic related card');
          d.querySelector('.paper-handover').click();
          await wait(()=>d.open&&d.querySelector('#task-dialog-title').textContent.startsWith('#${destination} '));
          assert(d.querySelector('.paper-handover').textContent.startsWith('↙ ')&&d.querySelector('.paper-handover').textContent.endsWith('에서 넘어옴'),'received card links back to its source: '+d.querySelector('.paper-handover').textContent);
          d.querySelector('.paper-handover').click();await wait(()=>d.open&&d.querySelector('#task-dialog-title').textContent.startsWith('#${handed} '));
          d.close();await openWorkBoard(${JSON.stringify(w.id)});
          const original=(await board()).find(task=>task.number===2),sample={...original,record:{...original.record,history:[
            {kind:'question',text:'한 질문',at:10,by:'cli',session:${JSON.stringify(session.id)}},
            {kind:'status',from:'todo',to:'doing',text:'시작',at:9,by:'cli',session:null}
          ],replies:[{kind:'answer',text:'한 답',question:'한 질문',at:11,session:${JSON.stringify(session.id)}}]}};
          openTaskCard(sample);
          const group=d.querySelector('.paper-activity-group');
          assert(group.querySelectorAll('.paper-log-link').length===2&&d.querySelectorAll('.paper-log-link').length===2,'log links exist only on entries with sessions');
          const {stepBoardAt}=await import('./step-board/model.js'),turns=[{asked:10,answered:20},{asked:30,answered:null}];
          assert([5,15,25,35].map(at=>stepBoardAt(turns,at)).join()==='0,0,1,1','a log link opens the turn that took up a message sent between turns');
          assert(group.textContent.includes('한 질문')&&group.textContent.includes('한 답'),'AI question and matching reply are grouped');
          group.open=false;assert(group.querySelector('summary .paper-activity-label').textContent==='질문 · 답 1','folded AI question summarizes its answer');d.close();
          const checkCreate = (title) => {
            const form = d.querySelector('.paper-create'), name = form.querySelector('[name="title"]');
            assert(!d.querySelector('.paper-sidebar')&&document.activeElement===name&&name.placeholder===title,'new '+title+' starts in the title field without the existing card sidebar');
            assert([...form.querySelectorAll('textarea:not([name="title"])')].every(area=>area.labels.length&&area.placeholder),'every optional input has a label and a hint');
            const submit = form.querySelector('button[type=submit]'), visible = () => submit.getBoundingClientRect().bottom <= d.getBoundingClientRect().bottom + 1;
            assert(visible(),'the create button is visible on opening');
            const why=form.querySelector('[name="why"]');
            why.value='긴 배경을 입력합니다.\\n'.repeat(80);
            assert(d.scrollHeight>d.clientHeight&&visible(),'a long background does not push the create button out of view');
            why.value='';
          };
          $('task-new').click();checkCreate('Task 제목');
          d.style.width='638px';
          await wait(()=>localStorage.getItem('jipsa.view.createWidth')==='638px');
          assert(!localStorage.getItem('jipsa.view.cardWidth'),'resizing the create form does not change the width of existing cards');
          d.close();
          $('story-new').click();checkCreate('스토리 제목');
          assert(d.style.width==='638px','new Stories and Tasks share a form width');
          const form=d.querySelector('.paper-create');
          form.querySelector('[name="title"]').value='화면의 새 스토리';
          form.requestSubmit();await wait(()=>!d.open);
          await refreshTaskBoard();assert(taskBoardTasks.some(task=>task.title==='화면의 새 스토리'&&task.kind==='story'&&task.important&&!task.criteria),'a title alone creates a starred Story');
        })()`);
        await shot("card-board.png");
        check(
          cli("task", "1").done_by === "user",
          "important Task completed by the user",
        );
        const completionTask = cli(
          "task",
          "add",
          "완료 메모 확인",
          "--criteria",
          "설치 로그 확인",
          "--important",
          "yes",
        ).number;
        cli(
          "task",
          "note",
          String(completionTask),
          "--did",
          "설치 로그를 확인했다",
          "--met",
          "1",
          "설치 로그를 봤다",
          "--see",
          "설치 로그",
        );
        cli(
          "task",
          "move",
          String(completionTask),
          "review",
          "--evidence",
          "설치 로그 확인",
        );
        await js(`(async()=>{${wait}
          await openWorkBoard(${JSON.stringify(w.id)});
          const d=$('task-dialog');openTaskCard((await board()).find(task=>task.number===${completionTask}));
          d.querySelector('[data-reply-text]').value='설치 로그를 직접 봄';
          d.querySelector('[data-reply="done"]').click();
          await wait(()=>!d.open);
          await wait(()=>document.querySelector('.task-column[data-status="done"] .task-card[data-task="${completionTask}"]')?.textContent.includes('내가 완료'));
        })()`);
        check(
          JSON.stringify(
            cli("task", String(completionTask)).record.replies.map(
              ({ kind, text }) => [kind, text],
            ),
          ) === JSON.stringify([["done", "설치 로그를 직접 봄"]]),
          "completion note kept on the Task",
        );
        await js(`(async()=>{${wait}
          await refreshTaskBoard();openTaskCard(taskBoardTasks.find(task=>task.number===2));
        })()`);
        cli("task", "note", "2", "--note", "다른 곳에서 바뀜");
        await js(`(async()=>{${wait}
          const d=$('task-dialog');
          await wait(()=>d.querySelector('[data-field="note"]').textContent.includes('다른 곳에서 바뀜'));
          window.lastPassed='an open card follows a change made elsewhere';
          d.querySelector('[data-field="title"] .paper-prose').click();
        })()`);
        cli("task", "note", "2", "--did", "그 사이 AI가 한 일");
        await js(`(async()=>{${wait}
          const d=$('task-dialog');
          const title=()=>d.querySelector('[data-field="title"] textarea');
          await wait(()=>d.textContent.includes('그 사이 AI가 한 일'));
          assert(title()&&document.activeElement===title(),'a cursor in a box with nothing typed does not stop the card from following, and stays in that box');
          title().value='덮어쓰면 안 되는 제목';
        })()`);
        cli("task", "note", "2", "--did", "그 사이 AI가 또 한 일");
        const secondBefore = cli("task", "2");
        await js(`(async()=>{${wait}
          const d=$('task-dialog');
          const title=()=>d.querySelector('[data-field="title"] textarea');
          await new Promise(r=>setTimeout(r,3000));
          assert(title()?.value==='덮어쓰면 안 되는 제목'&&!d.textContent.includes('그 사이 AI가 또 한 일'),'a card stays as it is while the person has typed something not yet saved');
          const status=d.querySelector('select[data-field="status"]');status.value='cancelled';status.dispatchEvent(new Event('change'));
          d.querySelector('.paper-cancel [data-reply-text]').value='쓰던 취소 이유';
          title().dispatchEvent(new Event('blur'));
          await wait(()=>d.querySelector('.dialog-error')?.textContent.includes('바뀐 내용과 쓰던 글을 함께 남겨 두었으니'));
          assert(title()?.value==='덮어쓰면 안 되는 제목'&&d.textContent.includes('그 사이 AI가 또 한 일'),'a save refused as stale shows the latest card and keeps the typed title in its box');
          assert(d.querySelector('.paper-cancel [data-reply-text]')?.value==='쓰던 취소 이유','a save refused as stale opens the cancel reason again with what was written in it');
          const box=title();box.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));box.dispatchEvent(new Event('blur'));
          assert(!title()&&d.querySelector('.dialog-error'),'giving the title up leaves the error line until something is saved');
          for(const text of ['오류 줄 확인','']){
            d.querySelector('[data-field="plan"] .paper-prose').click();
            const plan=d.querySelector('[data-field="plan"] textarea');plan.value=text;plan.dispatchEvent(new Event('blur'));
            await wait(()=>d.querySelector('[data-field="plan"] .paper-prose')?.textContent===(text||'비어 있음'));
            assert(!d.querySelector('.dialog-error'),'the error line leaves the card after the next save');
          }
          d.querySelector('[data-field="prs"]').closest('details').open=true;
          d.querySelector('[data-field="prs"] .paper-prose').click();
          const prs=d.querySelector('[data-field="prs"] textarea');prs.value='https://github.com/x/y/pull/9\\n https://github.com/x/y/pull/9 ';prs.dispatchEvent(new Event('blur'));
          await wait(()=>d.querySelector('.paper-sidebar a[href="https://github.com/x/y/pull/9"]'));
          const addDoc=[...d.querySelectorAll('button')].find(button=>button.textContent==='＋ 문서');addDoc.closest('details').open=true;addDoc.click();
          const form=d.querySelector('.paper-reference-form');form.querySelector('select').value=${JSON.stringify(doc.document_id)};form.requestSubmit();
          await wait(()=>[...d.querySelectorAll('.paper-reference button')].some(button=>button.textContent==='목표.md'));
          assert(d.querySelector('.paper-reference').textContent.includes('목표.md'),'document chip');
          await wait(()=>!d.querySelector('.task-paper').inert);
          [...d.querySelectorAll('button')].find(button=>button.textContent==='＋ 문서').click();
          assert(![...d.querySelector('.paper-reference-form select').options].some(option=>option.value===${JSON.stringify(doc.document_id)}),'a document already on the card is not offered again');
          d.close();
        })()`);
        const second = cli("task", "2");
        check(
          second.title === "Task 보드 화면",
          "stale edit overwrote the Task",
        );
        check(
          JSON.stringify(second.record) ===
            JSON.stringify({
              ...secondBefore.record,
              prs: ["https://github.com/x/y/pull/9"],
              refs: [
                ...secondBefore.record.refs,
                { kind: "doc", value: doc.document_id, title: "" },
              ],
            }),
          "completion record " + JSON.stringify(second.record),
        );
        const madeNumber = await js(`(async()=>{${wait}
          const d=$('task-dialog');$('task-new').click();
          await wait(()=>d.open);
          const form=d.querySelector('.paper-create');
          form.querySelector('[name="title"]').value='화면에서 만든 일';
          form.querySelector('[name="why"]').value='사람도 보드에 할 일을 올린다';
          form.querySelector('[name="criteria"]').value='할 일 칸에 보인다';
          form.requestSubmit();await wait(()=>!d.open);
          await refreshTaskBoard();const made=taskBoardTasks.find(task=>task.title==='화면에서 만든 일');
          openTaskCard(made);
          const finish=d.querySelector('.paper-permission');
          assert(finish.querySelector('input').checked&&finish.textContent.includes('체크하지 않으면 AI가 완료하기 전에 허가를 요청합니다'),'a new Task allows AI completion and explains that disabling it requires permission');
          finish.querySelector('input').click();
          await wait(()=>taskBoardTasks.find(task=>task.number===made.number)?.important&&document.querySelector('.task-card[data-task="'+made.number+'"] .task-important'));
          assert(document.querySelector('.task-card[data-task="'+made.number+'"] .task-important').title.includes('닫기 전에'),'a starred Task keeps its confirmation hint');
          finish.querySelector('input').click();await wait(()=>!taskBoardTasks.find(task=>task.number===made.number)?.important);
          assert(!d.querySelector('select[data-field="target"]'),'the scope to check shows only for QA');
          await wait(()=>d.querySelector('select[data-field="type"]'));
          const type=d.querySelector('select[data-field="type"]');type.value='qa';type.dispatchEvent(new Event('change'));
          await wait(()=>d.querySelector('select[data-field="target"]'));
          assert(d.querySelector('select[data-field="target"]').value===''&&d.querySelector('select[data-field="target"] option').textContent==='업무 전체','a QA Task outside a story checks the whole Work by default');
          const target=d.querySelector('select[data-field="target"]');target.value='2';target.dispatchEvent(new Event('change'));
          await wait(()=>d.querySelector('select[data-field="target"]')!==target&&d.querySelector('select[data-field="target"]').value==='2');
          assert(document.querySelector('.task-card[data-task="'+made.number+'"] .task-type')?.textContent==='QA','type label on the card');
          assert(d.querySelector('[data-field="why"] .paper-prose')&&d.querySelector('[data-field="criteria"] .paper-prose')&&d.querySelector('.paper-sidebar'),'open card shows its fields');
          const statuses=()=>[...d.querySelector('select[data-field="status"]').options].map(option=>option.value);
          assert(statuses().includes('done')&&statuses().includes('cancelled'),'open card offers completion and cancellation through its status field');
          const status=d.querySelector('select[data-field="status"]');status.value='cancelled';status.dispatchEvent(new Event('change'));
          assert(status.value==='todo'&&d.querySelector('.paper-cancel [data-reply="cancel"]'),'choosing cancelled opens a reason composer without changing status');
          d.querySelector('[data-reply="cancel"]').click();
          assert(d.open&&d.querySelector('[data-reply-text]').required&&!d.querySelector('[data-reply-text]').checkValidity(),'cancellation requires a reason');
          d.querySelector('[data-reply-text]').value='화면에서 하지 않기로 함';
          d.querySelector('[data-reply="cancel"]').click();
          await wait(()=>!d.open&&document.querySelector('.task-column[data-status="done"] .task-card.cancelled[data-task="'+made.number+'"]'));
          assert(document.querySelector('.task-card.cancelled[data-task="'+made.number+'"]').textContent.includes('화면에서 하지 않기로 함'),'cancel reason on the card');
          document.querySelector('.task-card[data-task="'+made.number+'"]').click();await wait(()=>d.open);
          assert(statuses().includes('cancelled')&&d.querySelector('select[data-field="status"]').value==='cancelled','cancelled Task lost its status in the form');
          d.close();return made.number;
        })()`);
        const made = cli("task", String(madeNumber));
        check(
          made.status === "cancelled" &&
            made.evidence === "화면에서 하지 않기로 함" &&
            made.record.why === "사람도 보드에 할 일을 올린다" &&
            made.record.type === "qa" &&
            made.record.target === 2 &&
            made.checks.map((c) => c.number).join() === "2" &&
            made.record.replies.length === 1 &&
            made.record.replies[0].kind === "cancel",
          "new QA Task with its why and the Task it checks from the screen, then cancelled with its reason",
        );
        const continued = cli(
          "task",
          "add",
          "남은 화면 일",
          "--criteria",
          "c",
          "--from",
          String(madeNumber),
        ).number;
        await js(`(async()=>{${wait}
          const d=$('task-dialog');await refreshTaskBoard();
          document.querySelector('.task-card[data-task="${continued}"]').click();await wait(()=>d.open);
          const link=[...d.querySelectorAll('button')].find(b=>b.textContent.startsWith('이어 온 Task · #${madeNumber} '));
          assert(link,'a continued Task links to the closed Task it came from');
          link.click();await wait(()=>d.open&&$('task-dialog-title').textContent.startsWith('#${madeNumber} '));d.close();
          await selectSession(${JSON.stringify(session.id)});
          assert(!$('terminal-area').dataset.work,'board kept after choosing a conversation');
          assert(getComputedStyle($('task-board')).display==='none','board over the terminal');
          assert(!$('conversation-task-board').disabled,'Task board button on for a Work conversation');
          $('conversation-task-board').click();await wait(()=>$('terminal-area').dataset.work===${JSON.stringify(w.id)});
          assert($('conversation-task-board').getAttribute('aria-pressed')==='true','Task board button pressed while the board is open');
          $('conversation-task-board').click();await wait(()=>!$('terminal-area').dataset.work);
          assert($('conversation-task-board').getAttribute('aria-pressed')==='false','Task board button returns to the conversation');
          $('conversation-task-board').click();await wait(()=>$('terminal-area').dataset.work===${JSON.stringify(w.id)});
        })()`);
        const existingChild = cli("board").tasks.find(
          (task) => task.title === "실제 하위 카드",
        ).number;
        cli(
          "task",
          "note",
          String(existingChild),
          "--did",
          "끝냄",
          "--met",
          "1",
          "확인함",
          "--see",
          "업무 보드",
        );
        cli(
          "task",
          "move",
          String(existingChild),
          "done",
          "--evidence",
          "하위 작업 확인",
        );
        cli(
          "task",
          "note",
          "2",
          "--subtask-done",
          "1",
          "--subtask-done",
          "2",
          "--important",
          "yes",
          "--did",
          "업무를 고르면 보드를 띄웠다",
          "--met",
          "1",
          "업무를 골라 보드가 뜨는 것을 봤다",
          "--see",
          "업무 목록 › 업무 고르기",
        );
        cli(
          "task",
          "move",
          "2",
          "review",
          "--evidence",
          "화면 검증 https://github.com/x/y/pull/9",
        );
        cli("task", "flag", "4", "범위를 정해 주세요");
        await js(`(async()=>{${wait}
          await refreshMyDecisions();
          const items=()=>[...document.querySelectorAll('#my-decisions-list .decision-item')];
          assert(!$('my-decisions').hidden&&$('my-decisions-count').textContent==='3','decision count '+$('my-decisions-count').textContent);
          assert(items().some(b=>b.textContent.includes('#4 범위 질문')&&b.textContent.includes('답 기다림 · ')&&b.title==='범위를 정해 주세요')&&items().some(b=>b.textContent.includes('#2 Task 보드 화면')&&b.textContent.includes('확인하면 끝남 · ')&&b.title==='업무를 고르면 보드가 보인다'),'decision items');
          assert(document.querySelectorAll('#my-decisions-list .decision-group').length===2&&$('my-decisions-asks').textContent==='답하기 2','decisions grouped by Work');
          const asking=[...document.querySelectorAll('#my-decisions-list .decision-group')].find(g=>g.querySelector(':scope > summary > .decision-ask'));
          asking.open=false;const folded=getComputedStyle(asking.querySelector(':scope > summary > .decision-ask')).display!=='none';asking.open=true;
          assert(folded&&getComputedStyle(asking.querySelector(':scope > summary > .decision-ask')).display==='none','an open Work shows its question once');
          const boardGroup=[...document.querySelectorAll('#my-decisions-list .decision-group')].find(g=>g.textContent.includes('다른 업무 질문')),wasOpen=boardGroup.open;
          const askOther=boardGroup.querySelector('.decision-batch');
          boardGroup.open=false;
          assert(getComputedStyle(askOther).display==='none'&&!$('backlog-list').querySelector('.decision-batch'),'the action is only in expanded Approvals');
          boardGroup.open=true;
          askOther.click();
          await wait(()=>!$('alert').hidden&&$('alert').textContent==='이 업무의 대화를 먼저 열어 주세요.');
          assert(boardGroup.open&&!boardGroup.querySelector(':popover-open'),'no fallback to a different Work');
          $('alert').click();boardGroup.open=wasOpen;
          boardGroup.querySelector(':scope > summary > .decision-board').click();
          await wait(()=>taskBoardWork===${JSON.stringify(other.id)});
          assert(boardGroup.open===wasOpen,'the board link in decisions opens the Work board without folding the group');
          await openWorkBoard(${JSON.stringify(w.id)});
          items().find(b=>b.textContent.includes('다른 업무 질문')).click();await wait(()=>$('task-dialog').open);
          assert(taskBoardWork===${JSON.stringify(w.id)}&&$('terminal-area').dataset.work===${JSON.stringify(w.id)},'decision keeps the screen');
          assert($('task-dialog').querySelector('.paper-question-text').textContent.includes('다른 업무 답을 주세요'),'card from decisions');
          $('task-dialog').close();await openWorkBoard(${JSON.stringify(other.id)});
          await wait(()=>document.querySelector('.task-card[data-task="1"]'));document.querySelector('.task-card[data-task="1"]').click();await wait(()=>$('task-dialog').open);
          assert(![...$('task-dialog').querySelectorAll('button')].some(b=>b.textContent==='보드로 가기'),'no board button on its own board');
          $('task-dialog').close();await openWorkBoard(${JSON.stringify(w.id)});
          await wait(()=>document.querySelector('.task-card[data-task="2"] .task-caution'));
          assert(!$('task-flow')&&document.querySelector('.task-card[data-task="2"] .task-caution').title==='다른 곳에서 바뀜'&&document.querySelectorAll('.task-card .task-caution').length===1,'a caution mark on the card with a caution, its note in the tooltip');
        })()`);
        await shot("caution-1200.png");
        await js(`(async()=>{${wait}
          await selectSession(${JSON.stringify(session.id)});
          const screen=()=>{const b=terminal.buffer.active;return Array.from({length:b.length},(_,i)=>b.getLine(i)?.translateToString()).join('\\n')};
          await wait(()=>terminalSessions.get(selected)?.ready&&screen().includes('대화 ID:'));
          sendInput(terminalSessions.get(selected),'\\r');
          await terminalSessions.get(selected).inputQueue;
          const group=[...$('my-decisions-list').querySelectorAll('.decision-group')].find(g=>g.textContent.includes('#4 범위 질문'));
          group.open=true;
          const ask=group.querySelector('.decision-batch'),request=rpc,calls=[];
          rpc=async(action,data)=>{if(['macro_input','task_reply','input'].includes(action))calls.push([action,data]);return request(action,data)};
          try {
            ask.click();
            await wait(()=>!ask.disabled&&$('attachment-status').textContent.includes('Enter'));
            assert(calls.length===1&&calls[0][0]==='macro_input'&&group.open&&!group.querySelector(':popover-open'),'one click inserts once with no Enter, picker or card writes');
            const {work_id,session,text}=calls[0][1];
            assert(work_id===${JSON.stringify(w.id)}&&session===selected&&text.match(/#[0-9]+/g).sort().join()==='#2,#4','only this Work’s review and blocked cards: '+text);
            assert(document.activeElement===terminalSessions.get(selected).term.textarea,'the CLI has focus');
          } finally {rpc=request}
          sendInput(terminalSessions.get(selected),'\\r');
          $('attachment-status').textContent='';
        })()`);
        await received("이 업무의 결재판에서 다음 카드만 검토해 주세요");
        await js(`(async()=>{${wait}
          await openWorkBoard(${JSON.stringify(w.id)});
          await wait(()=>document.querySelector('.task-card[data-task="4"]'));document.querySelector('.task-card[data-task="4"]').click();await wait(()=>$('task-dialog').open);
          const d=$('task-dialog'),reply=d.querySelector('.task-reply');
          assert(reply.querySelector('.paper-question-text').textContent.includes('범위를 정해 주세요'),'question in the box');
          assert(d.querySelector('[data-field="why"]').textContent.includes('어디까지 만들지')&&!reply.textContent.includes('어디까지 만들지'),'blocked card keeps its background in the editable body');
          assert([...reply.querySelectorAll('.paper-response-actions button')].map(b=>b.textContent).join('|')==='답하지 않고 취소|보내기'&&reply.querySelector('[data-reply-text]'),'blocked box has an inline answer and a cancel toggle');
          const asked=getComputedStyle(reply.querySelector('.paper-question-text p'));
          assert([asked.fontSize,asked.fontWeight,asked.marginTop,asked.marginBottom].join()==='15px,500,10px,10px','AI question text at reading size: '+[asked.fontSize,asked.fontWeight,asked.marginTop]);
        })()`);
        await shot("blocked-card.png");
        await js(`(async()=>{${wait}
          const d=$('task-dialog'),reply=d.querySelector('.task-reply');
          reply.querySelector('textarea').value='범위가 무슨 뜻인가요';reply.querySelector('[data-reply="answer"]').click();
          await wait(()=>!d.open&&selected===${JSON.stringify(session.id)}&&!$('terminal-area').dataset.work);
          await wait(()=>$('attachment-status').textContent.includes('Enter'));sendInput(terminalSessions.get(selected),'\\r');
        })()`);
        await received("Task #4 막힘에 대한 답입니다: 범위가 무슨 뜻인가요");
        check(
          cli("task", "4").blocked === "범위를 정해 주세요",
          "asking the AI cleared the blocker",
        );
        await js(`(async()=>{${wait}
          await openWorkBoard(${JSON.stringify(w.id)});document.querySelector('.task-card[data-task="4"]').click();await wait(()=>$('task-dialog').open);
          const reply=$('task-dialog').querySelector('.task-reply');reply.querySelector('textarea').value='화면 범위만';
          reply.querySelector('[data-reply="answer"]').click();
          await wait(()=>!$('task-dialog').open&&selected===${JSON.stringify(session.id)}&&!$('terminal-area').dataset.work);
          await wait(()=>$('attachment-status').textContent.includes('Enter'));sendInput(terminalSessions.get(selected),'\\r');
        })()`);
        await received("Task #4 막힘에 대한 답입니다: 화면 범위만");
        const answered = cli("task", "4");
        check(
          answered.blocked === "범위를 정해 주세요" &&
            JSON.stringify(
              answered.record.replies
                .slice(-2)
                .map(({ kind, text }) => [kind, text]),
            ) ===
              JSON.stringify([
                ["answer", "범위가 무슨 뜻인가요"],
                ["answer", "화면 범위만"],
              ]),
          "clarification and answer kept as replies on the Task, blocker left to the AI",
        );
        await js(`(async()=>{${wait}
          await refreshMyDecisions();
          assert([...document.querySelectorAll('#my-decisions-list .decision-item')].some(b=>b.textContent.includes('답 넣음 · AI가 이어갈 차례')&&b.title==='범위를 정해 주세요'),'answered blocker in my decisions');
          await openWorkTask(${JSON.stringify(other.id)},1);await wait(()=>$('task-dialog').open);
          const reply=$('task-dialog').querySelector('.task-reply');
          assert(!listing.sessions.some(session=>session.work_id===${JSON.stringify(other.id)})&&!reply.querySelector('.paper-conversation select')&&reply.querySelector('.paper-conversation')?.textContent==='이 업무에 대화가 없습니다','no conversation to pick, and the box says so');
          reply.querySelector('textarea').value='다른 업무 답';
          const copied=[],writeText=navigator.clipboard.writeText;navigator.clipboard.writeText=async text=>{copied.push(text)};
          try {
            reply.querySelector('[data-reply="answer"]').click();
            await wait(()=>!$('task-dialog').open&&copied.length===1);
            assert(copied[0]?.startsWith('Task #1 막힘에 대한 답입니다: 다른 업무 답'),'answer copied when the Work has no conversation');
            const result=await rpc('task_list',{work_id:${JSON.stringify(other.id)}});
            assert(result.tasks.find(task=>task.number===1).record.replies.at(-1).text==='다른 업무 답','copied answer is retained on the other Work Task');
            $('alert').click();
          } finally {navigator.clipboard.writeText=writeText;}
          await openWorkBoard(${JSON.stringify(w.id)});await openWorkTask(${JSON.stringify(other.id)},1);
          const chip=[...$('task-dialog').querySelectorAll('.paper-reference button')].find(button=>button.textContent==='다른 계획.md');
          assert(chip?.textContent==='다른 계획.md','other Work document chip '+chip?.textContent);
          const addDoc=[...$('task-dialog').querySelectorAll('button')].find(button=>button.textContent==='＋ 문서');addDoc.closest('details').open=true;addDoc.click();
          assert(!$('task-dialog').querySelector('.paper-reference-form select')&&$('task-dialog').querySelector('.paper-reference-form')?.textContent==='더 붙일 문서가 없습니다','when every document is already on the card, ＋ 문서 says there is nothing left to add instead of an empty picker');
          chip.click();await wait(()=>!$('task-dialog').open&&activeDocumentWork()===${JSON.stringify(other.id)}&&selectedDocument?.document_id===${JSON.stringify(otherDoc.document_id)});
          assert($('document-content').textContent.includes('다른 업무의 문서'),'other Work document content');
        })()`);
        await js(`(async()=>{${wait}
          const d=$('task-dialog'),shown=()=>[d.querySelector('.paper-number').textContent,d.querySelector('[data-field="title"] .paper-prose').textContent];
          openLink('jipsa://task/2',${JSON.stringify(session.id)});await wait(()=>d.open);
          assert(JSON.stringify(shown())===JSON.stringify(['#2 ','Task 보드 화면']),'task link opens the card in the conversation Work: '+shown());d.close();
          openLink('jipsa://task/${other.id}/1',${JSON.stringify(session.id)});await wait(()=>d.open);
          assert(JSON.stringify(shown())===JSON.stringify(['#1 ','다른 업무 질문']),'task link with a Work id opens that Work card: '+shown());d.close();
        })()`);
        cli("task", "flag", "4", "");
        await js(`(async()=>{${wait}
          await openWorkBoard(${JSON.stringify(w.id)});document.querySelector('.task-card[data-task="4"]').click();await wait(()=>$('task-dialog').open);
          const activity=$('task-dialog').querySelector('.paper-activity');
          assert(!$('task-dialog').querySelector('.task-reply')&&activity.textContent.includes('내 답')&&activity.textContent.includes('화면 범위만'),'sent answer shown after the AI cleared the blocker');
          $('task-dialog').close();document.querySelector('.task-card[data-task="2"]').click();await wait(()=>$('task-dialog').open);
          const d=$('task-dialog'),evidence=[...d.querySelectorAll('.paper-activity p')].find(p=>p.textContent==='화면 검증 https://github.com/x/y/pull/9');
          assert(evidence?.textContent==='화면 검증 https://github.com/x/y/pull/9'&&evidence.querySelector('a')?.href==='https://github.com/x/y/pull/9','PR link in the evidence is not a link');
          const linkedDoc=[...d.querySelectorAll('.paper-reference button')].find(button=>button.textContent==='목표.md');
          assert(linkedDoc,'a linked document opens from the reference sidebar');linkedDoc.click();
          await wait(()=>!d.open&&selectedDocument?.document_id===${JSON.stringify(doc.document_id)});
          await openWorkBoard(${JSON.stringify(w.id)});openTaskCard((await board()).find(task=>task.number===2));
          d.querySelector('[data-reply-text]').value='화면 증거는 어디 있나요';d.querySelector('[data-reply="question"]').click();
          await wait(()=>!d.open&&selected===${JSON.stringify(session.id)}&&!$('terminal-area').dataset.work);
          await wait(()=>$('attachment-status').textContent.includes('Enter'));sendInput(terminalSessions.get(selected),'\\r');
        })()`);
        await received("Task #2에 대해 보낸 글입니다: 화면 증거는 어디 있나요");
        check(cli("task", "2").status === "review", "question moved the Task");
        cli("task", "note", "2", "--answer", "화면은 PR 9에 있습니다");
        await js(`(async()=>{${wait}
          await openWorkBoard(${JSON.stringify(w.id)});document.querySelector('.task-card[data-task="2"]').click();await wait(()=>$('task-dialog').open);
          const d=$('task-dialog'),activity=d.querySelector('.paper-activity');
          assert(activity.textContent.includes('화면 증거는 어디 있나요')&&activity.textContent.includes('화면은 PR 9에 있습니다'),'the AI answer to my question on the card');
          d.querySelector('[data-reply-text]').value='근거에 화면이 없습니다';d.querySelector('[data-reply="return"]').click();
          await wait(()=>!d.open&&selected===${JSON.stringify(session.id)}&&!$('terminal-area').dataset.work);
          await wait(()=>$('attachment-status').textContent.includes('Enter'));sendInput(terminalSessions.get(selected),'\\r');
        })()`);
        await received("수정 요청한 Task: #2. 이유: 근거에 화면이 없습니다");
        check(
          cli("task", "2").status === "doing" &&
            cli("task", "2").record.replies.at(-1).text ===
              "근거에 화면이 없습니다",
          "return did not move the Task with its reason",
        );
        cli(
          "task",
          "note",
          "3",
          "--important",
          "yes",
          "--did",
          "목록을 확인했다",
          "--met",
          "1",
          "막힘과 검토를 확인했다",
          "--see",
          "내 판단 목록",
        );
        cli("task", "move", "3", "review", "--evidence", "목록 확인");
        await js("rpc('stop')");
        await js(`(async()=>{${wait}
          const {session:extra}=await rpc('session',{agent:'claude',cwd:${JSON.stringify(dir)},work_id:${JSON.stringify(w.id)}});await refresh();
          await refreshMyDecisions();
          const group=[...$('my-decisions-list').querySelectorAll('.decision-group')].find(g=>g.textContent.includes('#3 내 판단 목록'));
          group.open=true;
          group.querySelector('.decision-batch').click();
          const options=group.querySelectorAll(':popover-open [role=menuitem]');
          assert(options.length===2&&group.querySelector(':popover-open .menu-group').textContent==='Agile 보드 검증'&&options[0].textContent!==options[1].textContent,'choose within the Work only when there is no single destination');
          const option=[...options].find(o=>o.firstChild.textContent===sessionTitle(extra)),previous=selected;
          const moved=await rpc('move_session_work',{session:extra.id,session_version:extra.version,work_id:${JSON.stringify(other.id)}});
          option.click();
          await wait(()=>!$('alert').hidden&&$('alert').textContent.includes('대화가 바뀌었거나'));
          assert(selected===previous&&listing.sessions.find(s=>s.id===extra.id).runtime!=='running','a conversation moved while choosing is neither opened nor started');
          $('alert').click();
          await rpc('move_session_work',{session:extra.id,session_version:moved.session.version,work_id:${JSON.stringify(w.id)}});
          await selectSession(${JSON.stringify(session.id)});await openWorkBoard(${JSON.stringify(w.id)});
          await wait(()=>document.querySelector('.task-card[data-task="3"]'));document.querySelector('.task-card[data-task="3"]').click();await wait(()=>$('task-dialog').open);
          const reply=$('task-dialog').querySelector('.task-reply'),picker=reply.querySelector('.paper-conversation select');
          picker.value=${JSON.stringify(session.id)};
          assert(picker.options.length===2&&picker.selectedOptions[0].textContent.endsWith('· 종료됨')&&[...picker.options].every(o=>o.textContent.includes(listing.works.find(w=>w.id===${JSON.stringify(w.id)}).title+' › '))&&picker.selectedOptions[0].textContent.startsWith('지금 열린 대화 · ')&&[...picker.options].filter(o=>o.textContent.startsWith('지금 열린 대화')).length===1,'each conversation names its Work and the one on screen says so: '+[...picker.options].map(o=>o.textContent).join(' / '));
          reply.querySelector('textarea').value='이 Task 범위가 맞나요';
        })()`);
        cli("task", "note", "3", "--note", "카드가 열린 사이 AI가 고침");
        await js(`(async()=>{${wait}
          $('task-dialog').querySelector('[data-reply="question"]').click();
          await wait(()=>!$('task-dialog').open&&selected===${JSON.stringify(session.id)}&&current?.session.runtime==='running');
          await wait(()=>$('attachment-status').textContent.includes('Enter'));sendInput(terminalSessions.get(selected),'\\r');
        })()`);
        await received("Task #3에 대해 보낸 글입니다: 이 Task 범위가 맞나요");
        await js("rpc('stop')");
        cli("task", "move", "3", "todo");
        const legacyStory = cli(
          "story",
          "add",
          "보드에서 흐름 보기",
          "--criteria",
          "업무를 열면 스토리별로 Task가 묶여 보인다",
          "--why",
          "관리자가 무엇을 왜 하는지 본다",
        ).number;
        for (const number of ["3", "4"])
          cli("task", "note", number, "--story", String(legacyStory));
        await js(`(async()=>{${wait}
          await openWorkBoard(${JSON.stringify(w.id)});
          const lane=n=>document.querySelector('.task-lane[data-story="'+n+'"]'),cards=l=>[...l.querySelectorAll('.task-card')].map(c=>c.dataset.task).sort().join();
          assert(lane(${legacyStory}).querySelector('.task-story-why').textContent==='왜 하는지 관리자가 무엇을 왜 하는지 본다'&&!lane(${legacyStory}).querySelector('.task-lane-head').textContent.includes('업무를 열면 스토리별로 Task가 묶여 보인다'),'story head shows why and keeps acceptance criteria in the card');
          assert(lane(${legacyStory}).querySelector('.task-lane-progress').textContent==='완료 0/2','story progress');
          {const title=lane(${legacyStory}).querySelector('.task-story-title');title.scrollIntoView({block:'center'});const r=title.getBoundingClientRect();
            assert(document.elementFromPoint(r.left+1,r.top+1)===title&&document.elementFromPoint(r.left+1,r.bottom-2)===title,'the story title is not cut off at its corners');}
          assert(cards(lane(${legacyStory}))==='3,4','story Tasks in its lane');
          const loose=[...document.querySelectorAll('.task-lane')].find(l=>!l.dataset.story);
          assert(loose.querySelector('.task-lane-head .task-title').textContent==='스토리 없음'&&!cards(loose).split(',').includes('3'),'Tasks without a Story in their own lane');
          const d=$('task-dialog');$('story-new').click();await wait(()=>d.open);
          assert(!d.querySelector('select[data-field="story"]'),'no Story picker on a Story');
          const form=d.querySelector('.paper-create');form.querySelector('[name="title"]').value='화면에서 만든 스토리';form.querySelector('[name="criteria"]').value='사람도 스토리를 만든다';form.requestSubmit();
          await wait(()=>!d.open);await refreshTaskBoard();const made=taskBoardTasks.find(task=>task.title==='화면에서 만든 스토리').number;
          lane(made).querySelector('.task-lane-head').click();await wait(()=>d.open);
          assert(d.querySelector('.paper-kind .task-type.story')?.textContent==='스토리'&&d.querySelector('.paper-kind').textContent.includes('Task 0 · 완료 0')&&!d.querySelector('.paper-breadcrumb .icon')&&!d.querySelector('.paper-breadcrumb').textContent.trim().endsWith('›'),'a Story card says it is a Story above its title, with how many Tasks it has');assert(!d.querySelector('.paper-permission input').checked,'a new Story does not let the AI finish it');d.close();
          document.querySelector('.task-card[data-task="5"]').click();await wait(()=>d.open);
          d.querySelector('.paper-story-chip').click();const story=d.querySelector('select[data-field="story"]');story.value=String(made);story.dispatchEvent(new Event('change'));
          await wait(()=>d.querySelector('select[data-field="story"]')!==story&&lane(made)?.querySelector('.task-card[data-task="5"]'));d.close();
          lane(made).querySelector('.task-lane-head').click();await wait(()=>d.open);
          const status=d.querySelector('select[data-field="status"]');status.value='done';status.dispatchEvent(new Event('change'));
          await wait(()=>d.querySelector('select[data-field="status"]')!==status&&d.querySelector('select[data-field="status"]').value==='done');d.close();
          assert(document.querySelector('.task-lanes-closed').open&&document.querySelector('.task-lanes-closed .task-card[data-task="5"]'),'an open Task under a closed Story stays in sight');
          lane(${legacyStory}).querySelector('.task-lane-head').click();await wait(()=>d.open);
          assert(d.querySelector('.paper-number').textContent==='#${legacyStory} '&&d.querySelector('[data-field="title"] .paper-prose').textContent==='보드에서 흐름 보기'&&d.querySelector('.paper-kind .task-type.story'),'the Story card opens from its lane');d.close();
        })()`);
        check(
          cli("task", "5").story !== null,
          "Task 5 was not moved under the new Story",
        );
        cli(
          "task",
          "note",
          "3",
          "--subtask",
          "카드 목록",
          "--subtask",
          "보드 표시",
        );
        await js(`(async()=>{${wait}
          await refreshTaskBoard();const card=()=>document.querySelector('.task-card[data-task="3"]');
          await wait(()=>card()?.textContent.includes('체크리스트 0/2'));
          assert(card().querySelector('.task-checklist-count').textContent==='체크리스트 0/2','open sub-tasks on the board card');
          document.querySelector('#task-view [data-view="map"]').click();
          const mapHead=document.querySelector('.task-map-head');
          assert(getComputedStyle(mapHead).gridTemplateColumns.split(' ').length===mapHead.children.length,'the map header lays out the Story and all status columns');
          document.querySelector('.task-card[data-task="3"]').dispatchEvent(new PointerEvent('pointerenter'));
          assert($('task-map-preview').matches(':popover-open')&&[...$('task-map-preview').querySelector('.task-preview-subtasks').children].map(node=>node.textContent).join('|')==='체크리스트 0/2|☐ 카드 목록|☐ 보드 표시','map preview lists each open checklist item');
          document.querySelector('.task-card[data-task="3"]').dispatchEvent(new Event('blur'));document.querySelector('#task-view [data-view="board"]').click();
          card().click();await wait(()=>$('task-dialog').open);
          const d=$('task-dialog'),list=()=>d.querySelector('.paper-checklist');list().querySelector('input[type=checkbox]').click();
          await wait(()=>d.querySelector('.paper-checklist-count').textContent==='1/2');
          const add=list().querySelector('input:not([type=checkbox])');add.value='화면 점검';add.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
          await wait(()=>list().querySelectorAll('input[type=checkbox]').length===3);
          assert(!list().querySelector('input:not([type=checkbox])').value&&d.querySelector('.paper-checklist-count').textContent==='1/3'&&d.open,'Enter adds and saves a checklist item without closing the card');
          await wait(()=>card()?.textContent.includes('체크리스트 1/3'));await new Promise(resolve=>{d.addEventListener('close',resolve,{once:true});d.close();});card().click();await wait(()=>d.open);
          assert(d.querySelector('.paper-checklist-count').textContent==='1/3','checklist changes persist after reopening');
          const status=d.querySelector('select[data-field="status"]');status.value='done';status.dispatchEvent(new Event('change'));
          await wait(()=>d.querySelector('.dialog-error'));
          assert(d.open&&d.querySelector('.dialog-error').textContent.includes('체크리스트가 다 끝나지 않으면'),'open sub-tasks keep the Task from done');d.close();
        })()`);
        const third = cli("task", "3");
        check(
          third.status !== "done" &&
            JSON.stringify(third.record.subtasks) ===
              JSON.stringify([
                { title: "카드 목록", done: true },
                { title: "보드 표시", done: false },
                { title: "화면 점검", done: false },
              ]),
          "sub-tasks from the card " + JSON.stringify(third.record.subtasks),
        );
        const rowChildren = ["목록 결과", "보드 결과", "점검 결과"].map(
          (title) =>
            cli("task", "add", title, "--criteria", "c", "--parent", "3")
              .number,
        );
        cli(
          "task",
          "note",
          String(rowChildren[0]),
          "--did",
          "끝냄",
          "--met",
          "1",
          "확인함",
          "--see",
          "업무 보드",
        );
        cli(
          "task",
          "move",
          String(rowChildren[0]),
          "done",
          "--evidence",
          "목록 결과 확인",
        );
        await js(`(async()=>{${wait}
          await refreshTaskBoard();const view=name=>document.querySelector('#task-view button[data-view="'+name+'"]');view('list').click();
          await wait(()=>document.querySelector('.task-row[data-task="3"]'));const row=document.querySelector('.task-row[data-task="3"]');
          assert(document.querySelector('.task-row[data-task="${handed}"] .task-row-status')?.textContent.startsWith('↗ 넘어감'),'the handover is not shown as a cancellation in list view');
          assert(!document.querySelector('.task-card')&&view('list').getAttribute('aria-pressed')==='true'&&localStorage.getItem('jipsa.task.view')==='list','the list replaces the cards and is remembered');
          assert(row.closest('.task-lane')&&row.textContent.includes('1/3')&&row.querySelector('.task-caution'),'a row sits in its lane with sub-task progress and its caution mark: '+row.textContent);
          row.click();await wait(()=>$('task-dialog').open);$('task-dialog').close();
        })()`);
        await shot("list-1200.png");
        await js(`(async()=>{${wait}
          document.querySelector('#task-view [data-view="board"]').click();await wait(()=>document.querySelector('.task-card[data-task="3"]'));
        })()`);
        for (const width of [1200, 700]) {
          win.setSize(width, 850);
          await frame();
          await js(
            "if(document.documentElement.scrollWidth>innerWidth)throw Error('horizontal overflow')",
          );
          await shot("board-" + width + ".png");
        }
        win.setSize(1200, 850);
        await js(`(async()=>{${wait}
          await refreshTaskBoard();const sent=()=>document.querySelector('.task-card[data-task="${handed}"]');
          await wait(()=>sent()?.textContent.includes('다른 업무 #${destination}${toward(destination)} 넘어감 · '));
          await openWorkBoard(${JSON.stringify(other.id)});const received=()=>document.querySelector('.task-card[data-task="${destination}"]');
          await wait(()=>received()?.textContent.includes('Agile 보드 검증 #${handed}에서 넘어옴'));
          const d=$('task-dialog');received().click();await wait(()=>d.open);d.querySelector('.paper-handover').click();
          await wait(()=>d.open&&$('task-dialog-title').textContent.startsWith('#${handed} '));d.close();
          const origin=received().querySelector('.origin-chip');
          assert(origin?.textContent==='↙ Agile 보드 검증 #${handed}에서 넘어옴'&&getComputedStyle(origin).backgroundColor===getComputedStyle(document.querySelector('#task-board .task-card')).backgroundColor,'received card says where it came from, in the same plain colour as the card');
          origin.click();await wait(()=>d.open&&$('task-dialog-title').textContent.startsWith('#${handed} '),'origin chip opens the original card');d.close();
          received().click();await wait(()=>d.open&&d.querySelector('.tag-editor input'),'tag field in the card window');
          const input=d.querySelector('.tag-editor input');input.value='#배포';input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));
          await wait(()=>d.querySelector('.tag-editor .tag-chip')?.firstChild.textContent==='#배포','tag added in the card window');d.close();
          await wait(()=>received()?.querySelector('.tag-chips .tag-chip')?.textContent==='#배포','tag chip on the board card');
          received().click();await wait(()=>d.open&&d.querySelector('.tag-editor input'));
          {const box=d.querySelector('.tag-editor input');box.value='태그'.repeat(15);box.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));}
          await wait(()=>d.querySelectorAll('.tag-editor .tag-chip').length===2,'a 30-character tag added');
          {const x=[...d.querySelectorAll('.tag-editor .tag-remove')].at(-1).getBoundingClientRect(),field=d.querySelector('.tag-editor').getBoundingClientRect();
            assert(x.right<=field.right,'the remove button of a 30-character tag stays inside the card window: '+x.right+' > '+field.right);}
          d.close();
          await wait(()=>received()?.querySelectorAll('.tag-chips .tag-chip').length===2,'both tags on the board card');
          {const card=received().getBoundingClientRect();assert([...received().querySelectorAll('.tag-chip')].every(c=>c.getBoundingClientRect().right<=card.right),'a 30-character tag stays inside its board card');}
          const tagFilter=()=>document.querySelector('#task-filters [data-tag="배포"]');
          assert(tagFilter()?.textContent==='#배포 1','tag filter with its count');
          tagFilter().click();
          await wait(()=>tagFilter().getAttribute('aria-pressed')==='true'&&[...document.querySelectorAll('.task-card')].every(card=>card.querySelector('.tag-chip')),'tag filter shows only tagged cards');
          tagFilter().click();await wait(()=>tagFilter().getAttribute('aria-pressed')==='false','tag filter off');
          await openWorkBoard(${JSON.stringify(w.id)});
          await wait(()=>sent()?.querySelector('.origin-chip')?.textContent.startsWith('↗ 다른 업무 #${destination}${toward(destination)} 넘어감'),'sent card shows where it went as a chip');
        })()`);
        await shot("handover.png");
        cli(
          "task",
          "note",
          String(continued),
          "--pr",
          "https://github.com/example/board/pull/7",
        );
        await js(`(async()=>{${wait}
          await refreshTaskBoard();document.querySelector('.task-card[data-task="${continued}"]').click();await wait(()=>$('task-dialog').open);
          await wait(()=>$('task-dialog').querySelector('.paper-sidebar a[href="https://github.com/example/board/pull/7"]'),'an open card shows its PR as a link in the sidebar');$('task-dialog').close();
        })()`);
        const dragStory = cli(
            "story",
            "add",
            "끌기 출발",
            "--criteria",
            "스토리 카드의 완료 조건",
            "--why",
            "일을 옮겨 흐름을 맞춘다",
          ).number,
          nextStory = cli(
            "story",
            "add",
            "끌기 도착",
            "--criteria",
            "c",
          ).number,
          moving = cli(
            "task",
            "add",
            "옮기는 카드",
            "--criteria",
            "c",
            "--story",
            String(dragStory),
          ).number,
          asking = cli(
            "task",
            "add",
            "긴 질문 카드",
            "--criteria",
            "c",
            "--story",
            String(dragStory),
            "--why",
            "답을 알아야 진행한다",
          ).number,
          peer = cli(
            "task",
            "add",
            "순서 기준 카드",
            "--criteria",
            "c",
            "--story",
            String(nextStory),
          ).number,
          reviewing = cli(
            "task",
            "add",
            "검토 묶음 카드",
            "--criteria",
            "첫 조건\n둘째 조건",
            "--important",
            "yes",
            "--story",
            String(dragStory),
          ).number;
        const fullQuestion =
          "주소 변경 문의는 배송으로 볼까요, 계정으로 볼까요?\n배송 중인지 확인할까요?\n마지막 질문까지 그대로 보여 주세요.";
        cli("task", "flag", String(asking), fullQuestion);
        cli(
          "task",
          "note",
          String(moving),
          "--subtask",
          "남은 확인",
          "--note",
          "표본에 빠진 기간이 있다",
        );
        cli(
          "task",
          "note",
          String(reviewing),
          "--did",
          "조건 두 줄을 확인했다",
          "--met",
          "1",
          "첫 줄 확인",
          "--met",
          "2",
          "둘째 줄 확인",
          "--see",
          "업무 문서 › 결과",
          "--note",
          "검토 전에 대조가 필요하다",
        );
        cli(
          "task",
          "move",
          String(reviewing),
          "review",
          "--evidence",
          "확인 기록 https://example.com/review를 봤습니다",
        );
        const cancelled = cli(
            "task",
            "add",
            "하지 않기로 한 카드",
            "--criteria",
            "c",
            "--story",
            String(dragStory),
          ).number,
          sent = cli(
            "task",
            "add",
            "다른 업무로 넘긴 카드",
            "--criteria",
            "c",
            "--story",
            String(dragStory),
          ).number,
          completed = cli(
            "task",
            "add",
            "완료 순서 확인",
            "--criteria",
            "c",
            "--type",
            "review",
            "--story",
            String(dragStory),
          ).number,
          sentTo = cli("task", "send", String(sent), "다른 업무").sent.number;
        cli(
          "task",
          "move",
          String(cancelled),
          "cancelled",
          "--evidence",
          "자동 분류로 바뀌어 하지 않기로 함",
        );
        cli(
          "task",
          "note",
          String(completed),
          "--did",
          "끝냄",
          "--met",
          "1",
          "확인함",
          "--see",
          "업무 보드",
        );
        cli(
          "task",
          "move",
          String(completed),
          "done",
          "--evidence",
          "완료 확인",
          "--confirmed",
          "사람이 대화에서 닫으라고 함",
        );
        await js(`(async()=>{${wait}
          await openWorkBoard(${JSON.stringify(w.id)});
          const {taskClosed,taskListRank,taskChangesCode}=await import('./packages/tasks/shared.js');
          const view=name=>document.querySelector('#task-view [data-view="'+name+'"]');
          const visible=()=>[...$('task-columns').querySelectorAll('.task-card[data-task], .task-row[data-task]')].map(node=>+node.dataset.task).sort((a,b)=>a-b);
          for(const mode of ['board','map','list']) {
            view(mode).click();
            assert($('task-columns').dataset.view===mode&&view(mode).getAttribute('aria-pressed')==='true'&&localStorage.getItem('jipsa.task.view')===mode,'mode switch and storage '+mode);
            for(const filter of ['doing','blocked','review','code','reviews','all']) {
              document.querySelector('#task-filters [data-filter="'+filter+'"]').click();
              const expected=taskBoardTasks.filter(task=>task.kind==='task'&&(filter==='all'||filter==='doing'&&task.status==='doing'||filter==='review'&&task.status==='review'||filter==='blocked'&&!taskClosed(task)&&task.blocked||filter==='code'&&taskChangesCode(task.record)||filter==='reviews'&&task.record.type==='review')).map(task=>task.number).sort((a,b)=>a-b);
              assert(JSON.stringify(visible())===JSON.stringify(expected),'filter applies to every Task in '+mode+' '+filter);
              if(filter==='reviews')assert(expected.length===1,'the review filter keeps the one review card: '+expected);
            }
          }
          assert([...document.querySelectorAll('.task-attention')].every(group=>!group.open),'list attention groups start folded');
          view('board').click();
          const item=()=>document.querySelector('[data-attention="blocked"][data-attention-task="${asking}"]'),group=()=>item().closest('.task-attention');
          await wait(()=>item());
          group().open=false;item().open=false;
          view('map').click();view('board').click();
          assert(!group().open&&!item().open,'attention folding survives redraws and view switches');
          group().querySelector(':scope > summary').click();item().querySelector('summary').click();
          const facts=item().querySelector('dl');
          assert(facts.querySelector('dt').textContent==='AI 질문'&&facts.querySelector('dd').textContent===${JSON.stringify(fullQuestion)}&&facts.textContent.includes('답을 알아야 진행한다'),'expanded answer item shows the complete AI question and why');
          item().querySelector('.task-attention-open').click();
          assert($('task-dialog').open&&$('task-dialog-title').textContent.startsWith('#${asking} '),'answer button opens the Task card');$('task-dialog').close();
          const review=document.querySelector('[data-attention="review"][data-attention-task="${reviewing}"]');
          assert(review.textContent.includes('조건 두 줄을 확인했다')&&review.textContent.includes('첫 줄 확인')&&review.textContent.includes('둘째 줄 확인')&&review.textContent.includes('업무 문서 › 결과')&&review.querySelector('a')?.href==='https://example.com/review'&&review.querySelector('a').textContent==='https://example.com/review','review includes did, each result, where to look and a real evidence link that ends before the Korean particle after it');
          const warning=document.querySelector('[data-attention="warn"][data-attention-task="${moving}"]');warning.open=true;
          assert(warning.querySelector('dd').textContent==='표본에 빠진 기간이 있다','caution expands the full warning');
          view('list').click();
          const ordered=(by,direction)=>{
            const lane=document.querySelector('.task-lane[data-story="${dragStory}"]');
            const values=[...lane.querySelectorAll('.task-row')].map(row=>taskBoardTasks.find(task=>task.number===+row.dataset.task)).map(task=>by==='updated'?task.updated:taskListRank[task.status]);
            assert(new Set(values).size>1,by+' sort needs rows with different values');
            assert(values.every((value,i)=>!i||(value-values[i-1])*direction>=0),by+' sorting '+direction);
          };
          ordered('status',1);
          document.querySelector('[data-sort="status"]').click();
          ordered('status',-1);document.querySelector('[data-sort="status"]').click();ordered('status',1);
          document.querySelector('[data-sort="updated"]').click();ordered('updated',1);
          document.querySelector('[data-sort="updated"]').click();ordered('updated',-1);
          document.querySelector('[data-sort="status"]').click();
        })()`);
        await js(`(async()=>{${wait}
          const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          const view=name=>document.querySelector('#task-view [data-view="'+name+'"]');
          const lane=n=>document.querySelector(n===null?'.task-lane:not([data-story])':'.task-lane[data-story="'+n+'"]');
          const card=n=>$('task-columns').querySelector('[data-task="'+n+'"]');
          const col=(n,status)=>lane(n).querySelector('.task-column[data-status="'+status+'"]');
          const pointer=(type,x,y,target=document)=>target.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,button:0,clientX:x,clientY:y}));
          const drag=async(source,target,edge=false,accept=true)=>{await wait(()=>!document.body.classList.contains('task-dragging'));
            source.scrollIntoView({block:'center',inline:'center'});await frame();
            const finder=node=>{if(node.dataset.task){const n=node.dataset.task;return()=>card(n)}if(node.classList.contains('task-column')){const story=node.closest('.task-lane')?.dataset.story??null,status=node.dataset.status;return()=>col(story,status)}return()=>node};
            const findSource=finder(source),findTarget=finder(target),live=()=>{if(!source.isConnected)source=findSource()??source;if(!target.isConnected)target=findTarget()??target;};
            live();
            const grab=()=>{live();const from=source.getBoundingClientRect();pointer('pointerdown',from.left+8,from.top+8,source);pointer('pointermove',from.left+20,from.top+20);};
            grab();
            target.scrollIntoView({block:'center',inline:'center'});await frame();
            const spot=()=>{const rect=target.getBoundingClientRect();return [Math.max(rect.left,$('task-columns').getBoundingClientRect().left)+Math.min(20,rect.width/2),rect.top+(edge==='after'?rect.height-3:edge?3:Math.min(42,rect.height/2))];};
            let [x,y]=spot();
            pointer('pointermove',x,y);await frame();
            await wait(()=>{live();if(!document.querySelector('.task-drag-paper'))grab();[x,y]=spot();pointer('pointermove',x,y);return document.querySelector('.task-drag-source')&&document.querySelector('.task-drag-paper')&&!!document.querySelector('.task-drop-target')===accept;}).catch(error=>{throw Error(error.message+' :: source '+source.isConnected+' target '+target.isConnected+' paper '+!!document.querySelector('.task-drag-paper')+' drop '+!!document.querySelector('.task-drop-target')+' focus '+document.hasFocus())});
            if(accept)assert(!document.querySelector('.task-drop-line').hidden,'insertion bar');
            pointer('pointerup',x,y);await frame();
            assert(!document.querySelector('.task-drag-paper')&&!document.querySelector('.task-drag-source'),'drag visuals cleared');
          };
          const request=rpc,placements=[];
          rpc=async(action,data)=>{if(action==='task_place')placements.push(data);return request(action,data)};
          try {
            view('board').click();
            for(const group of document.querySelectorAll('.task-attention'))group.open=false;
            await drag(card(${moving}),col(${dragStory},'doing'));
            await wait(()=>card(${moving})?.dataset.status==='doing');
            assert(placements.length===1&&placements[0].status==='doing'&&placements[0].story===${dragStory},'one placement changes board status');
            await drag(card(${moving}),card(${peer}),true);
            await wait(()=>card(${moving})?.closest('.task-lane').dataset.story==='${nextStory}'&&card(${moving}).dataset.status==='todo');
            assert(placements.length===2&&placements[1].before===${peer}&&placements[1].story===${nextStory},'one placement changes Story, status and insertion position');
            assert([...col(${nextStory},'todo').querySelectorAll('.task-card')].map(node=>+node.dataset.task).join()==='${moving},${peer}','drop before card persisted');
            await drag(card(${peer}),card(${moving}),true);
            await wait(()=>col(${nextStory},'todo').querySelector('.task-card')?.dataset.task==='${peer}');
            assert(placements.length===3&&placements[2].before===${moving},'same column keeps manual order');
            await drag(card(${moving}),col(${nextStory},'review'));
            await wait(()=>!$('alert').hidden&&$('alert').textContent.includes('체크리스트가 다 끝나지 않으면'));
            assert(card(${moving}).dataset.status==='todo'&&!$('task-dialog').open,'rejected placement keeps the original card and shows the server error');$('alert').click();
            const closed=document.querySelector('.task-lane[data-closed="true"]');
            if(closed){
              closed.closest('details').open=true;
              const count=placements.length;
              await drag(card(${moving}),closed.querySelector('.task-lane-head'),false,false);
              assert(placements.length===count,'closed Story rejects a drop without sending a placement');
            }
            view('map').click();
            await drag(card(${peer}),col(null,'doing'));
            await wait(()=>card(${peer})?.closest('.task-lane')?.dataset.story===undefined&&card(${peer})?.dataset.status==='doing');
            card(${moving}).dispatchEvent(new PointerEvent('pointerenter'));
            assert($('task-map-preview').matches(':popover-open')&&$('task-map-preview').textContent.includes('체크리스트 0/1')&&$('task-map-preview').textContent.includes('표본에 빠진 기간이 있다'),'map hover shows checklist and warning');
            card(${moving}).dispatchEvent(new Event('blur'));
            view('list').click();
            await drag(card(${moving}),card(${asking}),true);
            await wait(()=>card(${moving})?.closest('.task-lane').dataset.story==='${dragStory}');
            assert(card(${moving}).dataset.status==='todo'&&placements.at(-1).before===${asking},'list drag changes Story and orders within the same status');
            card(${moving}).querySelector('button.task-row-status').click();
            const select=card(${moving}).querySelector('select.task-row-status');
            assert([...select.options].map(option=>option.value).join()==='backlog,todo,doing,review,done','list status choices');
            select.value='doing';select.dispatchEvent(new Event('change'));
            await wait(()=>card(${moving})?.dataset.status==='doing');
            view('board').click();
            assert(lane(${nextStory}).querySelector('.task-story-tools .task-link-copy'),'a story head has a copy-link button');
            await drag(lane(${nextStory}).querySelector('.task-story-handle'),lane(${dragStory}).querySelector('.task-lane-head'),true);
            await wait(()=>{
              const stories=[...$('task-columns').querySelectorAll(':scope > .task-lane[data-story]')].map(node=>+node.dataset.story);
              return stories.indexOf(${nextStory})<stories.indexOf(${dragStory});
            });
            assert(placements.at(-1).number===${nextStory}&&placements.at(-1).before===${dragStory}&&!('status' in placements.at(-1))&&!('story' in placements.at(-1)),'story handle saves only the story number and next story');
            await drag(lane(${dragStory}).querySelector('.task-story-title'),lane(${nextStory}).querySelector('.task-lane-head'),true);
            await wait(()=>{
              const stories=[...$('task-columns').querySelectorAll(':scope > .task-lane[data-story]')].map(node=>+node.dataset.story);
              return stories.indexOf(${dragStory})<stories.indexOf(${nextStory});
            });
            assert(placements.at(-1).number===${dragStory}&&placements.at(-1).before===${nextStory}&&!$('task-dialog').open,'grabbing a story by its title moves it without opening its card');
            const count=placements.length,source=card(${moving});
            source.scrollIntoView({block:'center'});await frame();
            const rect=source.getBoundingClientRect();
            pointer('pointerdown',rect.left+8,rect.top+8,source);pointer('pointerup',rect.left+8,rect.top+8);source.click();
            assert($('task-dialog').open&&placements.length===count,'a click without movement opens the card without placement');$('task-dialog').close();
            for(const mode of ['board','map','list']){
              view(mode).click();
              if(mode!=='map')lane(${dragStory}).querySelector('.task-story-fold').click();
              document.querySelector('#task-filters [data-filter="blocked"]').click();
              await locateTask(${JSON.stringify(w.id)},${moving});
              assert(card(${moving})?.classList.contains('located')&&card(${moving}).getClientRects().length&&!lane(${dragStory}).classList.contains('collapsed')&&document.querySelector('#task-filters [data-filter="all"]').getAttribute('aria-pressed')==='true','locate reveals a filtered and folded Task in '+mode);
            }
            view('board').click();
            const attention=(number)=>lane(${dragStory}).querySelector('.task-attention-item[data-attention-task="'+number+'"]'),
              group=()=>lane(${dragStory}).querySelector('.task-attention'),
              order=()=>[...group().querySelectorAll(':scope > .task-attention-item')].map(item=>+item.dataset.attentionTask),
              key=number=>{const task=taskBoardTasks.find(task=>task.number===number);return task.position??task.number;},
              context=()=>[${moving},${asking},${reviewing}].map(number=>{const task=taskBoardTasks.find(task=>task.number===number);return [task.number,task.status,task.story];}),
              originalContext=JSON.stringify(context()),start=placements.length;
            group().open=true;
            for(const item of group().querySelectorAll('.task-attention-item'))item.open=false;
            assert(attention(${reviewing}).querySelectorAll('.task-attention-results .task-state.met').length===2,'the review row shows the state of each answer');
            assert(order().every((number,i,items)=>!i||key(items[i-1])<=key(number)),'attention items mix all three kinds in saved position order');
            await drag(attention(${reviewing}).querySelector('summary'),attention(${moving}).querySelector('summary'),true);
            await wait(()=>order().join()==='${reviewing},${moving},${asking}');
            assert(key(${reviewing})<key(${moving})&&group().querySelectorAll('[data-attention-task="${reviewing}"]').length===1,'a card waiting for review with a note is one row and moved ahead of the first Task');
            const lower=key(${reviewing}),upper=key(${moving});
            await drag(attention(${asking}).querySelector('summary'),attention(${moving}).querySelector('summary'),true);
            await wait(()=>order().join()==='${reviewing},${asking},${moving}');
            assert(key(${asking})===(lower+upper)/2,'question position is saved between the two visible neighbours across statuses');
            await drag(attention(${moving}).querySelector('summary'),attention(${reviewing}).querySelector('summary'),true);
            await wait(()=>order().join()==='${moving},${reviewing},${asking}');
            await drag(attention(${reviewing}).querySelector('summary'),attention(${asking}).querySelector('summary'),'after');
            await wait(()=>order().join()==='${moving},${asking},${reviewing}');
            assert(key(${reviewing})>key(${asking}),'dragging a card with two reasons moves its one row to the end');
            const outsideCount=placements.length;
            await drag(attention(${asking}).querySelector('summary'),col(${nextStory},'todo'),false,false);
            assert(placements.length===outsideCount,'attention cannot move a Task into another Story or status');
            view('list').click();group().open=true;
            for(const item of group().querySelectorAll('.task-attention-item'))item.open=false;
            await drag(attention(${asking}).querySelector('summary'),attention(${moving}).querySelector('summary'),true);
            await wait(()=>order().join()==='${asking},${moving},${reviewing}');
            const expected=[
              {work_id:${JSON.stringify(w.id)},number:${reviewing},after:null,before:${moving}},
              {work_id:${JSON.stringify(w.id)},number:${asking},after:${reviewing},before:${moving}},
              {work_id:${JSON.stringify(w.id)},number:${moving},after:null,before:${reviewing}},
              {work_id:${JSON.stringify(w.id)},number:${reviewing},after:${asking},before:null},
              {work_id:${JSON.stringify(w.id)},number:${asking},after:null,before:${moving}}
            ];
            assert(JSON.stringify(placements.slice(start))===JSON.stringify(expected),'attention drops send one task_place with explicit after/before including null boundaries and no status or Story');
            await refreshTaskBoard();view('board').click();
            assert(order().join()==='${asking},${moving},${reviewing}'&&JSON.stringify(context())===originalContext,'attention order persists through reread and view switches without changing Task context');
            const summary=attention(${asking}).querySelector('summary');
            summary.scrollIntoView({block:'center'});await frame();
            const summaryRect=summary.getBoundingClientRect(),beforeClick=placements.length;
            pointer('pointerdown',summaryRect.left+8,summaryRect.top+8,summary);pointer('pointerup',summaryRect.left+8,summaryRect.top+8);summary.click();
            assert(attention(${asking}).open&&placements.length===beforeClick,'clicking an attention item still expands it without saving a move');
            await rpc('task_place',{work_id:${JSON.stringify(w.id)},number:${cancelled},after:null,before:${completed}});
            await refreshTaskBoard();
            const doneCards=[...col(${dragStory},'done').querySelectorAll('.task-card')];
            assert(key(${cancelled})<key(${completed})&&doneCards[0].dataset.task==='${completed}'&&doneCards.slice(1).map(card=>card.dataset.status).sort().join()==='cancelled,sent','cancelled and handed-over cards remain below done cards even with an earlier position');
            for(const mode of ['board','list']){
              view(mode).click();
              const toggle=()=>lane(${dragStory}).querySelector('.task-cancelled-toggle'),
                cancelledList=()=>lane(${dragStory}).querySelector('.task-cancelled-list');
              assert(toggle().textContent==='취소됨 2'&&toggle().getAttribute('aria-expanded')==='false'&&cancelledList().hidden,'cancelled count includes cancellation and handover, initially folded in '+mode);
              toggle().click();
              assert(!cancelledList().hidden&&cancelledList().textContent.includes('#${cancelled} 하지 않기로 한 카드 — 자동 분류로 바뀌어 하지 않기로 함'),'cancel reason expands under the counts in '+mode);
              assert(cancelledList().querySelector('[data-cancelled-task="${sent}"]').textContent==='#${sent} 다른 업무로 넘긴 카드 — ↗ 다른 업무 #${sentTo}${toward(sentTo)} 넘어감','handed-over card shows its destination in '+mode);
              cancelledList().querySelector('[data-cancelled-task="${cancelled}"]').click();
              assert($('task-dialog').open&&$('task-dialog-title').textContent.startsWith('#${cancelled} '),'cancelled row opens its card');$('task-dialog').close();
              await refreshTaskBoard();assert(!cancelledList().hidden,'cancelled disclosure stays open after refresh');
              toggle().click();assert(cancelledList().hidden,'cancelled disclosure folds again');
              const looseToggle=lane(null).querySelector('.task-cancelled-toggle');
              assert(looseToggle&&looseToggle.getAttribute('aria-expanded')==='false','loose Tasks also have a folded cancelled count');
              looseToggle.click();
              assert(lane(null).querySelector('.task-cancelled-list').textContent.includes('화면에서 하지 않기로 함'),'loose cancelled Tasks show their reasons');looseToggle.click();
              assert(!lane(${nextStory}).querySelector('.task-cancelled-toggle'),'zero cancellations have no extra count');
            }
            view('board').click();
          } finally {rpc=request;}
        })()`);
        await js(`(async()=>{${wait}
          await openWorkBoard(${JSON.stringify(w.id)});
          openTaskCard((await board()).find(task=>task.number===2));await wait(()=>$('task-dialog').open);
        })()`);
        win.webContents.focus();
        for (const type of ["mouseMove", "mouseDown", "mouseUp"])
          win.webContents.sendInputEvent({
            type,
            x: 10,
            y: 400,
            button: "left",
            clickCount: 1,
          });
        await js(`(async()=>{${wait}
          await wait(()=>!$('task-dialog').open);
        })()`);
        const handler = await js(`(async()=>{
          const {session}=await rpc('session',{agent:'claude',cwd:${JSON.stringify(dir)},work_id:${JSON.stringify(w.id)}});
          await refresh();return session.id;
        })()`);
        const by = (...args) =>
          JSON.parse(
            execFileSync(
              process.execPath,
              [
                path.resolve("dist/apps/cli/index.js"),
                path.join(dir, "work.db"),
                w.id,
                ...args,
              ],
              {
                encoding: "utf8",
                env: {
                  ...process.env,
                  ELECTRON_RUN_AS_NODE: "1",
                  JIPSA_SESSION: handler,
                },
              },
            ),
          );
        const askTask = by(
          "task",
          "add",
          "카드에서 바로 묻기",
          "--why",
          "카드를 보다가 바로 AI에게 묻는다",
          "--criteria",
          "AI에게 보낸다",
          "--status",
          "todo",
        ).number;
        by("task", "move", String(askTask), "doing");
        const askStory = by(
          "story",
          "add",
          "묻기 스토리",
          "--why",
          "스토리에서도 묻는다",
          "--criteria",
          "보낸다",
        ).number;
        by("task", "move", String(askStory), "doing");
        await js(`(async()=>{${wait}
          for(const number of [${askTask},${askStory}]){
            await openWorkBoard(${JSON.stringify(w.id)});
            const d=$('task-dialog');openTaskCard((await board()).find(task=>task.number===number));await wait(()=>d.open);
            assert(!d.querySelector('.task-reply'),'a doing card opens without a composer');
            d.querySelector('.paper-ask').click();
            const box=d.querySelector('.task-reply.ask');
            assert(box&&document.activeElement===box.querySelector('[data-reply-text]'),'the ask button opens a composer and focuses it on #'+number);
            assert(box.querySelector('.paper-conversation select')?.value===${JSON.stringify(handler)},'the composer picks the conversation that last handled #'+number);
            d.querySelector('.paper-ask').click();
            assert(d.querySelectorAll('.task-reply').length===1,'asking again does not add a second composer');
            box.querySelector('[data-reply-text]').value='관련 PR은 #44입니다';
            box.querySelector('[data-reply="question"]').click();await wait(()=>!d.open);
          }
        })()`);
        await js("rpc('stop')");
        for (const number of [askTask, askStory]) {
          const asked = cli("task", String(number));
          check(
            asked.status === "doing" &&
              asked.record.replies.at(-1).kind === "question" &&
              asked.record.replies.at(-1).text === "관련 PR은 #44입니다",
            "asking from the card records the message and keeps the status of #" +
              number,
          );
        }
        by("task", "flag", String(askTask), "범위를 정해 주세요");
        await js(`(async()=>{${wait}
          await openWorkBoard(${JSON.stringify(w.id)});
          const d=$('task-dialog');openTaskCard((await board()).find(task=>task.number===${askTask}));await wait(()=>d.open);
          d.querySelector('.paper-ask').click();
          assert(d.querySelectorAll('.task-reply').length===1&&document.activeElement===d.querySelector('.task-reply.question [data-reply-text]'),'the ask button focuses the open blocker composer instead of adding one');
          d.close();
        })()`);
        const day = (n) => {
          const at = new Date();
          at.setDate(at.getDate() + n);
          return [at.getFullYear(), at.getMonth() + 1, at.getDate()]
            .map((v) => String(v).padStart(2, "0"))
            .join("-");
        };
        const dated = Object.fromEntries(
          [
            ["late", "지난 마감", -1],
            ["soon", "모레 마감", 2],
            ["week", "닷새 뒤 마감", 5],
            ["later", "아흐레 뒤 마감", 9],
            ["dropped", "취소한 마감", -2],
          ].map(([key, title, n]) => [
            key,
            by("task", "add", title, "--criteria", "c", "--due", day(n)).number,
          ]),
        );
        by(
          "task",
          "move",
          String(dated.dropped),
          "cancelled",
          "--evidence",
          "필요 없어짐",
        );
        dated.story = by(
          "story",
          "add",
          "오늘 마감 스토리",
          "--criteria",
          "c",
        ).number;
        by("task", "note", String(dated.story), "--due", day(0));
        await js(`(async()=>{${wait}
          const n=${JSON.stringify(dated)};
          await openWorkBoard(${JSON.stringify(w.id)});await refreshDueSoon();
          const card=k=>document.querySelector('#task-columns .task-card[data-task="'+n[k]+'"]'),chip=k=>card(k).querySelector('.task-due');
          await wait(()=>card('late')?.querySelector('.task-due'));
          assert(chip('late').textContent==='D+1'&&chip('late').dataset.due==='late','an overdue card shows days past in red');
          assert(chip('soon').textContent==='D-2'&&chip('soon').dataset.due==='soon','a card due within two days is amber');
          assert(chip('week').textContent==='D-5'&&!chip('week').dataset.due&&chip('later').textContent==='D-9','a later card shows D-n without a colour');
          assert(getComputedStyle(chip('late')).color!==getComputedStyle(chip('soon')).color&&getComputedStyle(chip('soon')).color!==getComputedStyle(chip('week')).color,'overdue, soon and later chips differ in colour');
          assert(!card('dropped')?.querySelector('.task-due'),'a closed card has no due chip');
          const head=document.querySelector('.task-lane[data-story="'+n.story+'"] > .task-lane-head .task-due');
          assert(head?.textContent==='오늘'&&head.dataset.due==='soon','a Story due today shows 오늘');
          assert(!$('due-soon').hidden&&$('due-soon-count').textContent==='4','the due section counts open Tasks within seven days '+$('due-soon-count').textContent);
          localStorage.setItem('jipsa.view.duePeriod','14');await refreshDueSoon();
          assert($('due-soon-count').textContent==='5'&&$('due-soon-list').textContent.includes('D-9'),'a two week period also shows the card due in nine days '+$('due-soon-count').textContent);
          localStorage.removeItem('jipsa.view.duePeriod');await refreshDueSoon();
          const lines=[...document.querySelectorAll('#due-soon-list .decision-item')].map(b=>b.querySelector('.task-due').textContent+' · '+b.querySelector('.decision-title').textContent);
          assert(JSON.stringify(lines)===JSON.stringify(['D+1 · #'+n.late+' 지난 마감 · Agile 보드 검증','오늘 · 스토리 #'+n.story+' 오늘 마감 스토리 · Agile 보드 검증','D-2 · #'+n.soon+' 모레 마감 · Agile 보드 검증','D-5 · #'+n.week+' 닷새 뒤 마감 · Agile 보드 검증']),'due lines by date: '+JSON.stringify(lines));
          document.querySelector('#due-soon-list .decision-item').click();
          const d=$('task-dialog');await wait(()=>d.open&&d.textContent.includes('지난 마감'));
          const due=()=>d.querySelector('input[data-field="due"]');
          assert(due()?.value===${JSON.stringify(day(-1))},'the card shows its due date in 세부 항목');
          const saved=async(value)=>(await rpc('task_list',{work_id:${JSON.stringify(w.id)}})).tasks.find(t=>t.number===n.late).record.due===value;
          due().value=${JSON.stringify(day(3))};due().dispatchEvent(new Event('change'));
          await new Promise(r=>setTimeout(r,300));
          assert(await saved(${JSON.stringify(day(-1))}),'a date still being typed is not saved');
          due().dispatchEvent(new Event('blur'));
          await wait(()=>saved(${JSON.stringify(day(3))}));
          await wait(()=>due()&&!d.querySelector('.task-paper').inert);
          due().value='';due().dispatchEvent(new Event('blur'));
          await wait(()=>saved(''));
          await wait(()=>due()&&!d.querySelector('.task-paper').inert);
        })()`);
        win.webContents.focus();
        await js(
          `$('task-dialog').querySelector('input[data-field="due"]').focus()`,
        );
        for (const keyCode of ["1", "2"])
          for (const type of ["keyDown", "char", "keyUp"])
            win.webContents.sendInputEvent({ type, keyCode });
        await js(`(async()=>{${wait}
          const box=$('task-dialog').querySelector('input[data-field="due"]');
          await wait(()=>box.validity.badInput);
          window.halfTyped=box;
        })()`);
        by("task", "note", String(dated.later), "--why", "다른 곳에서 바뀜");
        await js(`(async()=>{${wait}
          await wait(async()=>(await board()).find(t=>t.number===${dated.later}).record.why==='다른 곳에서 바뀜');
          await new Promise(r=>setTimeout(r,3000));
          const d=$('task-dialog'),box=d.querySelector('input[data-field="due"]');
          assert(box===window.halfTyped&&box.validity.badInput,'a half-typed due date survives another card changing');
          d.close();
        })()`);
        await shot("due.png");
        by("task", "note", String(dated.soon), "--due", "none");
        await js(`(async()=>{${wait}
          await refreshDueSoon();await refreshTaskBoard();
          await wait(()=>$('due-soon-count').textContent==='2');
          assert(!document.querySelector('#task-columns .task-card[data-task="${dated.soon}"] .task-due'),'clearing with none removes the chip');
        })()`);
        by(
          "task",
          "note",
          String(dated.week),
          "--pr",
          "https://github.com/x/y/pull/7",
        );
        await js(`(async()=>{${wait}
          await refreshOpenPrs();await refreshTaskBoard();
          const card=()=>document.querySelector('#task-columns .task-card[data-task="${dated.week}"]');
          await wait(()=>card()?.querySelector('.pr-state')?.textContent==='Merge 전','a card with a PR and no merge commit says it is not merged');
          const lines=()=>[...document.querySelectorAll('#open-prs-list .decision-item')];
          const line=lines().find(item=>item.querySelector('.decision-title').textContent==='#${dated.week} 닷새 뒤 마감 · Agile 보드 검증');
          assert(!$('open-prs').hidden&&$('open-prs-count').textContent===String(lines().length)&&line?.title.includes('pull/7')&&line.querySelector('.pr-state').textContent==='Merge 전','the PR section lists the card as not merged, with its PR link: '+lines().map(item=>item.textContent).join(' | '));
          line.click();
          const d=$('task-dialog');await wait(()=>d.open&&d.textContent.includes('닷새 뒤 마감'));
          assert(d.querySelector('.paper-pr .pr-state')?.textContent==='Merge 전','an open PR on the card uses the same state as the summary');
          d.close();
        })()`);
        await shot("open-prs.png");
        by(
          "task",
          "note",
          String(dated.week),
          "--pr-state",
          "https://github.com/x/y/pull/7",
          "closed",
        );
        await js(`(async()=>{${wait}
          await refreshOpenPrs();await refreshTaskBoard();
          await wait(()=>![...document.querySelectorAll('#open-prs-list .decision-item')].some(item=>item.querySelector('.decision-title').textContent.startsWith('#${dated.week} ')),'a card whose only PR is closed leaves the PR section');
          await openWorkTask(${JSON.stringify(w.id)},${dated.week});
          const d=$('task-dialog');await wait(()=>d.open&&d.querySelector('.paper-pr .pr-state')?.textContent==='Closed','the card window shows the state the AI wrote for that PR');
          assert(d.querySelector('.paper-pr .pr-state').dataset.state==='closed','the PR state carries its own mark');
          d.close();
        })()`);
        by(
          "task",
          "note",
          String(dated.week),
          "--pr-state",
          "https://github.com/x/y/pull/7",
          "open",
        );
        by("task", "note", String(dated.week), "--merged", "api@abc1234");
        await js(`(async()=>{${wait}
          await refreshOpenPrs();await refreshTaskBoard();
          await wait(()=>document.querySelector('#task-columns .task-card[data-task="${dated.week}"] .pr-state')?.textContent==='Merge 됨','the card says its PR is merged');
          assert(![...document.querySelectorAll('#open-prs-list .decision-item')].some(item=>item.querySelector('.decision-title').textContent.startsWith('#${dated.week} ')),'a merge of a repository that was never in a deploy leaves the PR section');
        })()`);
        by("task", "note", String(dated.week), "--merged", "none");
        by(
          "task",
          "note",
          String(dated.late),
          "--plan",
          "안건 2. ReconnectAccount재연결",
          "같은 사용자가 다시 연결하면 거절한다",
        );
        const elsewhere = await js(`(async()=>{
          const number=(await rpc('task_add',{work_id:${JSON.stringify(other.id)},title:'다른 업무에서 하는 같은 일',criteria:'c'})).task.number;
          await rpc('task_link',{work_id:${JSON.stringify(w.id)},number:${dated.late},other_work_id:${JSON.stringify(other.id)},other_number:number,add:true});
          return number;
        })()`);
        await js(`(async()=>{${wait}
          await refreshTaskBoard();
          openTaskCard((await rpc('task_list',{work_id:${JSON.stringify(w.id)}})).tasks.find(t=>t.number===${dated.late}));
          await wait(()=>[...$('task-dialog').querySelectorAll('.paper-plan-row')].some(r=>r.textContent.includes('ReconnectAccount')));
          const planRow=[...$('task-dialog').querySelectorAll('.paper-plan-row')].find(r=>r.textContent.includes('ReconnectAccount'));
          assert(planRow.querySelector('h3').scrollWidth<=planRow.querySelector('h3').clientWidth+1&&planRow.querySelector('h3').getBoundingClientRect().right<=planRow.children[1].getBoundingClientRect().left,'a long plan heading wraps inside its column instead of running over the text');
          $('task-dialog').style.width='1200px';
          await wait(()=>localStorage.getItem('jipsa.view.cardWidth')==='1200px');
          const there=()=>$('task-dialog').querySelector('[data-linked-task="${other.id}:${elsewhere}"]');
          await wait(()=>there());
          assert(there().textContent.includes('다른 업무')&&there().textContent.includes('다른 업무에서 하는 같은 일'),'a card linked in another Work shows with its Work name');
          there().click();
          await wait(()=>$('task-dialog').open&&$('task-dialog-title').textContent.startsWith('#${elsewhere} '));
          await wait(()=>$('task-dialog').querySelector('[data-linked-task="${w.id}:${dated.late}"]'));
          $('task-dialog').close();
        })()`);
        const sentBack = JSON.parse(
          execFileSync(
            process.execPath,
            [
              path.resolve("dist/apps/cli/index.js"),
              path.join(dir, "work.db"),
              other.id,
              "task",
              "send",
              String(destination),
              w.id,
            ],
            {
              encoding: "utf8",
              env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
            },
          ),
        ).sent.number;
        await js(`(async()=>{${wait}
          await openWorkBoard(${JSON.stringify(other.id)});
          const chips=()=>[...(document.querySelector('.task-card[data-task="${destination}"]')?.querySelectorAll('.origin-chip')||[])].map(chip=>chip.textContent);
          await wait(()=>chips().length===2);
          assert(chips().filter(text=>text.startsWith('↗ ')&&text.includes('#${sentBack}')).length===1&&chips().filter(text=>text.startsWith('↙ ')&&text.includes('#${handed}')).length===1,'a received card sent on shows one chip for where it came from and one for where it went: '+chips().join(' | '));
        })()`);
        console.log(
          JSON.stringify({
            result: "pass",
            dir,
            checks: [
              "board counts, goals and Work references",
              "Ask together scopes Approvals to one Work and waits for Enter in its CLI",
              "question sends an answer with its conversation; inline cancellation stores its reason",
              "review asks the AI without changing state, requests changes with a reason, and completes with an optional note",
              "the card closes from its top-right button that stays in view and from a real click outside it; the footer has no close button",
              "any card or Story asks the AI from its own composer, sent to the conversation that last handled it, keeping its status; an open composer is focused instead of adding one",
              "text edits save only the changed field and version; conflicts redraw the latest card",
              "new Tasks, Stories and child Tasks use the paper form and save their work plan",
              "both new card forms show English labels and hints in English",
              "real child cards, Story Tasks and draggable checklists remain separate",
              "activity groups AI questions with answers and review requests with follow-up threads",
              "activity links are available only with a session",
              "handover status, automatic related cards and source/destination navigation",
              "a received card sent on shows both where it came from and where it went",
              "a card linked to a card in another Work shows on both cards and opens the other one",
              "a long plan heading wraps in its column, and the card window width the person sets is kept",
              "board/map/list filters, sorting, folds, pointer placement and locate",
              "attention groups reorder questions, reviews and notes while preserving task context",
              "cancelled cards disclose reasons and handover destinations",
              "due dates show D-n chips, gather in the due section by date, open their card and are set or cleared from the card and the CLI; a half-typed date survives another card changing",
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
