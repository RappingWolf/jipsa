const { app, BrowserWindow } = require("electron");
const { mkdtempSync, readFileSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { pathToFileURL } = require("node:url");
const root = join(__dirname, "..");
const dataDir = mkdtempSync(join(tmpdir(), "jipsa-terminal-links-"));
app.setPath("userData", dataDir);
const timeout = setTimeout(() => {
  console.error("Terminal link verification timed out", dataDir);
  app.exit(1);
}, 170000);
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    width: 800,
    height: 600,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  });
  try {
    const renderer = pathToFileURL(
      join(root, "dist/apps/desktop/renderer"),
    ).href;
    const stubs = {
      [renderer + "/common.js"]:
        "data:text/javascript," +
        encodeURIComponent(
          "export const error = e => { throw e; }; export const exposeToScripts = () => {}; export const listing = window.stubListing = { sessions: [{ id: 'source-session', work_id: 'work-a' }] }; export const element = () => {}; export const mac = true;",
        ),
      [renderer + "/documents/index.js"]:
        "data:text/javascript," +
        encodeURIComponent(
          "export const activeDocumentWork = () => null; export const readWorkDocument = async () => {}; export const openDocument = async () => {};",
        ),
      [renderer + "/memos/index.js"]:
        "data:text/javascript," +
        encodeURIComponent("export const openMemos = async () => {};"),
      [renderer + "/deploys/index.js"]:
        "data:text/javascript," +
        encodeURIComponent(
          "export const openDeployView = () => {}; export const refreshDeploys = async () => {};",
        ),
      [renderer + "/i18n.js"]:
        "data:text/javascript," +
        encodeURIComponent("export const t = (v) => v;"),
      [renderer + "/navigation.js"]:
        "data:text/javascript," +
        encodeURIComponent("export const navigationAction = () => {};"),
      [renderer + "/tasks/decisions.js"]:
        "data:text/javascript," +
        encodeURIComponent(
          "export const openWorkTask = async (work, number) => { (window.openedTasks ||= []).push([work, number]); };",
        ),
    };
    writeFileSync(
      join(dataDir, "links.html"),
      `<html><body><div id='terminal'></div><script type="importmap">${JSON.stringify({ imports: stubs })}</script><script>window.links = Promise.all([import(${JSON.stringify(renderer + "/links.js")}), import(${JSON.stringify(renderer + "/terminal/links.js")})]).then(modules => { Object.assign(window, ...modules); });</script></body></html>`,
    );
    await win.loadFile(join(dataDir, "links.html"));
    await win.webContents.insertCSS(
      readFileSync(join(root, "web/vendor/xterm.css"), "utf8"),
    );
    await win.webContents.executeJavaScript(
      readFileSync(join(root, "web/vendor/xterm.js"), "utf8"),
    );
    await win.webContents.executeJavaScript("window.links");
    const result = await win.webContents.executeJavaScript(`(async () => {
      const assert = (condition, message) => { if (!condition) throw Error(message); };
      const opened = [];
      window.jipsa = { open: async uri => { opened.push(uri); } };
      const term = new Terminal({ cols: 20, rows: 12, scrollback: 100, allowProposedApi: true, linkHandler: { allowNonHttpProtocols: true, activate: activateTerminalLink } });
      term.open(document.getElementById('terminal'));
      const registration = attachTerminalLinks(term, 'source-session');
      const write = text => new Promise(resolve => term.write(text, resolve));
      const links = () => Array.from({length: term.buffer.active.length}, (_, i) => terminalLinksForLine(term, i + 1)).flat();
      await write('한글 e\\u0301 😀 https://example.test/a(b)?q=1\\r\\n');
      let found = links().find(l => l.text === 'https://example.test/a(b)?q=1');
      assert(found, 'wrapped URL detected');
      assert(found.range.start.x === 10 && found.range.start.y === 1, 'CJK, combining and surrogate cell start: ' + JSON.stringify(found.range));
      assert(found.range.end.x === 18 && found.range.end.y === 2, 'wrapped URL end: ' + JSON.stringify(found.range));
      const quoted = '/tmp/한글 folder/file.md:12:3';
      await write('[doc](<' + quoted + '>)\\r\\n');
      found = links().find(l => l.text === quoted);
      assert(found && found.range.start.x === 8, 'angle-bracket Markdown path with spaces');
      for (const [line, path] of [
        ['[doc](https://example.test/a "Title <ref>")', 'https://example.test/a'],
        ['[doc](docs/one file.md "Hint")', 'docs/one file.md'],
        ['[doc](docs/plan.md "foo/bar")', 'docs/plan.md'],
        ["[doc](docs/O'Brien's draft.md)", "docs/O'Brien's draft.md"],
      ]) {
        const matches = terminalLinkMatches(line);
        assert(matches.length === 1 && matches[0].text === path, 'Markdown target without its title: ' + JSON.stringify(matches));
      }
      const titled = '[doc](docs/plan.md "foo/bar") and /tmp/a.md';
      assert(terminalLinkMatches(titled).at(-1).index === titled.indexOf('/tmp/a.md'), 'a title does not move the next link');
      await write('1234567890123456789한/tmp/a.md:9\\r\\n');
      found = links().find(l => l.text === '/tmp/a.md:9');
      assert(!found, 'path embedded in a word is not linked');
      await write('12345678901234567 /한글/a.md:3\\r\\n');
      found = links().find(l => l.text === '/한글/a.md:3');
      assert(found && found.range.start.x === 19, 'wide-character wrap padding does not split a path');
      await write('[src](/tmp/src.ts:2). https://example.test/a).\\r\\n');
      assert(links().some(l => l.text === '/tmp/src.ts:2'), 'Markdown closing delimiter removed');
      assert(links().some(l => l.text === 'https://example.test/a'), 'sentence punctuation removed');
      await write('문서는 jipsa://doc/574abd23-2ee2-4f7c-8c46-46df9611a9d7에서 보세요\\r\\n');
      assert(links().some(l => l.text === 'jipsa://doc/574abd23-2ee2-4f7c-8c46-46df9611a9d7'), 'document link before a Korean particle');
      await write('이 상태로 #14 로그인 고치기(jipsa://task/14)를 닫을까요? jipsa://task/e9856d36-ee36-4e95-b907-a7e94d0760bb/3에서\\r\\n');
      const taskTexts = links().map(l => l.text);
      assert(taskTexts.includes('jipsa://task/14') && taskTexts.includes('jipsa://task/e9856d36-ee36-4e95-b907-a7e94d0760bb/3'), 'task links before Korean particles: ' + JSON.stringify(taskTexts));
      await write('Jipsa 기록: Task 11에 적었고 스토리 #3, PR(#90), subtask 4는 그대로\\r\\n');
      const cardTexts = links().map(l => l.text);
      assert(cardTexts.includes('Task 11') && cardTexts.includes('스토리 #3') && !cardTexts.some(t => /^(#90|PR.*90|(sub)?task 4)$/i.test(t)), 'a card named in plain words is a link, a PR number is not: ' + JSON.stringify(cardTexts));
      window.stubListing.works = [{ id: 'boot', title: 'Note 2.0' }];
      await write('- Note 2.0 카드 #2: 머지 커밋 없이\\r\\n');
      const named = links().find(l => l.text === '카드 #2');
      assert(named, 'card mention after a Work name is a link');
      named.activate({ metaKey: true }, named.text);
      for (let i = 0; i < 100 && JSON.stringify((window.openedTasks || []).at(-1)) !== '["boot",2]'; i++) await new Promise(r => setTimeout(r, 20));
      assert(JSON.stringify((window.openedTasks || []).at(-1)) === '["boot",2]', 'a card named right after a Work name opens in that Work: ' + JSON.stringify(window.openedTasks));
      await write('/tmp/one\\r\\n/two.md\\r\\n');
      assert(!links().some(l => l.text === '/tmp/one/two.md'), 'hard newlines never join paths');
      await write('- 주소: https://ab\\r\\n    c.test/410d\\r\\n');
      const joined = links().filter(l => l.text === 'https://abc.test/410d');
      assert(joined.length === 2 && joined[1].range.start.y === joined[0].range.start.y + 1 && joined[0].range.end.x === 18 && joined[1].range.start.x === 5 && joined[1].range.end.x === 15, 'an indented continuation shares its URL but excludes the blank cells: ' + JSON.stringify(joined.map(l => l.range)));
      await write('▎ a (https://ab.tes\\r\\n▎ t/410d?x=1))\\r\\n');
      assert(links().filter(l => l.text === 'https://ab.test/410d?x=1').length === 2, 'a URL continued on the next line of a quote block is one link on both lines: ' + JSON.stringify(links().map(l => l.text)));
      await write('  (jipsa://doc/ab12\\r\\n  cd-34) 끝\\r\\n');
      assert(links().filter(l => l.text === 'jipsa://doc/ab12cd-34').length === 2, 'a jipsa link the CLI continues on the next line is one link on both lines: ' + JSON.stringify(links().map(l => l.text)));
      await write('https://e.t\\r\\n  next\\r\\n');
      assert(links().some(l => l.text === 'https://e.t') && !links().some(l => l.text.includes('e.tnext')), 'a URL that ends early is not joined to the next line');
      await write('ab https://e.test/xyz\\r\\n  다음 줄\\r\\n');
      assert(!links().some(l => /다음/.test(l.text)), 'an indented Korean line is never joined');
      for (const modifiers of [{}, {metaKey:true}, {ctrlKey:true}, {altKey:true}])
        activateTerminalLink(modifiers, 'https://example.test/click');
      assert(opened.length === 3, 'plain click ignored, existing modifiers preserved');
      await write('\\x1b]8;;https://example.test/osc\\x07OSC link\\x1b]8;;\\x07\\r\\n');
      assert(term.options.linkHandler.activate === activateTerminalLink, 'OSC8 shares activation handler');
      for (const target of ['./docs/spec.md:12:3', '../README.md#L8', '~/notes.md', 'README.md:3', 'docs/한글.md', 'file:///tmp/a%20b.md', ...${JSON.stringify(require("../dist/tests/electron/link-locations").fileLocations.map((location) => "docs/a.md" + location))}]) {
        await write(target + '\\r\\n');
        assert(links().some(link => link.text === target), 'file form: ' + target);
      }
      for (const [line, target] of [['/tmp/a.md(Jipsa 기획서)', '/tmp/a.md'], ['/tmp/b.md에서 확인', '/tmp/b.md'], ['src/app.ts:12를 고쳤습니다', 'src/app.ts:12'], ['docs/한글.md를', 'docs/한글.md'], ['/tmp/(old)/c.md', '/tmp/(old)/c.md'], ['/tmp/d.md(', '/tmp/d.md']]) {
        await write(line + '\\r\\n');
        const texts = links().map(link => link.text);
        assert(texts.includes(target) && !texts.some(text => text.startsWith(target) && text !== target), 'text after a path: ' + line + ' → ' + JSON.stringify(texts));
      }
      for (const target of ['docs/한글 공백.md:4', '/tmp/space dir/file.md']) {
        await write('[문서](<' + target + '>)\\r\\n');
        assert(links().some(link => link.text === target), 'quoted spaces: ' + target);
      }
      const context = [];
      window.jipsa.open = async (uri, session) => { opened.push(uri); context.push(session); };
      openLink('./README.md', 'source-session');
      assert(context.at(-1) === 'source-session', 'link retains originating session');
      const beforeTasks = opened.length;
      window.openedTasks = [];
      activateTerminalLink({}, 'jipsa://task/14', 'source-session');
      openLink('jipsa://task/14', 'source-session');
      openLink('jipsa://task/e9856d36-ee36-4e95-b907-a7e94d0760bb/3', 'source-session');
      openLink('Task 11', 'source-session');
      let unknown = '';
      try { openLink('jipsa://task/14', 'no-such-session'); } catch (e) { unknown = e.message; }
      assert(unknown.includes('업무가 없어') && window.openedTasks.length === 3, 'a card link that names no Work, from a place with no Work, says so instead of opening: ' + unknown);
      assert(JSON.stringify(window.openedTasks) === JSON.stringify([['work-a', 14], ['e9856d36-ee36-4e95-b907-a7e94d0760bb', 3], ['work-a', 11]]) && opened.length === beforeTasks, 'task link opens that card in the conversation Work or the named Work: ' + JSON.stringify(window.openedTasks));
      term.resize(13, 12);
      assert(links().some(l => l.text === quoted), 'link survives terminal reflow');
      term.reset();
      term.resize(60, 12);
      const docLink = 'jipsa://doc/ff3f9cf9-199f-4bcd-bf52-8f2fbfe5aa1c';
      await write('doc doc (' + docLink + ')\\r\\n  - next item\\r\\n\\r\\n' + 'x'.repeat(26) + ' https://example.test/list-follows\\r\\n  1. first\\r\\n\\r\\n' + 'x'.repeat(24) + ' (https://example.test/in-brackets)\\r\\n  see below\\r\\n');
      const ended = links().map(l => l.text);
      assert(ended.includes(docLink) && ended.includes('https://example.test/list-follows') && ended.includes('https://example.test/in-brackets') && !ended.some(t => /[)]-|follows1|[)]see/.test(t)), 'a link that ends at the right edge is not glued to the list item or the words on the next line: ' + JSON.stringify(ended));
      term.reset();
      term.resize(20, 12);
      await write('한글 https://example.test/wrapped-path\\r\\n/tmp/test.md:12\\r\\n\\x1b]8;;https://example.test/osc\\x07OSC link\\x1b]8;;\\x07');
      await new Promise(resolve => setTimeout(resolve, 100));
      const screen = term.element.querySelector('.xterm-screen');
      const clickCell = async (x, y, metaKey) => {
        const rect = screen.getBoundingClientRect();
        const options = { bubbles:true, clientX:rect.left + (x - 0.5) * rect.width / term.cols, clientY:rect.top + (y - 0.5) * rect.height / term.rows, metaKey, button:0 };
        screen.dispatchEvent(new MouseEvent('mousemove', options));
        await new Promise(resolve => setTimeout(resolve, 20));
        screen.dispatchEvent(new MouseEvent('mousedown', options));
        screen.dispatchEvent(new MouseEvent('mouseup', options));
      };
      const beforeClicks = opened.length;
      await clickCell(2, 2, false);
      assert(opened.length === beforeClicks, 'unmodified xterm click does not open');
      await clickCell(2, 2, true);
      assert(opened.at(-1) === 'https://example.test/wrapped-path', 'Command-click on wrapped continuation activates complete URL');
      await clickCell(4, 3, true);
      assert(opened.at(-1) === '/tmp/test.md:12', 'Command-click activates plain file path');
      await clickCell(3, 4, true);
      assert(opened.at(-1) === 'https://example.test/osc', 'OSC8 label retains built-in link activation');
      await write('\\r\\n#14 jipsa://task/14');
      await new Promise(resolve => setTimeout(resolve, 100));
      await clickCell(6, 5, true);
      assert(JSON.stringify(window.openedTasks.at(-1)) === JSON.stringify(['work-a', 14]), 'Command-click on a task link opens that card: ' + JSON.stringify(window.openedTasks));
      term.reset();
      term.resize(45, 12);
      const path = '/private/tmp/jipsa-example/2026-12-14/Jipsa-Compare-side-by-side.html';
      await write('  브라우저에서 열기 (/private/tmp/jipsa-\\r\\n  example/2026-12-14/Jipsa-Compare-side-by-\\r\\n  side.html)\\r\\n');
      for (const width of [45, 90, 30, 11, 45]) {
        term.resize(width, 12);
        const parts = links();
        assert(parts.length >= 3 && parts.every(l => l.text === path), 'each Codex file fragment opens the same file at ' + width + ' columns: ' + JSON.stringify(parts.map(l => l.text)));
      }
      await new Promise(resolve => setTimeout(resolve, 100));
      const from = opened.length;
      for (const [x,y] of [[32,1],[7,2],[4,3]]) await clickCell(x,y,true);
      assert(opened.length === from + 3 && opened.slice(from).every(uri => uri === path), 'Command-click on each hard-wrapped row opens the whole path: ' + JSON.stringify(opened.slice(from)));
      for (const [x,y] of [[44,1],[1,2],[1,3],[12,3]]) await clickCell(x,y,true);
      assert(opened.length === from + 3, 'padding and the closing parenthesis must not open the file');
      term.reset();
      term.resize(64, 12);
      const folder = '/tmp/reports/11111111-1111-4111-8111-111111110194';
      const target = folder + '/2026-12-14-example.html';
      const firstRow = '  - open "' + folder.slice(0, -1);
      await write(firstRow + '   \\r\\n    4/2026-12-14-example.html"\\r\\n');
      for (const width of [64, 120, 32, 30, 13, 64]) {
        term.resize(width, 12);
        const parts = links();
        assert(parts.length >= 2 && parts.every(l => l.text === target), 'a quoted path split inside a folder name at ' + width + ' columns: ' + JSON.stringify(parts.map(l => l.text)));
      }
      await new Promise(resolve => setTimeout(resolve, 100));
      const openedBefore = opened.length;
      for (const [x,y] of [[12,1],[5,2],[firstRow.length + 1,1],[4,2]]) await clickCell(x,y,true);
      assert(JSON.stringify(opened.slice(openedBefore)) === JSON.stringify([target,target]), 'both fragments open the file and the blank cells do not');
      const report = folder + '/2026-12-14-response-field-audit.html';
      const absolute = '/Users/example/.jipsa/work' + report;
      term.resize(150,12);
      for (let cut=1;cut<absolute.length;cut++) {
        term.reset();
        await write('  open ' + absolute.slice(0,cut) + '\\r\\n  ' + absolute.slice(cut) + '\\r\\n');
        const parts = links();
        assert(parts.length===2 && parts.every(link=>link.text===absolute), 'bare path broken at character ' + cut + ': ' + JSON.stringify(parts.map(l=>l.text)));
      }
      const start = '  open ' + report.slice(0, report.indexOf('e-field'));
      for (const indent of ['  ', '']) {
        term.reset();
        term.resize(120,12);
        await write(start + '  \\r\\n' + indent + 'e-field-audit.html\\r\\n');
        for (const width of [120, 43, 140]) {
          term.resize(width, 12);
          const parts = links();
          assert(parts.length >= 2 && parts.every(link => link.text === report), 'unquoted open path split in the filename at ' + width + ' columns: ' + JSON.stringify(parts.map(l=>l.text)));
        }
        await new Promise(resolve => setTimeout(resolve,100));
        const count=opened.length;
        for (const [x,y] of [[start.length,1],[indent.length+1,2],[start.length+1,1]]) await clickCell(x,y,true);
        assert(JSON.stringify(opened.slice(count))===JSON.stringify([report,report]), 'both rows open the entire bare path without padding');
      }
      for (const next of ['  other.md', '  /tmp/second.txt', '  next paragraph', '  open ./next.md']) {
        term.reset();
        await write('  open /tmp/one.md\\r\\n' + next);
        assert(links()[0].text === '/tmp/one.md', 'a finished file stays separate from ' + next);
      }
      for (const [open, close] of linkQuotePairs) {
        for (let cut=1;cut<target.length;cut++) {
          term.reset();
          await write('  open ' + open + target.slice(0,cut) + '\\r\\n    ' + target.slice(cut) + close + '\\r\\n');
          const parts = links();
          assert(parts.length >= 2 && parts.every(l => l.text === target), 'path in ' + open + close + ' split at character ' + cut + ': ' + JSON.stringify(parts.map(l => l.text)));
        }
        const markdown = terminalLinkMatches('[doc](' + open + 'docs/한글 보고서.md' + close + ')');
        assert(markdown.length === 1 && markdown[0].text === 'docs/한글 보고서.md', 'only one target in a Markdown link with ' + open + close);
        for (const rows of [
          ['docs/한글 보고서/plan.md'],
          ['docs/report019', '4/plan.md'],
          ['/tmp/reports/1111', '    1111-1111-4111-8', '    111-11111111019', '    4/2026-12-14-example.html'],
        ]) {
          term.reset();
          const path = rows.map(row => row.trimStart()).join('');
          await write('  open ' + open + rows.join('\\r\\n') + close + '\\r\\n');
          const parts = links();
          assert(parts.length === rows.length && parts.every((l,i) => l.text === path && l.range.start.y === i + 1), 'each row points to the same path between ' + open + close + ': ' + JSON.stringify(parts));
        }
        term.reset();
        await write('  open ' + open + '/tmp/one/' + close + '\\r\\n  ' + open + '4/plan.md' + close + '\\r\\n');
        assert(JSON.stringify(links().map(l => l.text)) === JSON.stringify(['/tmp/one/','4/plan.md']), 'separate paths stay separate with ' + open + close);
      }
      term.reset();
      term.resize(80, 12);
      for (const [first, next, expected] of [
        ['  open "docs/한글 보고서/최종', '    (2)/시안.html" 설명', 'docs/한글 보고서/최종(2)/시안.html'],
        ['  open "report019', '    4.html"', 'report0194.html'],
        ['open "/tmp/section019', '4/plan.md"', '/tmp/section0194/plan.md'],
        ["  open '/tmp/notes", "    /오늘.md'", '/tmp/notes/오늘.md'],
        ['  open "/tmp/notes/항', '    목 이름.md" 참조', '/tmp/notes/항목 이름.md'],
        ['  /tmp/작업/결과/', '  비교.html:12:4에서 확인', '/tmp/작업/결과/비교.html:12:4'],
        ['  ./apps/desktop/', '  renderer/index.js', './apps/desktop/renderer/index.js'],
        ['  (https://example.test/reports/', '  january?from=all&to=now)를 확인', 'https://example.test/reports/january?from=all&to=now'],
        ['  (jipsa://doc/ff3f9cf9-199f-', '  4bcd-bf52-8f2fbfe5aa1c) 참조', docLink],
        ['  jipsa://doc/ff3f9cf9-199f-4bcd-bf52-8f2fb', '  fe5aa1c에서 확인', docLink],
        ['  (jipsa://task/', '  7)', 'jipsa://task/7'],
        ['  jipsa://task/', '  496', 'jipsa://task/496'],
        ['  https://example.test/pull/', '  123', 'https://example.test/pull/123'],
        ['  (file:///tmp/one%20two/', '  example.md)', 'file:///tmp/one%20two/example.md'],
        ['  (docs/test/some-long-filename', '  without-spaces.ts:8)', 'docs/test/some-long-filenamewithout-spaces.ts:8'],
        ['  https://example.test/long?one=two&', '  three=four', 'https://example.test/long?one=two&three=four'],
      ]) {
        term.reset();
        await write(first + '\\r\\n' + next);
        const parts = links();
        assert(parts.length === 2 && parts.every(l => l.text === expected), 'a break before the edge stays linked: ' + JSON.stringify(parts.map(l => l.text)));
      }
      term.reset();
      term.resize(26, 12);
      await write('  https://example.test/a\\r\\n  https://example.test/b\\r\\n  /tmp/one/\\r\\n  /tmp/two.md\\r\\n  /tmp/three.md\\r\\n  next line');
      assert(JSON.stringify(links().map(l => l.text)) === JSON.stringify(['https://example.test/a','https://example.test/b','/tmp/one/','/tmp/two.md','/tmp/three.md']), 'independent links and prose stay separate: ' + JSON.stringify(links().map(l=>l.text)));
      term.reset();
      term.resize(80,12);
      await write('  open "/tmp/one"\\r\\n    "/tmp/two.md"\\r\\n    4/plan.md\\r\\n  open "/tmp/last.md"\\r\\n    설명');
      assert(JSON.stringify(links().map(l => l.text)) === JSON.stringify(['/tmp/one','/tmp/two.md','4/plan.md','/tmp/last.md']), 'a closing quote separates another path or description on the next line');
      for (const next of ['  next paragraph', '  - next', '  2) another', '  확인하세요', '  (https://other.test/x)']) {
        term.reset();
        await write('  https://example.test/end\\r\\n' + next);
        assert(links()[0].text === 'https://example.test/end', 'do not add prose, a list or another address: ' + next);
      }
      const sentence = 'PR #123(https://github.com/example-org/example-service/pull/123)의 리뷰';
      for (const [line, target] of [[sentence, 'https://github.com/example-org/example-service/pull/123'], ['https://example.test/a에서 확인', 'https://example.test/a'], ['문서(https://example.test/b)를 보세요.', 'https://example.test/b'], ['주소:https://example.test/c입니다.', 'https://example.test/c'], ['https://example.test/wiki/서울', 'https://example.test/wiki/서울']]) {
        term.reset();
        await write(line + '\\r\\n');
        const texts = [...new Set(links().map(link => link.text))];
        assert(texts.length === 1 && texts[0] === target, 'web address in Korean text: ' + line + ' → ' + JSON.stringify(texts));
      }
      registration.dispose();
      term.dispose();
      const wide = new Terminal({ cols: 100, rows: 4, scrollback: 100, allowProposedApi: true, theme: { blue: '#1f6feb' } });
      wide.open(document.body.appendChild(document.createElement('div')));
      attachTerminalLinks(wide);
      const blue = async () => {
        await new Promise(resolve => setTimeout(resolve, 100));
        return [...wide.element.querySelectorAll('.xterm-rows span')].filter(span => span.style.color === 'rgb(31, 111, 235)').map(span => span.textContent).join('');
      };
      await new Promise(resolve => wide.write(sentence + ' /tmp/a.md\\r\\n', resolve));
      assert(await blue() === 'https://github.com/example-org/example-service/pull/123', 'only the web address is painted blue: ' + await blue());
      await new Promise(resolve => wide.write('1\\r\\n2\\r\\n3\\r\\n4\\r\\n5\\r\\n', resolve));
      assert(await blue() === '', 'paint follows the address out of view');
      wide.scrollToTop();
      assert(await blue() === 'https://github.com/example-org/example-service/pull/123', 'paint returns when scrolled back');
      wide.dispose();
      const full = new Terminal({ cols: 20, rows: 4, scrollback: 100, allowProposedApi: true });
      full.open(document.body.appendChild(document.createElement('div')));
      await new Promise(resolve => full.write('\\x1b[?1049h' + 'x'.repeat(200), resolve));
      assert(terminalLinksForLine(full, 1).length === 0, 'a full screen of one wrapped line has no links');
      full.dispose();
      return { actualXterm: true, wrappedAndUnicode: true, modifierGate: true, reflow: true, commandClick: true, osc8: true, koreanParticles: true, paintedBlue: true, taskLinks: true };
    })()`);
    console.log(JSON.stringify({ ...result, isolatedUserData: dataDir }));
    clearTimeout(timeout);
    win.destroy();
    app.exit(0);
  } catch (error) {
    console.error(error);
    clearTimeout(timeout);
    win.destroy();
    app.exit(1);
  }
});
