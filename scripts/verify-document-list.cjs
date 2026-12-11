require("./hidden-windows.cjs");
const { app, shell } = require("electron");
const { execFileSync } = require("node:child_process");
const revealed = [];
shell.showItemInFolder = (file) => revealed.push(file);
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jipsa-document-list-ui-"));
process.env.JIPSA_DATA_DIR = dir;
fs.writeFileSync(path.join(dir, "language.json"), '"ko"');
const timer = setTimeout(() => {
  console.error("document list UI timeout", dir);
  app.exit(1);
}, 170000);
(async () => {
  const { SqliteRepository } = require("../dist/packages/persistence");
  const {
    Workspace,
    WorkDocuments,
    WorkTasks,
    DocumentStatus,
  } = require("../dist/packages/application");
  const repo = new SqliteRepository(path.join(dir, "work.db")),
    docs = new WorkDocuments(repo),
    tasks = new WorkTasks(repo),
    progress = new DocumentStatus(repo);
  const { work } = await new Workspace(repo).dispatch("create_work", {
    title: "고객 문의 자동 분류",
    brief: "격리된 문서 목록 검증",
    references: [],
  });
  const { work: other } = await new Workspace(repo).dispatch("create_work", {
    title: "다른 업무",
    brief: "보낸 문서를 받는 업무",
    references: [],
  });
  const save = (kind, name, text, folder = "", purpose = "") => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, text);
    const doc = docs.register(work.id, kind, file, [], "", purpose);
    if (folder) docs.moveToFolder(work.id, doc.document_id, folder);
    return doc;
  };
  const accuracy = save(
    "report",
    "정확도 측정 결과.md",
    "# 정확도 측정 결과\n\n표본 200건 중 186건이 맞았습니다.",
    "참고 자료",
    "표본 200건으로 잰 정확도와 틀린 유형",
  );
  save(
    "report",
    "주간 보고.html",
    "<!doctype html><title>주간 보고</title><h1>주간 보고 · 1주차</h1>",
    "참고 자료",
    "주마다 진행을 한 장으로 보고",
  );
  const weekly = save(
    "report",
    "주간 보고.html",
    '<!doctype html><title>주간 보고</title><h1>주간 보고 · 2주차</h1><style>h1{color:red}</style><p>표본을 다시 뽑았습니다.</p><a href="jipsa://doc/' +
      accuracy.document_id +
      '">↗</a><script>const 주차=2</script>',
  );
  const goal = save(
    "goal",
    "목표.md",
    "# 목표\n\n- 정확도 · 표본 200건에서 사람의 분류와 90% 이상 일치합니다.\n",
  );
  const plan = save(
    "plan",
    "분류 기획.md",
    "# 분류 기획\n\n문의를 다섯 갈래로 나눕니다.",
    "",
    "문의 분류를 왜, 무엇을 하는지 정리",
  );
  const retired = save(
    "plan",
    "예전 분류표 메모.md",
    "# 예전 분류표\n\n엑셀 열 이름",
    "",
    "엑셀 분류표 열 이름 메모",
  );
  for (let i = 1; i <= 6; i++)
    save(
      "review",
      "회의 메모 " + i + ".md",
      "# 회의 메모 " + i + "\n\n결정 사항 없음",
      "회의록",
      "주간 회의에서 나온 이야기",
    );
  progress.record(
    work.id,
    retired.document_id,
    1,
    "obsolete",
    "분류 기획으로 대체",
    0,
    "user",
  );
  progress.record(
    work.id,
    accuracy.document_id,
    1,
    "ready",
    "표본 확인",
    0,
    "user",
  );
  progress.record(work.id, goal.document_id, 1, "adopted", "", 0, "user");
  tasks.add(work.id, { title: "문의 유형 자동 분류", kind: "story" });
  tasks.add(work.id, { title: "분류 정확도 측정", story: 1 });
  tasks.add(work.id, { title: "응답 초안 만들기", story: 1 });
  tasks.note(work.id, 2, { docs: [accuracy.document_id] });
  tasks.note(work.id, 3, { docs: [plan.document_id] });
  docs.saveNote(work.id, plan.document_id, 1, "범위를 줄여 주세요");
  repo.close();
  const id = (doc) => JSON.stringify(doc.document_id);
  const prelude = `
    const wait=async(test,label)=>{for(let i=0;i<1200;i++){if(await test())return;await new Promise(r=>setTimeout(r,25));}throw Error('timed out: '+label+' '+$('alert').textContent)};
    const assert=(ok,label)=>{if(!ok)throw Error(label)};
    const stamp=/^\\d{4}\\.\\d{2}\\.\\d{2} \\d{2}:\\d{2}$/;
    const picks=()=>[...document.querySelectorAll('#document-picks .document-pick')];
    const pick=(name)=>picks().find(p=>p.querySelector('.document-pick-name').textContent===name);
    const folder=(name)=>[...document.querySelectorAll('#document-picks .document-pick-folder')].find(h=>h.querySelector('.folder-name').textContent===name);
    const choose=(id,value)=>{$(id).value=value;$(id).dispatchEvent(new Event('change'))};
    const search=(text)=>{$('document-search').value=text;$('document-search').dispatchEvent(new Event('input'))};
    const results=()=>document.querySelector('#document-picks .document-results-head')?.firstChild.textContent;
    const middle=(el)=>{const r=el.getBoundingClientRect();return r.top+r.height/2};
    const left=(el)=>el.getBoundingClientRect().left;
    const facts=(item)=>[...item.querySelectorAll('.document-pick-facts > span')].map(s=>s.textContent);
    const heading=document.querySelector('#documents-pane .document-heading'),actions=heading.querySelector('.document-actions');
    const tools=()=>[...actions.children].filter(el=>getComputedStyle(el).display!=='none').map(el=>el.id||el.textContent.trim());
  `;
  app.once("browser-window-created", (_, win) => {
    const js = (code) =>
      win.webContents.executeJavaScript(`(async()=>{${prelude}${code}})()`);
    const shoot = async (name) => {
      for (const width of [1200, 700]) {
        win.setSize(width, 850);
        await win.webContents.executeJavaScript(
          "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))",
        );
        await js(
          "if(document.documentElement.scrollWidth>innerWidth||$('documents-pane').scrollWidth>$('documents-pane').clientWidth)throw Error('horizontal overflow at '+innerWidth)",
        );
        fs.writeFileSync(
          path.join(dir, name + "-" + width + ".png"),
          (await win.webContents.capturePage()).toPNG(),
        );
      }
      win.setSize(1200, 850);
    };
    win.webContents.on("did-finish-load", async () => {
      try {
        if (
          await win.webContents.executeJavaScript(
            "window.jipsa.language!=='ko'",
          )
        ) {
          await win.webContents.executeJavaScript(
            "window.jipsa.setLanguage('ko')",
          );
          win.webContents.reload();
          return;
        }
        await js(`
          await wait(()=>build&&listing.works?.length&&!refreshPromise,'bootstrap');
          chooseWork(${JSON.stringify(work.id)});collapsedWorks.delete(${JSON.stringify(work.id)});draw();await refreshDocuments();
          document.querySelector('#documents-pane button[data-side="documents"]').click();
          await wait(()=>getComputedStyle($('documents-pane')).display!=='none'&&picks().length,'document list');
          assert(getComputedStyle(heading).display==='none','no document line above the list');
          assert($('document-list-head').querySelector('h2').firstChild.textContent==='업무 문서'&&$('document-count').textContent==='10','head with the number of documents in use');
          assert($('document-work-name').textContent==='고객 문의 자동 분류','Work name under the head');
          assert($('document-search').placeholder==='문서·Task·스토리 검색'&&$('document-search-help').textContent==='이름 · 목적 · 본문 · 연결된 Task와 스토리','search box and what it looks at');
          assert($('document-filter-kind').options[0].textContent==='종류'&&$('document-filter-status').options[0].textContent==='상태','kind and status filters');
          assert([$('document-filter-kind'),$('document-filter-status')].every(el=>Math.abs(middle(el)-middle($('document-search')))<2),'search and filters on one row');
          const groups=[...document.querySelectorAll('#document-picks .document-pick-folder')].map(h=>h.querySelector('.folder-name').textContent+' '+h.querySelector('.folder-count').textContent);
          assert(groups.length===3&&groups.includes('참고 자료 2')&&groups.includes('회의록 6')&&groups[2]==='폴더 밖 2','folders and the outside group with counts: '+groups);
          const weekly=pick('주간 보고.html');
          assert(weekly.querySelector('.document-pick-purpose').textContent==='주마다 진행을 한 장으로 보고'&&Math.abs(left(weekly.querySelector('.document-pick-purpose'))-left(weekly.querySelector('.document-pick-name')))<1,'purpose under the name');
          assert(JSON.stringify(facts(weekly))==='["결과 보고서","· 상태 미기록","· v2"]'&&stamp.test(weekly.querySelector('.document-pick-meta time').textContent),'kind, status, version and saved time: '+facts(weekly));
          assert(getComputedStyle(weekly,'::before').width==='16px','document icon');
          assert(pick('목표.md').querySelector('.document-pick-purpose').textContent==='목적 미기록','missing purpose');
          assert(!pick('예전 분류표 메모.md'),'retired document hidden');
          folder('회의록').click();
          await wait(()=>folder('회의록').getAttribute('aria-expanded')==='false'&&!pick('회의 메모 1.md'),'folder folds');
          await refreshDocuments();
          assert(folder('회의록').getAttribute('aria-expanded')==='false'&&folder('회의록').querySelector('.folder-count').textContent==='6','folder stays folded with its count');
          folder('회의록').click();
          await wait(()=>pick('회의 메모 1.md'),'folder opens');
          choose('document-filter-status','obsolete');
          await wait(()=>picks().length===1&&pick('예전 분류표 메모.md'),'status filter shows a retired document');
          choose('document-filter-status','');choose('document-filter-kind','plan');
          await wait(()=>picks().length===1&&pick('분류 기획.md'),'kind filter');
          choose('document-filter-kind','');
          await wait(()=>picks().length===10,'filters cleared');
        `);
        await shoot("list");
        await js(`
          search('정확도');
          await wait(()=>results()==='검색 결과 2','two results');
          const head=document.querySelector('#document-picks .document-results-head');
          assert(head.lastChild.textContent==='이름·본문·연결 정보'&&Math.abs(middle(head.firstChild)-middle(head.lastChild))<3,'what the search looks at, on the right');
          assert($('document-work-name').hidden&&$('document-search-help').hidden&&!$('document-list-head').hidden,'search keeps the head and hides the Work name and hint');
          const [named,body]=document.querySelectorAll('#document-picks .document-pick.found');
          assert(named.querySelector('.document-pick-name').textContent==='정확도 측정 결과.md'&&body.querySelector('.document-pick-name').textContent==='목표.md','results in list order');
          assert(named.querySelector('.document-pick-name mark').textContent==='정확도'&&named.querySelector('.document-pick-purpose mark').textContent==='정확도','name and purpose matches highlighted');
          const version=named.querySelector('.document-pick-top .document-pick-version'),time=named.querySelector('.document-pick-meta time'),card=named.getBoundingClientRect();
          assert(JSON.stringify(facts(named))==='["결과 보고서","·","작성 완료"]'&&stamp.test(time.textContent)&&version.textContent==='v1','kind and status with the saved time, version beside the name: '+facts(named));
          assert(Math.abs(middle(version)-middle(named.querySelector('.document-pick-name')))<4&&card.right-version.getBoundingClientRect().right<20&&card.right-time.getBoundingClientRect().right<20,'version and saved time at the right of the card');
          assert(left(named.querySelector('.document-pick-purpose'))<left(named.querySelector('.document-pick-name'))-10,'lines under the name start under the icon');
          assert(named.querySelector('.document-pick-place').textContent==='고객 문의 자동 분류 / 참고 자료'&&named.querySelector('.document-pick-why').textContent==='이름·목적 일치','folder path and why it was found');
          assert(named.querySelector('.document-pick-link').textContent==='Task #2 분류 정확도 측정에 연결'&&named.querySelector('.document-pick-link mark').textContent==='정확도'&&named.querySelector('.document-pick-story').textContent==='스토리 #1 문의 유형 자동 분류','linked Task and its Story');
          assert(body.querySelector('.document-pick-why').textContent==='본문 일치'&&body.querySelector('.document-pick-line').textContent==='정확도 · 표본 200건에서 사람의 분류와 90% 이상 일치합니다.'&&body.querySelector('.document-pick-line mark').textContent==='정확도','matching sentence from the body');
          assert(body.querySelector('.document-pick-place').textContent==='고객 문의 자동 분류 / 폴더 밖'&&body.querySelector('.document-pick-purpose').textContent==='목적 미기록'&&!body.querySelector('.document-pick-link'),'outside-folder path without links');
        `);
        await shoot("search");
        await js(`
          search('2주차');
          await wait(()=>results()==='검색 결과 1','HTML body search');
          const html=document.querySelector('#document-picks .document-pick.found');
          assert(html.querySelector('.document-pick-name').textContent==='주간 보고.html'&&html.querySelector('.document-pick-line').textContent==='주간 보고 · 2주차','HTML body read as text: '+html.querySelector('.document-pick-line').textContent);
          search('color');
          await wait(()=>results()==='검색 결과 0','HTML style and script are not body text');
          search('응답 초안');
          await wait(()=>results()==='검색 결과 1','linked Task search');
          const linked=document.querySelector('#document-picks .document-pick.found');
          assert(linked.querySelector('.document-pick-name').textContent==='분류 기획.md'&&linked.querySelector('.document-pick-why').textContent==='연결 정보 일치'&&linked.querySelector('.document-pick-link').textContent==='Task #3 응답 초안 만들기에 연결','found through a linked Task');
          search('정확도');
          await wait(()=>results()==='검색 결과 2','search again');
          document.querySelectorAll('#document-picks .document-pick.found')[1].click();
          await wait(()=>selectedDocument?.document_id===${id(goal)}&&$('document-content').textContent.includes('90%'),'open a result');
          assert($('document-send').hidden,'a goal document offers no sending to another Work');
          $('document-back').click();
          await wait(()=>getComputedStyle($('document-empty')).display!=='none'&&results()==='검색 결과 2','back to the same results');
          assert($('document-search').value==='정확도'&&!selectedDocument&&$('document-split').dataset.view==='both','search kept after going back');
          search('');
          await wait(()=>picks().length===10,'list again');
        `);
        await js(`
          pick('분류 기획.md').click();
          await wait(()=>selectedDocument?.document_id===${id(plan)}&&$('document-tags').querySelector('input'),'tag editor in the document header');
          const input=$('document-tags').querySelector('input'),link=$('document-refs').querySelector('.document-ref-add');
          input.focus();input.value='쓰는 중';
          link.open=true;link.querySelector('input').value='https://example.test/draft';
          await new Promise(r=>setTimeout(r,3200));
          assert(input.isConnected&&document.activeElement===input&&input.value==='쓰는 중','a tag being typed stays through the periodic refresh');
          assert(link.isConnected&&link.open&&link.querySelector('input').value==='https://example.test/draft','a related link being typed stays through the periodic refresh');
          link.querySelector('input').value='';link.open=false;
          input.value='#기획 검토';input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));
          await wait(()=>$('document-tags').querySelector('.tag-chip')?.firstChild.textContent==='#기획 검토','tag added from the header');
          assert(document.querySelector('.document-row[data-document=${id(plan)}] .tag-chip')?.textContent==='#기획 검토','tag chip in the side list');
          $('document-back').click();
          await wait(()=>pick('분류 기획.md')?.querySelector('.tag-chip')?.textContent==='#기획 검토','tag chip on the list card');
          pick('분류 기획.md').querySelector('.tag-chip').click();
          await wait(()=>results()==='검색 결과 1'&&$('document-search').value==='#기획 검토','clicking a tag searches by it');
          assert(document.querySelector('#document-picks .document-pick.found .document-pick-why').textContent==='태그 일치','found by its tag');
          search('');
          await wait(()=>picks().length===10,'list after the tag search');
          pick('분류 기획.md').click();
          await wait(()=>$('document-tags').querySelector('.tag-remove'),'tag in the header again');
          $('document-tags').querySelector('.tag-remove').click();
          await wait(()=>!$('document-tags').querySelector('.tag-chip')&&!document.querySelector('.document-row .tag-chip'),'tag removed');
          $('document-back').click();
          await wait(()=>picks().length===10,'back to the list');
        `);
        await js(`
          const row=()=>document.querySelector('.document-row[data-document=${id(plan)}]');
          const rows=()=>[...document.querySelectorAll('#work-document-list > .document-row, #work-document-list .document-folder-items > .document-row')];
          const all=rows().length;
          {const folder=document.querySelector('#work-document-list .document-folder-row'),inside=document.querySelector('#work-document-list .document-folder-items'),plain=rows().find(r=>!r.querySelector('.document-favorite.on')&&!r.querySelector('.state-badge:is(.ready,.done,.adopted,.review,.active,.paused)')),marked=rows().find(r=>r.querySelector('.state-badge:is(.ready,.done,.adopted,.review,.active,.paused)'));
            const tall=n=>Math.round(n.getBoundingClientRect().height),seen=n=>getComputedStyle(n).visibility==='visible';
            assert(folder&&inside&&plain&&marked,'the list has a folder, a document with no status and one with a status');
            assert(tall(folder)===tall(inside.querySelector('.document-row'))&&tall(folder)===28,'a folder line and a document line are the same height: '+tall(folder)+' '+tall(inside.querySelector('.document-row')));
            assert(getComputedStyle(inside).borderLeftWidth==='0px','documents in a folder are set in, with no line down their left');
            assert(getComputedStyle(folder.querySelector('.folder-item')).fontWeight==='500'&&getComputedStyle(plain.querySelector('.item')).fontWeight==='400'&&getComputedStyle(plain.querySelector('.item')).fontSize==='13px','names are thin and one size up');
            assert(!seen(plain.querySelector('.document-favorite'))&&!seen(plain.querySelector('.state-badge'))&&seen(marked.querySelector('.state-badge')),'an empty star and "no status" stay out of sight; a recorded status shows');
            plain.classList.add('hover');
            assert(seen(plain.querySelector('.document-favorite'))&&seen(plain.querySelector('.state-badge')),'they show on the line the pointer is on');
            plain.classList.remove('hover');}
          row().querySelector('.document-favorite').click();
          await wait(()=>row()?.querySelector('.document-favorite.on')?.textContent==='★'&&getComputedStyle(row().querySelector('.document-favorite')).visibility==='visible','star turns on and stays in view');
          const filter=document.querySelector('.document-kind-filter');
          assert(filter.options[1].value==='favorite'&&filter.options[1].text==='★ 즐겨찾기 · 1','favorites first in the filter: '+filter.options[1].text);
          filter.value='favorite';filter.dispatchEvent(new Event('change'));
          await wait(()=>rows().length===1&&rows()[0].dataset.document===${id(plan)},'only favorites shown');
          row().querySelector('.document-favorite').click();
          await wait(()=>rows().length===all&&![...document.querySelector('.document-kind-filter')?.options??[]].some(o=>o.value==='favorite'),'unstarring the last favorite shows every document again');
          const chosen=()=>document.querySelector('.document-kind-filter');
          assert(chosen().options[1].value==='adopted'&&chosen().options[1].text==='✓ 채택됨 · 1','the filter offers the adopted documents: '+chosen().options[1].text);
          chosen().value='adopted';chosen().dispatchEvent(new Event('change'));
          await wait(()=>rows().length===1&&rows()[0].dataset.document===${id(goal)},'only adopted documents shown');
          chosen().value='';chosen().dispatchEvent(new Event('change'));
          await wait(()=>rows().length===all,'every document is back');
        `);
        win.setSize(1200, 600);
        await js(`
          await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          const pane=$('documents-pane');
          pane.scrollTop=pane.scrollHeight;
          const kept=pane.scrollTop;
          assert(kept>0,'list scrolls');
          pick('분류 기획.md').click();
          await wait(()=>selectedDocument?.document_id===${id(plan)}&&$('document-content').textContent.includes('다섯 갈래'),'open from the list');
          assert(pane.scrollTop===0,'a document opens at its top');
          assert($('document-back').textContent==='목록으로'&&getComputedStyle($('document-back'),'::before').width==='16px'&&$('documents-title').textContent==='분류 기획.md','back arrow, back and title');
          assert(getComputedStyle(heading).borderBottomWidth==='0px','no line under the two lines');
          assert([$('documents-title'),actions].every(el=>Math.abs(middle(el)-middle($('document-back')))<4),'back, title and tools on the first line');
          await wait(()=>$('document-notes-toggle'),'request tools');
          assert(JSON.stringify(tools())==='["document-note-tools","document-favorite","document-link","⋯"]'&&[...document.querySelector('#documents-pane .side-tools').children].map(el=>el.id).join()==='document-window,document-expand,document-close','a Markdown document has requests and more, and new window, enlarge and fold sit on the top line: '+tools());
          const listed=()=>document.querySelector('.document-row[data-document=${id(plan)}] .document-favorite');
          assert($('document-favorite').textContent==='☆'&&$('document-favorite').getAttribute('aria-pressed')==='false','the open document shows it is not a favorite');
          $('document-favorite').click();
          await wait(()=>$('document-favorite').textContent==='★'&&$('document-favorite').getAttribute('aria-pressed')==='true','the star in the open document turns on');
          $('document-back').click();
          await wait(()=>listed()?.textContent==='★','the list shows the star set in the open document');
          pick('분류 기획.md').click();
          await wait(()=>selectedDocument?.document_id===${id(plan)}&&$('document-favorite').textContent==='★','the open document shows the star again');
          $('document-favorite').click();
          await wait(()=>$('document-favorite').textContent==='☆','the star in the open document turns off');
          $('document-reveal').click();
          try{
          const rendered=renderDocumentMarkdown('보기 [결정](https://example.test/a) 그리고 jipsa://doc/abc-1 참고');
          const anchors=[...rendered.querySelectorAll('a.document-link')].map(a=>a.textContent+'='+a.getAttribute('href'));
          assert(JSON.stringify(anchors)==='["결정=https://example.test/a","jipsa://doc/abc-1=jipsa://doc/abc-1"]','links in a Markdown document are links: '+JSON.stringify(anchors));
          const bold=renderDocumentMarkdown('**굵은 [링크](https://example.test/b) 와 \`코드\`** 그리고 jipsa://doc/abc-1를 보세요 <b>그대로</b>').querySelector('p');
          assert(bold.querySelector('strong a.document-link')?.getAttribute('href')==='https://example.test/b'&&bold.querySelector('strong code')?.textContent==='코드'&&bold.querySelector('strong').textContent==='굵은 링크 와 코드'&&!bold.querySelector('b')&&bold.textContent.includes('<b>그대로</b>'),'a link and code inside bold text are drawn, and HTML stays as written: '+bold.innerHTML);
          assert([...bold.querySelectorAll(':scope > a.document-link')].map(a=>a.textContent).join()==='jipsa://doc/abc-1'&&bold.textContent.includes('jipsa://doc/abc-1를 보세요'),'a jipsa link ends at its ID, before a Korean particle: '+bold.innerHTML);
          const refs=$('document-refs');
          refs.querySelector('.document-ref-add summary').click();
          const choose=refs.querySelector('.document-ref-add select');
          choose.value=[...choose.options].find(o=>o.textContent==='주간 보고.html').value;choose.dispatchEvent(new Event('change'));
          await wait(()=>$('document-refs').querySelector('.document-ref button')?.textContent==='주간 보고.html','a related document shows in the document header');
          assert(![...$('document-refs').querySelectorAll('.document-ref-add option')].some(o=>o.textContent==='주간 보고.html'),'a document already attached is not offered again');
          const attached=(await rpc('document_list',{work_id:${JSON.stringify(work.id)}})).documents.find(d=>d.document_id===${id(plan)}).refs;
          assert((await rpc('document_refs',{work_id:${JSON.stringify(work.id)},document_id:${id(plan)},refs:[...attached,...attached]})).refs.length===1,'attaching the same document again changes nothing');
          const settle=()=>new Promise(r=>setTimeout(r,800));
          const press=key=>document.body.dispatchEvent(new KeyboardEvent('keydown',/Mac/.test(navigator.platform)?{key,metaKey:true,bubbles:true,cancelable:true}:{key:key==='['?'ArrowLeft':'ArrowRight',altKey:true,bubbles:true,cancelable:true}));
          await settle();
          $('document-refs').querySelector('.document-ref button').click();
          await wait(()=>$('documents-title').textContent==='주간 보고.html','a related document opens from the header');
          await settle();
          press('[');
          await wait(()=>selectedDocument?.document_id===${id(plan)},'back goes to the plan');
          press(']');
          await wait(()=>$('documents-title').textContent==='주간 보고.html','forward goes to the related document again');
          press('[');
          await wait(()=>selectedDocument?.document_id===${id(plan)},'back again');
          $('document-refs').querySelector('.document-ref-remove').click();
          await wait(()=>!$('document-refs').querySelector('.document-ref'),'a related document can be removed');
          $('document-refs').querySelector('.document-ref-add summary').click();
          $('document-refs').querySelector('.document-ref-add input').value='jipsa://task/3';
          [...$('document-refs').querySelectorAll('.document-ref-add button')].at(-1).click();
          await wait(()=>$('document-refs').querySelector('.document-ref')?.title==='jipsa://task/3','a card link attaches as a related link');
          $('document-refs').querySelector('.document-ref button').click();
          await wait(()=>$('task-dialog').open&&$('task-dialog').dataset.card===JSON.stringify([${JSON.stringify(work.id)},3]),'a related card link without a Work opens the card of the Work the document belongs to');
          assert($('alert').hidden,'no error from the related link: '+$('alert').textContent);
          $('task-dialog').close();
          $('document-refs').querySelector('.document-ref-remove').click();
          await wait(()=>!$('document-refs').querySelector('.document-ref'),'the related link is removed');
          }catch(e){throw Error('refs step: '+(e&&e.message||e));}
          const second=[$('document-kind-label'),$('document-versions'),$('document-status'),$('document-meta')];
          assert(second.every(el=>Math.abs(middle(el)-middle(second[0]))<4)&&middle(second[0])>$('document-back').getBoundingClientRect().bottom,'kind, version, status and time on the second line');
          assert($('document-kind-label').textContent==='기획서'&&$('document-versions').value==='1'&&document.querySelector('#document-status button').textContent==='상태 미기록'&&stamp.test($('document-meta').textContent),'second line values');
          assert(heading.getBoundingClientRect().right-$('document-meta').getBoundingClientRect().right<20,'saved time at the right');
          const more=[...actions.children].find(el=>el.textContent.trim()==='⋯'),menu=actions.querySelector('.navigation-menu');
          more.click();
          assert(menu.matches(':popover-open')&&menu.contains($('document-compare'))&&![$('document-notes-toggle'),$('document-note-add')].some(el=>menu.contains(el)),'changes under more, change requests outside it');
          const toggle=$('document-notes-toggle');
          assert(toggle.getClientRects().length&&Math.abs(middle(toggle)-middle($('document-back')))<4&&toggle.textContent.startsWith('수정 요청'),'change requests shown on the first line');
          assert($('document-bases').textContent==='기준: 기록 없음','basis under more');
          menu.hidePopover();
          $('document-notes-toggle').click();
          assert($('document-notes-toggle').getAttribute('aria-expanded')==='true'&&$('document-notes').firstElementChild===$('document-note-add'),'the open list starts with a new request button');
          await wait(()=>!$('document-notes').hidden&&$('document-notes').querySelector('.document-note small'),'requests shown');
          assert(stamp.test($('document-notes').querySelector('.document-note small').textContent),'request time format');
          $('document-back').click();
          await wait(()=>getComputedStyle($('document-empty')).display!=='none','back to the list');
          assert(!selectedDocument&&$('document-split').dataset.view==='both'&&!$('work-document-list').querySelector('.selected'),'back closes the document and keeps the list beside the conversation');
          assert(Math.abs(pane.scrollTop-kept)<2,'list at the same scroll position: '+pane.scrollTop+' / '+kept);
        `);
        win.setSize(1200, 850);
        await js(`
          await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          pick('정확도 측정 결과.md').click();
          await wait(()=>selectedDocument?.document_id===${id(accuracy)}&&!$('document-status').hidden,'status loaded');
          const status=document.querySelector('#document-status button');
          assert(status.textContent==='작성 완료'&&/^사용자 · \\d{4}\\.\\d{2}\\.\\d{2} \\d{2}:\\d{2}\\n표본 확인$/.test(status.title),'status with who and when: '+status.title);
          status.click();
          const dialog=document.querySelector('.document-status-dialog');
          assert(/사용자 · \\d{4}\\.\\d{2}\\.\\d{2} \\d{2}:\\d{2}/.test(dialog.textContent)&&!/오전|오후|AM|PM/.test(dialog.textContent),'status editor time format');
          const closed=new Promise(r=>dialog.addEventListener('close',r,{once:true}));
          dialog.querySelector('button[type=button]').click();await closed;
          assert(!/오전|오후|AM|PM/.test($('documents-pane').textContent),'one time format in the pane');
          $('document-back').click();
          pick('주간 보고.html').click();
          await wait(()=>selectedDocument?.document_id===${id(weekly)}&&$('document-content').querySelector('.document-html iframe'),'HTML document');
          await wait(()=>JSON.stringify(tools())==='["document-note-tools","document-favorite","document-link","document-open","⋯"]'&&$('document-content').querySelector('.document-html').querySelectorAll('iframe').length===1,'an HTML document opens in the browser from the first line: '+tools());
          assert(getComputedStyle($('document-content').querySelector('iframe')).borderTopWidth==='0px','HTML page without a frame');
        `);
        await shoot("top-line");
        await js(`await new Promise(r=>setTimeout(r,800));`);
        await win.webContents.mainFrame.frames
          .find((frame) => frame.url.startsWith("jipsa-doc://"))
          .executeJavaScript("document.querySelector('a').click()", true);
        await js(`
          await wait(()=>selectedDocument?.document_id===${id(accuracy)},'a link in an HTML document opens the document it points to');
          await new Promise(r=>setTimeout(r,800));
          document.body.dispatchEvent(new KeyboardEvent('keydown',/Mac/.test(navigator.platform)?{key:'[',metaKey:true,bubbles:true,cancelable:true}:{key:'ArrowLeft',altKey:true,bubbles:true,cancelable:true}));
          await wait(()=>selectedDocument?.document_id===${id(weekly)}&&$('document-content').querySelector('.document-html iframe'),'back to the HTML document');
        `);
        const opened = new Promise((resolve) =>
          app.once("browser-window-created", (_, w) => resolve(w)),
        );
        await js(`
          assert(!$('document-window').disabled&&$('dock-window').disabled,'the new window button works on a document and is dimmed for conversations');
          $('document-window').click();
        `);
        const documentWin = await opened;
        await documentWin.webContents.executeJavaScript(
          `new Promise((resolve,reject)=>{const from=Date.now();(function poll(){if(document.querySelector('#document-content .document-html iframe')&&document.getElementById('documents-title').textContent==='주간 보고.html'&&document.getElementById('document-note-tools').children.length&&document.querySelector('.draw-start')&&getComputedStyle(document.getElementById('terminal-area')).display==='none')resolve();else if(Date.now()-from>8000)reject(Error('the document window did not show the document with its tools: '+document.getElementById('documents-pane')?.textContent.trim().slice(0,200)));else setTimeout(poll,50)})()})`,
        );
        const shown = await documentWin.webContents.executeJavaScript(
          `[...['navigation','macro-keyboard','document-back','terminal-area'].map(id=>getComputedStyle(document.getElementById(id)).display),getComputedStyle(document.querySelector('#documents-pane > .side-head')).display,!!document.querySelector('.draw-start')]`,
        );
        if (shown.slice(0, 5).some((d) => d !== "none") || !shown[5])
          throw Error(
            "the document window shows only the document with its drawing and request tools: " +
              JSON.stringify(shown),
          );
        for (
          let i = 0;
          i < 100 &&
          !documentWin.webContents.mainFrame.framesInSubtree.some((f) =>
            f.url.startsWith("jipsa-doc://"),
          );
          i++
        )
          await new Promise((r) => setTimeout(r, 50));
        await new Promise((r) => setTimeout(r, 800));
        const frame = documentWin.webContents.mainFrame.framesInSubtree.find(
          (f) => f.url.startsWith("jipsa-doc://"),
        );
        if (
          !frame ||
          !(await frame.executeJavaScript(
            "document.body.textContent.includes('표본을 다시')",
          ))
        )
          throw Error("the HTML document shows inside the document window");
        fs.writeFileSync(
          path.join(dir, "document-window.png"),
          (await documentWin.webContents.capturePage()).toPNG(),
        );
        const before = await js(`return localStorage.getItem('jipsa.layouts')`);
        await documentWin.webContents.executeJavaScript(
          `localStorage.setItem('jipsa.layouts','{}');document.getElementById('document-expand').click()`,
        );
        if (
          (await js(`return localStorage.getItem('jipsa.layouts')`)) !== before
        )
          throw Error(
            "the document window changed the main window's remembered layout",
          );
        documentWin.close();
        await js(`
          await wait(()=>$('document-split').dataset.view==='conversation','the side panel folds once the document has its own window');
          documentView('both');
        `);
        await js(`
          $('document-send').click();await wait(()=>$('send-dialog').open,'send dialog');
          const radios=[...$('send-form').querySelectorAll('fieldset input')];
          assert(radios.every(r=>r.getBoundingClientRect().width<24&&Math.abs(r.getBoundingClientRect().left-$('send-work').getBoundingClientRect().left)<4),'the choices sit at the left edge with their text beside them');
        `);
        await shoot("send");
        await js(`
          $('send-cancel').click();
          $('document-back').click();
          await wait(()=>pick('분류 기획.md'),'list before sending');
          pick('분류 기획.md').click();
          await wait(()=>selectedDocument?.document_id===${id(plan)},'open the document to send');
          const send=async(mode)=>{$('document-send').click();await wait(()=>$('send-dialog').open,'send dialog');
            assert([...$('send-work').options].map(o=>o.textContent).join()==='다른 업무','only other Works to send to');
            $('send-work').value=${JSON.stringify(other.id)};$('send-form').elements['send-mode'].value=mode;$('send-form').requestSubmit();};
          await send('copy');
          await wait(()=>$('document-tags').querySelector('.origin-chip')?.textContent==='사본 보냄 → 다른 업무','copy sent chip in the header');
          $('document-tags').querySelector('.origin-chip').click();
          await wait(()=>activeDocumentWork()===${JSON.stringify(other.id)}&&selectedDocument&&selectedDocument.document_id!==${id(plan)}&&$('document-tags').querySelector('.origin-chip')?.textContent==='사본 ← 고객 문의 자동 분류 · v${plan.version}','the chip opens the copy, which shows where it came from');
          $('document-tags').querySelector('.origin-chip').click();
          await wait(()=>activeDocumentWork()===${JSON.stringify(work.id)}&&selectedDocument?.document_id===${id(plan)},'the copy chip opens the original');
          await send('move');
          await wait(()=>!selectedDocument&&!pick('분류 기획.md')&&document.querySelector('#document-picks .document-moved summary')?.textContent==='옮긴 문서 1','a moved document leaves a folded row');
          const fold=document.querySelector('#document-picks .document-moved');
          assert(!fold.open,'folded');fold.open=true;
          assert(fold.querySelector('.document-moved-row').textContent==='분류 기획.md옮김 → 다른 업무','where it went');
          fold.querySelector('.document-moved-row').click();
          await wait(()=>activeDocumentWork()===${JSON.stringify(other.id)}&&selectedDocument?.document_id===${id(plan)}&&$('document-tags').querySelector('.origin-chip')?.textContent==='← 고객 문의 자동 분류','the row opens the moved document with where it came from');
          $('document-tags').querySelector('.origin-chip').click();
          await wait(()=>activeDocumentWork()===${JSON.stringify(work.id)}&&!selectedDocument&&document.querySelector('#document-picks .document-moved'),'the moved document chip opens the Work it came from');
          chooseWork(${JSON.stringify(work.id)});await refreshDocuments();
          await openWorkTask(${JSON.stringify(work.id)},3);
          const d=$('task-dialog');await wait(()=>d.open,'card window');
          const link=[...d.querySelectorAll('.paper-reference .paper-text-button')].find(b=>b.textContent==='jipsa://doc/'+${id(plan)});
          assert(link,'the card keeps a link to the moved document');
          link.click();
          await wait(()=>!d.open&&activeDocumentWork()===${JSON.stringify(other.id)}&&selectedDocument?.document_id===${id(plan)},'the card link opens the moved document');
        `);
        if (
          revealed.length !== 1 ||
          path.basename(revealed[0]) !== "분류 기획.md" ||
          !fs.readFileSync(revealed[0], "utf8").includes("다섯 갈래")
        )
          throw Error(
            "show in folder did not reveal the document's file: " +
              JSON.stringify(revealed),
          );
        await js(`
          const copy=documentVersions.find(d=>d.document_id!==${id(plan)});
          const input=$('document-tags').querySelector('input'),link=$('document-refs').querySelector('.document-ref-add'),boxes=link.querySelectorAll('input');
          input.focus();input.value='쓰는 중';
          link.open=true;boxes[0].value='https://example.test/draft';boxes[1].value='설명 쓰는 중';
          await rpc('document_tag',{work_id:${JSON.stringify(other.id)},document_id:copy.document_id,tag:'다른 문서 태그',add:true});
        `);
        const fresh = path.join(dir, "새 보고.md");
        fs.writeFileSync(fresh, "# 새 보고\n\n밖에서 저장한 문서");
        execFileSync(
          process.execPath,
          [
            path.resolve("dist/apps/cli/index.js"),
            path.join(dir, "work.db"),
            other.id,
            "save",
            "report",
            fresh,
            "--purpose",
            "밖에서 저장",
          ],
          { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } },
        );
        await js(`
          await refreshDocuments();
          const input=$('document-tags').querySelector('input'),link=$('document-refs').querySelector('.document-ref-add'),boxes=link.querySelectorAll('input');
          assert(documentVersions.some(d=>d.name==='새 보고.md')&&documentVersions.some(d=>d.tags?.includes('다른 문서 태그')),'the refresh saw the tag on another document and the new document');
          assert(document.activeElement===input&&input.value==='쓰는 중','a tag being typed stays when another document gets a tag: '+JSON.stringify(input.value));
          await rpc('document_tag',{work_id:${JSON.stringify(other.id)},document_id:${id(plan)},tag:'AI 태그',add:true});
          await refreshDocuments();
          const chips=()=>[...$('document-tags').querySelectorAll('.tag-chip')].map(c=>c.firstChild.textContent);
          await wait(()=>chips().includes('#AI 태그'),'a tag added to the open document from outside shows');
          {const box=$('document-tags').querySelector('input');
            assert(document.activeElement===box&&box.value==='쓰는 중','a tag being typed stays when the open document gets a tag from outside: '+JSON.stringify(box.value));
            box.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));}
          await wait(()=>chips().includes('#쓰는 중')&&!$('document-tags').querySelector('input').value,'Enter then saves the kept tag');
          assert(link.open&&boxes[0].value==='https://example.test/draft'&&boxes[1].value==='설명 쓰는 중','a related link being typed stays when a new document is saved: '+link.open+' '+JSON.stringify([boxes[0].value,boxes[1].value]));
          input.value='';input.blur();boxes[0].value=boxes[1].value='';link.open=false;
          await rpc('document_send',{work_id:${JSON.stringify(other.id)},document_id:${id(plan)},to_work_id:${JSON.stringify(work.id)},mode:'move'});
          await refreshDocuments();
          await wait(()=>!selectedDocument&&getComputedStyle($('document-empty')).display!=='none'&&!$('document-content').children.length,'an open document that was moved away from outside closes back to the list');
          assert($('alert').hidden&&$('document-error').hidden&&$('document-split').dataset.view==='both','and shows no error: '+$('alert').textContent+$('document-error').textContent);
        `);
        console.log(
          JSON.stringify({
            result: "pass",
            dir,
            checks: [
              "document list: Work name and count, search with kind and status filters on one row, folders that fold with counts, documents outside folders in their own group, purpose or its absence, kind · status · version · saved time",
              "retired documents only through the status filter",
              "search by name, purpose, body text (HTML without its style and script) and linked Tasks, with highlighted matches, folder path, why each was found and the linked Tasks and Stories",
              "back to the list keeps the search and the scroll position",
              "first line: back, title, open for HTML, enlarge, more with changes and change requests; second line: kind, version, status, saved time",
              "the open document has the same star as its list row, and show in folder reveals its file with the latest text",
              "a tag or a related link being typed stays through the periodic refresh, and a related document attaches once",
              "a link inside an HTML document opens what it points to",
              "every time in the pane as 2026.11.02 03:25",
              "1200/700px without horizontal overflow",
              "a document goes to another Work as a copy or moved; chips and a folded row open the other document, and a card link follows the moved one",
              "a link and code inside bold text are drawn, a jipsa link ends before a Korean particle, and a related card link opens the card of the document's Work",
              "text being typed in the tag box and the related-link boxes stays when this or another document is tagged or a new one is saved, and an open document moved away from outside closes back to the list without an error",
            ],
          }),
        );
        clearTimeout(timer);
        app.quit();
      } catch (e) {
        console.error(e);
        clearTimeout(timer);
        app.exit(1);
      }
    });
  });
  require("../dist/apps/desktop/main");
})().catch((e) => {
  console.error(e);
  app.exit(1);
});
