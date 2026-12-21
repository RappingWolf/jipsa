require("./hidden-windows.cjs");
const { app } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jipsa-attach-ui-"));
process.env.JIPSA_DATA_DIR = dir;
process.env.CLAUDE_CONFIG_DIR = path.join(dir, "claude");
process.env.CODEX_HOME = path.join(dir, "codex");
const ids = {
  claude: "abcdefab-1234-4567-890a-abcdefabcdef",
  codex: "bcdefabc-1234-4567-890a-abcdefabcdef",
};
const project = path.join(
  dir,
  "claude",
  "projects",
  dir.replace(/[^a-zA-Z0-9]/g, "-"),
);
fs.mkdirSync(project, { recursive: true });
fs.writeFileSync(
  path.join(project, ids.claude + ".jsonl"),
  JSON.stringify({ type: "user", cwd: dir, message: { content: "첫 질문" } }) +
    "\n" +
    JSON.stringify({ type: "custom-title", customTitle: "결제 재시도 설계" }) +
    "\n",
);
const day = path.join(dir, "codex", "sessions", "2026", "12", "19");
fs.mkdirSync(day, { recursive: true });
fs.writeFileSync(
  path.join(day, "rollout-2026-12-19-" + ids.codex + ".jsonl"),
  JSON.stringify({
    type: "session_meta",
    payload: { id: ids.codex, cwd: dir },
  }) + "\n",
);
const binary = path.join(dir, "fixture-cli");
fs.writeFileSync(
  binary,
  "#!" +
    path.resolve("node_modules/node/bin/node") +
    '\nrequire("node:fs").appendFileSync(' +
    JSON.stringify(path.join(dir, "launches")) +
    ',JSON.stringify(process.argv.slice(2))+"\\n");process.stdout.write("\\x1b[?2004hfixture ready\\r\\n");process.stdin.setRawMode(true);process.stdin.on("data",d=>require("node:fs").appendFileSync(' +
    JSON.stringify(path.join(dir, "input")) +
    ",d));\n",
  { mode: 0o700 },
);
require("../dist/packages/agents").executable = () => binary;
require("../dist/packages/agents/codex").codexHistory = async () => [];
require("../dist/packages/agents/codex").codexBridge =
  require("../dist/packages/agents/claude").claudeBridge = async () => ({
    args: [],
    close: async () => {},
  });
const timeout = setTimeout(() => app.exit(1), 170000);
app.once("browser-window-created", (_, win) => {
  win.webContents.once("did-finish-load", async () => {
    try {
      const result = await win.webContents.executeJavaScript(`(async()=>{
        const wait=async(p)=>{for(let i=0;i<900;i++){if(await p())return;await new Promise(r=>setTimeout(r,30));}throw Error('Timed out: '+$('attach-error').textContent+' '+$('alert').textContent)};
        await wait(()=>build);
        const {work}=await rpc('create_work',{title:'연결 대상 업무',brief:'첫 메시지 주입 금지',references:[]});
        const {work:other}=await rpc('create_work',{title:'옮길 업무',brief:'이동 검사',references:[]});
        chooseWork(work.id);await refresh();
        const ids=${JSON.stringify(ids)};
        $('conversation-attach').click();
        await wait(()=>$('attach-recent').querySelectorAll('button').length===2);
        {const rows=[...$('attach-recent').querySelectorAll('button')];
          if(document.getElementById('attach-agent')||document.getElementById('attach-cwd'))throw Error('the attach dialog still asks for the AI or the folder');
          const row=rows.find(b=>b.firstChild.textContent==='결제 재시도 설계');
          if(!row||!row.lastChild.textContent.startsWith('Claude · '))throw Error('the list names each conversation with its AI: '+rows.map(b=>b.textContent));
          row.click();if($('attach-provider-id').value!==ids.claude||!row.classList.contains('on'))throw Error('picking a conversation fills its ID');}
        $('attach-dialog').close();
        for(const agent of ['claude','codex']){const provider=ids[agent];
          $('conversation-attach').click();
          if(!$('attach-dialog').open||$('attach-work').textContent!==work.title)throw Error('Wrong target Work');
          $('attach-provider-id').value='invalid';
          $('attach-form').requestSubmit();await wait(()=>!attachingSession);
          if($('attach-error').hidden||!$('attach-dialog').open||$('attach-provider-id').value!=='invalid')throw Error('Error loses input');
          if(getComputedStyle($('attach-error')).color===getComputedStyle($('attach-dialog').querySelector('p.muted')).color)throw Error('the error looks like the hint above it');
          {const box=$('attach-dialog');box.style.maxHeight='320px';const save=$('attach-save').getBoundingClientRect(),edge=box.getBoundingClientRect();box.style.maxHeight='';
          if(save.bottom>edge.bottom||save.top<edge.top)throw Error('in a short window the link button stays in view: '+[save.top,save.bottom,edge.top,edge.bottom].map(Math.round));}
          $('attach-provider-id').value=provider;$('attach-links').value='PROJ-1234';$('attach-form').requestSubmit();await wait(()=>!attachingSession);
          if(!$('attach-dialog').open||(await rpc('list')).sessions.some(s=>s.agent===agent))throw Error('A wrong link still attached the conversation');
          $('attach-provider-id').value=provider;$('attach-links').value=' https://example.test/spec \\n\\nhttps://example.test/'+agent;$('attach-form').requestSubmit();await wait(()=>!attachingSession);
          if($('attach-dialog').open)throw Error($('attach-error').textContent);
          if(!$('alert').textContent.includes(t('대화를 연결했습니다')))throw Error('linking says it is done: '+$('alert').textContent);
          const session=listing.sessions.find(s=>s.agent===agent);
          if(agent==='claude'&&session.title!=='결제 재시도 설계')throw Error('a linked conversation keeps the name shown in the list: '+session.title);
          {const until=Date.now()+9000;while(!$('alert').hidden&&Date.now()<until)await new Promise(r=>setTimeout(r,200));if(!$('alert').hidden)throw Error('the linked notice goes away by itself');}
          if(selected!==session.id||session.initial_prompt!==null||session.launched_at!==null||session.runtime==='running')throw Error('Import launched or injected prompt');
          if($('resume').textContent!==t('기존 세션 재개'))throw Error('Not offered resume');
          $('conversation-attach').click();$('attach-provider-id').value=provider;$('attach-form').requestSubmit();await wait(()=>!attachingSession);
          if(listing.sessions.filter(s=>s.agent===agent).length!==1)throw Error('Duplicate');
          await launch();
          await wait(()=>listing.sessions.find(s=>s.id===session.id).runtime==='running');
          await wait(()=>{const b=terminalSessions.get(session.id).term.buffer.active;return Array.from({length:b.length},(_,i)=>b.getLine(i).translateToString()).join(' ').includes('fixture ready')});
          await rpc('stop',{session:session.id});await refresh();
        }
        {const refs=JSON.parse((await rpc('list')).works.find(w=>w.id===work.id).references_json).map(r=>r.kind+' '+r.value).join('|');
          if(refs!=='link https://example.test/spec|link https://example.test/claude|link https://example.test/codex')throw Error('Links typed when attaching are not kept on the Work once each: '+refs);
          $('conversation-attach').click();if($('attach-links').value||$('attach-file-list').children.length)throw Error('The attach dialog keeps old references');$('attach-dialog').close();}
        chooseWork(other.id);$('conversation-attach').click();$('attach-provider-id').value=ids.codex;
        const confirmOriginal=window.confirm;let confirmations=0;window.confirm=()=>{confirmations++;return false};
        $('attach-form').requestSubmit();await wait(()=>!attachingSession);
        if(!$('attach-dialog').open||(await rpc('list')).sessions.find(s=>s.agent==='codex').work_id!==work.id)throw Error('Move cancel failed');
        window.confirm=()=>{confirmations++;return true};$('attach-form').requestSubmit();await wait(()=>!attachingSession);window.confirm=confirmOriginal;
        if(confirmations!==2||listing.sessions.find(s=>s.agent==='codex').work_id!==other.id)throw Error('Move failed');
        const moved=listing.sessions.find(s=>s.agent==='codex').id;
        await selectSession(moved);await launch();
        await wait(()=>$('attachment-status').textContent.includes('Enter'));
        return {importBoth:true,noInitialPrompt:true,noAutoLaunch:true,resume:true,deduplicated:true,moveCancelAndConfirm:true,inputPreserved:true,movedGuide:true,moved};
      })()`);
      const calls = fs
        .readFileSync(path.join(dir, "launches"), "utf8")
        .trim()
        .split("\n")
        .map(JSON.parse);
      assert.deepEqual(calls, [
        ["--resume", ids.claude],
        ["resume", ids.codex, "--no-alt-screen"],
        ["resume", ids.codex, "--no-alt-screen"],
      ]);
      for (let i = 0; i < 100 && !fs.existsSync(path.join(dir, "input")); i++)
        await new Promise((resolve) => setTimeout(resolve, 30));
      await new Promise((resolve) => setTimeout(resolve, 100));
      await win.webContents.executeJavaScript(
        "rpc('stop',{session:" + JSON.stringify(result.moved) + "})",
      );
      delete result.moved;
      const input = fs.readFileSync(path.join(dir, "input"), "utf8");
      assert.ok(
        input.startsWith("\x1b[200~") &&
          input.includes("옮길 업무") &&
          input.includes("jipsa guide") &&
          !input.includes("\r"),
      );
      await win.webContents.executeJavaScript(
        "$('conversation-attach').click()",
      );
      win.webContents.focus();
      await win.webContents.insertText(" " + ids.codex + " ");
      await win.webContents.executeJavaScript(`(async()=>{
        $('attach-form').requestSubmit();
        for(let i=0;i<900&&($('attach-dialog').open&&$('attach-error').hidden);i++)await new Promise(r=>setTimeout(r,30));
        if($('attach-dialog').open)throw Error('an ID pasted with spaces around it was refused: '+$('attach-provider-id').value.length+' characters kept, '+$('attach-error').textContent);
      })()`);
      for (const width of [1200, 700]) {
        win.setSize(width, 800);
        await win.webContents.executeJavaScript(
          `$('conversation-attach').click();if(document.documentElement.scrollWidth>innerWidth||$('attach-dialog').getBoundingClientRect().right>innerWidth)throw Error('overflow');$('attach-cancel').click()`,
        );
      }
      console.log(
        JSON.stringify({
          ...result,
          exactResumeArguments: true,
          wideAndNarrow: true,
          pastedWithSpaces: true,
          dir,
        }),
      );
      clearTimeout(timeout);
      app.exit(0);
    } catch (e) {
      console.error(e);
      clearTimeout(timeout);
      app.exit(1);
    }
  });
});
require("../dist/apps/desktop/main");
