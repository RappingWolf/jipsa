import { test } from "node:test";
import * as contractsShared from "../../packages/contracts/shared";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { terminalLinkTarget } from "../../apps/desktop/main/links";
import { fileLocations } from "./link-locations";
import { loadRendererModule } from "./renderer-module";
import * as terminalShared from "../../packages/terminal/shared";
import {
  documentLinkPattern,
  isHtmlDocument,
  linkEnd,
  linkInText,
} from "../../packages/documents/shared";
import { taskLinkPattern } from "../../packages/tasks/shared";
import { memoLinkPattern } from "../../packages/memos/shared";
import { deployLinkPattern } from "../../packages/deploys/shared";

function routerModule(imports: Record<string, object> = {}, globals = {}) {
  return loadRendererModule(
    "links.js",
    {
      "./common.js": { exposeToScripts: () => {} },
      "./documents/index.js": {},
      "./tasks/decisions.js": {},
      "./packages/documents/shared.js": {},
      "./packages/tasks/shared.js": {},
      "./packages/memos/shared.js": {},
      "./packages/deploys/shared.js": {},
      "./memos/index.js": {},
      "./deploys/index.js": {},
      ...imports,
    },
    globals,
  );
}
function linksModule() {
  return loadRendererModule("terminal/links.js", {
    "../common.js": { exposeToScripts: () => {} },
    "../links.js": routerModule(),
    "../packages/terminal/shared.js": terminalShared,
    "../packages/documents/shared.js": { isHtmlDocument, linkEnd },
    "../packages/contracts/shared.js": contractsShared,
    "../i18n.js": {},
    "../menu-at.js": {},
    "../navigation.js": {},
  });
}

test("terminal links accept web URLs and local files with source locations", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-link-target-"));
  try {
    const path = join(dir, "한글 note #1.md");
    writeFileSync(path, "test");
    for (const uri of [
      path,
      `${path}:12`,
      `${path}:12:3`,
      pathToFileURL(`${path}:12`).href,
    ])
      assert.deepEqual(terminalLinkTarget(uri), { path, reveal: false });
    assert.deepEqual(terminalLinkTarget("https://example.test/a?q=1#section"), {
      url: "https://example.test/a?q=1#section",
    });
    assert.deepEqual(terminalLinkTarget("http://localhost:3000/a"), {
      url: "http://localhost:3000/a",
    });
    const literal = `${path}:42`;
    writeFileSync(literal, "a colon is part of this filename");
    assert.deepEqual(terminalLinkTarget(literal), {
      path: literal,
      reveal: true,
    });
    const source = join(dir, "source.ts");
    writeFileSync(source, "export {};");
    assert.deepEqual(terminalLinkTarget(`${source}:7`), {
      path: source,
      reveal: true,
    });
    const executable = join(dir, "script.command");
    writeFileSync(executable, "exit 1");
    assert.deepEqual(terminalLinkTarget(executable), {
      path: executable,
      reveal: true,
    });
    assert.deepEqual(terminalLinkTarget(dir), { path: dir, reveal: true });
    const missing = join(dir, "missing.md:1");
    assert.throws(() => terminalLinkTarget(missing));
    assert.deepEqual(terminalLinkTarget(missing, dir, path), {
      path,
      reveal: false,
    });
    assert.deepEqual(terminalLinkTarget(path, dir, missing), {
      path,
      reveal: false,
    });
    assert.throws(() =>
      terminalLinkTarget(missing, dir, "//server/share/x.md"),
    );
    assert.throws(() => terminalLinkTarget("//server/share/x.md", dir, path));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("terminal links retain protocol and local-file restrictions", () => {
  for (const uri of [
    "javascript:alert(1)",
    "data:text/html,test",
    "mailto:a@example.test",
    "vscode://file/tmp/test",
    "file://server/tmp/test.md",
    "//server/test.md",
    "/tmp/test\0.md",
    "https://example.test/\nother",
  ])
    assert.throws(() => terminalLinkTarget(uri), uri);
  assert.throws(() => terminalLinkTarget(null as unknown as string));
  assert.throws(
    () => terminalLinkTarget("\\\\server\\share\\test.md"),
    /지원하지 않는 링크입니다/,
  );
});

test("a network path opens only when it is in the WSL share the conversation itself works in", () => {
  const cwd = "\\\\wsl.localhost\\Ubuntu-24.04\\home\\me\\app",
    refused = /지원하지 않는 링크입니다/,
    let_through = /찾을 수 없습니다|작업 폴더가 필요합니다/;
  for (const uri of [
    "\\\\wsl.localhost\\Ubuntu-24.04\\home\\me\\notes.md",
    "\\\\WSL.LOCALHOST\\ubuntu-24.04\\home\\me\\notes.md:3",
    "//wsl.localhost/Ubuntu-24.04/home/me/notes.md",
  ])
    assert.throws(() => terminalLinkTarget(uri, cwd), let_through, uri);
  assert.throws(
    () =>
      terminalLinkTarget(
        "\\\\wsl$\\Ubuntu-24.04\\home\\me\\notes.md",
        "\\\\wsl$\\Ubuntu-24.04\\home\\me",
      ),
    let_through,
  );
  for (const [uri, from] of [
    ["\\\\wsl.localhost\\Ubuntu-24.04\\home\\me\\notes.md", "C:\\work"],
    ["\\\\wsl.localhost\\Other\\home\\me\\notes.md", cwd],
    ["\\\\wsl.localhost.example.com\\Ubuntu-24.04\\x.md", cwd],
    ["\\\\server\\Ubuntu-24.04\\home\\me\\notes.md", cwd],
    ["file://server/Ubuntu-24.04/home/me/notes.md", cwd],
    ["file://wsl.localhost/Other/home/me/notes.md", cwd],
  ])
    assert.throws(() => terminalLinkTarget(uri, from), refused, uri);
});

test("file links resolve in the originating session directory, including spaces, Unicode and line fragments", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-relative-link-"));
  try {
    for (const name of ["README.md", "한글 공백.md", "file(1).md"]) {
      const path = join(dir, name);
      writeFileSync(path, "text");
      for (const suffix of ["", ":10", ":10:2", "#L10", "#L10-L12"])
        assert.deepEqual(terminalLinkTarget("./" + name + suffix, dir), {
          path,
          reveal: false,
        });
      assert.deepEqual(terminalLinkTarget(name, dir), { path, reveal: false });
    }
    assert.deepEqual(terminalLinkTarget("http://localhost:3000"), {
      url: "http://localhost:3000/",
    });
    assert.throws(() => terminalLinkTarget("README.md"), /작업 폴더/);
    assert.throws(
      () => terminalLinkTarget("README.md", join(dir, "elsewhere")),
      /찾을 수/,
    );
    for (const uri of [
      "javascript:alert(1)",
      "data:text/html,x",
      "file://remote/tmp/a",
      "//host/a",
    ])
      assert.throws(() => terminalLinkTarget(uri, dir));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("file links open the file behind every location form the terminal underlines", () => {
  const dir = mkdtempSync(join(tmpdir(), "jipsa-link-location-"));
  try {
    const path = join(dir, "a.md");
    writeFileSync(path, "test");
    for (const location of fileLocations)
      assert.deepEqual(
        terminalLinkTarget(path + location),
        { path, reveal: false },
        location,
      );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a Windows drive-letter path is a file link, not a URL scheme, and a terminal link drops a trailing ? or * as document text does", () => {
  const { terminalLinkMatches } = linksModule();
  for (const [line, target] of [
    ["먼저 찾습니다(terminal/search.js:122). 화면에", "terminal/search.js:122"],
    ["열어 보세요(docs/plan.md)", "docs/plan.md"],
    ["열어 보세요(docs/plan.md)?", "docs/plan.md"],
  ])
    assert.deepEqual(
      [...terminalLinkMatches(line)].map((m: { text: string }) => m.text),
      [target],
      "a path in brackets right after a word is the path alone",
    );
  for (const [line, target] of [
    ["src/app.ts? 를 보세요", "src/app.ts"],
    ["src/app.ts* 참고", "src/app.ts"],
    ["https://example.com/a?", "https://example.com/a"],
  ])
    assert.deepEqual(
      [...terminalLinkMatches(line)].map((m: { text: string }) => m.text),
      [target],
      "a trailing ? or * is not part of the link, as in document text",
    );
  for (const target of ["C:\\Users\\me\\plan.md", "d:/work/a.ts:12"])
    assert.deepEqual(
      [...terminalLinkMatches("열기 " + target)].map(
        (m: { text: string }) => m.text,
      ),
      [target],
    );
  if (process.platform === "win32") return;
  const dir = mkdtempSync(join(tmpdir(), "jipsa-drive-link-"));
  try {
    const name = "C:\\plan.md",
      path = join(dir, name);
    writeFileSync(path, "test");
    assert.deepEqual(terminalLinkTarget(name, dir), { path, reveal: false });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a jipsa link at the end of a quoted phrase is the link alone, without the closing bracket and quote, and in document text, memos, cards and the daily report a jipsa or web link ends before the Korean particle or closing mark after it", () => {
  const { terminalLinkMatches } = linksModule();
  const doc = "jipsa://doc/3511c3a3-8a2a-48d7-8500-56241eb3db43";
  for (const [line, link] of [
    ['올렸습니다: "Codex 권한 선택 시안 (' + doc + ')".', doc],
    ['"#14 로그인 고치기 (jipsa://task/14)"에 적었습니다', "jipsa://task/14"],
    ["#14 로그인 고치기 (jipsa://task/14)", "jipsa://task/14"],
    [
      '메모 "기본값 빠진 것" (jipsa://memo/3511c3a3-8a2a-48d7-8500-56241eb3db43)',
      "jipsa://memo/3511c3a3-8a2a-48d7-8500-56241eb3db43",
    ],
  ])
    assert.deepEqual(
      [...terminalLinkMatches(line)]
        .map((m: { text: string }) => m.text)
        .filter((text: string) => text.startsWith("jipsa://")),
      [link],
    );
  for (const [run, link] of [
    [doc + "를", doc],
    [
      "jipsa://memo/3511c3a3-8a2a-48d7-8500-56241eb3db43에",
      "jipsa://memo/3511c3a3-8a2a-48d7-8500-56241eb3db43",
    ],
    ["jipsa://task/14은", "jipsa://task/14"],
    [
      "jipsa://task/3511c3a3-8a2a-48d7-8500-56241eb3db43/3으로",
      "jipsa://task/3511c3a3-8a2a-48d7-8500-56241eb3db43/3",
    ],
    ["https://example.test/가", "https://example.test/가"],
    ...[
      "을",
      "를",
      "은",
      "는",
      "이",
      "가",
      "에서",
      "으로",
      "입니다",
      "와",
      "]",
      ")",
      ".",
      ",",
      "。",
      "」",
      "🙂",
      ")를",
      "입니다.",
    ].map((after) => [
      "https://example.com/a/b" + after,
      "https://example.com/a/b",
    ]),
    ["http://localhost:3000/x를", "http://localhost:3000/x"],
    [
      "https://en.wikipedia.org/wiki/Foo_(bar)",
      "https://en.wikipedia.org/wiki/Foo_(bar)",
    ],
    [
      "https://en.wikipedia.org/wiki/Foo_(bar)에서",
      "https://en.wikipedia.org/wiki/Foo_(bar)",
    ],
    ["https://example.com/q?a=1&b=[2]", "https://example.com/q?a=1&b=[2]"],
  ])
    assert.equal(linkInText(run), link, run);
});
test("a web link the CLI broke across rows is one link on every row, even when the rows end in spaces", () => {
  const { terminalLinksForLine } = linksModule();
  const cols = 86,
    rows = [
      "❯ https://github.com/acme-org/notes-web-server/pull/12?utm_source=github-slack-app&",
      "  utm_medium=notifications&utm_campaign=notification-title",
      "  https://example.slack.com/archives/C0EXAMPLE01/p1700000000000001?thread_ts=170000",
      "  0000.000001&cid=C0EXAMPLE01",
    ];
  for (const pad of ["", "   "]) {
    const lines = rows.map((row) => {
      const text = row + pad;
      return {
        isWrapped: false,
        length: cols,
        translateToString: () => text.trimEnd(),
        getCell: (x: number) => ({
          getChars: () => text[x] ?? "",
          getWidth: () => 1,
        }),
      };
    });
    const term = {
      cols,
      buffer: {
        active: { length: rows.length, getLine: (y: number) => lines[y] },
      },
    };
    const first = rows[0].slice(2) + rows[1].trim(),
      second = rows[2].trim() + rows[3].trim();
    assert.deepEqual(
      [1, 2, 3, 4].map((row) =>
        terminalLinksForLine(term, row)
          .map((link: { text: string }) => link.text)
          .join(" "),
      ),
      [first, first, second, second],
    );
  }
});
test("a web link the CLI broke across three rows is one link on every row", () => {
  const { terminalLinksForLine } = linksModule();
  const cols = 86,
    rows = [
      "   https://claude.com/cai/oauth/authorize?code=true&client_id=00000000&response_type",
      "   =code&redirect_uri=https%3A%2F%2Fplatform.claude.com%2Foauth%2Fcode%2Fcallback&s",
      "   cope=org%3Acreate_api_key&state=abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ",
      "2. 다음 줄",
    ];
  for (const pad of ["", "   "]) {
    const lines = rows.map((row) => {
      const text = row + pad;
      return {
        isWrapped: false,
        length: cols,
        translateToString: () => text.trimEnd(),
        getCell: (x: number) => ({
          getChars: () => text[x] ?? "",
          getWidth: () => 1,
        }),
      };
    });
    const term = {
      cols,
      buffer: {
        active: { length: rows.length, getLine: (y: number) => lines[y] },
      },
    };
    const link = rows
      .slice(0, 3)
      .map((row) => row.trim())
      .join("");
    assert.deepEqual(
      [1, 2, 3, 4].map((row) =>
        terminalLinksForLine(term, row)
          .map((found: { text: string }) => found.text)
          .join(" "),
      ),
      [link, link, link, ""],
    );
  }
});
test("a link that cannot open shows only the reason, without the internal call name", () => {
  for (const [language, reason] of [
    ["ko", "지원하지 않는 링크입니다"],
    ["en", "Unsupported link"],
  ]) {
    const { t } = loadRendererModule(
      "i18n.js",
      {
        "./common.js": { error() {}, exposeToScripts() {} },
        "./packages/contracts/shared.js": contractsShared,
      },
      {
        window: { jipsa: { language } },
        document: { documentElement: {}, addEventListener() {} },
      },
    );
    assert.equal(
      t(
        "Error invoking remote method 'jipsa:open': Error: 지원하지 않는 링크입니다",
      ),
      reason,
    );
    assert.equal(
      t(
        "Error invoking remote method 'jipsa:document-window': Error: 계획 문서에 v3 판이 없습니다. 최신 판은 v2입니다",
      ),
      language === "ko"
        ? "계획 문서에 v3 판이 없습니다. 최신 판은 v2입니다"
        : "Document 계획 has no version v3. The latest is v2",
    );
  }
});
test("every jipsa:// link kind written in the code is detected in the terminal, ends a wrapped line only when whole, and opens inside the app", () => {
  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? sources(join(dir, entry.name))
        : /\.(ts|js|mjs)$/.test(entry.name) && !entry.name.includes(".test.")
          ? [readFileSync(join(dir, entry.name), "utf8")]
          : [],
    );
  const root = join(__dirname, "../..");
  const written = new Set(
    [...sources(join(root, "packages")), ...sources(join(root, "apps"))]
      .flatMap((text) => [...text.matchAll(/jipsa:\/\/([a-z]+)\//g)])
      .map((match) => match[1]),
  );
  const kinds = contractsShared.jipsaLinkKinds;
  assert.deepEqual([...written].sort(), Object.keys(kinds).sort());
  const opened: string[] = [];
  const { terminalLinkMatches } = linksModule();
  const { openLink } = routerModule(
    {
      "./common.js": {
        exposeToScripts: () => {},
        listing: { sessions: [], works: [] },
        error: () => opened.push("error"),
      },
      "./packages/documents/shared.js": { documentLinkPattern },
      "./packages/tasks/shared.js": { taskLinkPattern },
      "./packages/memos/shared.js": { memoLinkPattern },
      "./packages/deploys/shared.js": { deployLinkPattern },
      "./documents/index.js": {
        openDocument: async () => opened.push("doc"),
      },
      "./tasks/decisions.js": {
        openWorkTask: async () => opened.push("task"),
      },
      "./memos/index.js": { openMemos: async () => opened.push("memo") },
      "./deploys/index.js": {
        refreshDeploys: async () => opened.push("deploy"),
        openDeployView: () => {},
      },
    },
    { window: { jipsa: { open: async () => opened.push("outside") } } },
  );
  const id = "3511c3a3-8a2a-48d7-8500-56241eb3db43";
  for (const [kind, ends] of Object.entries(kinds)) {
    const link = `jipsa://${kind}/${id}` + (ends === "number" ? "/7" : "");
    assert.deepEqual(
      [...terminalLinkMatches(`보세요 ${link} 를`)].map(
        (m: { text: string }) => m.text,
      ),
      [link],
    );
    assert.equal(contractsShared.jipsaLinkWhole.test(link), ends === "uuid");
    assert.ok(contractsShared.jipsaLinkStart.test(link));
    opened.length = 0;
    openLink(link, "s");
    assert.deepEqual(opened, [kind]);
  }
});

test("a terminal line that is drawn again is not searched for links again", () => {
  const { terminalLinkMatches } = linksModule(),
    line = "열기 /tmp/a.md 와 https://example.com/b";
  assert.equal(terminalLinkMatches(line).length, 2);
  assert.equal(terminalLinkMatches(line), terminalLinkMatches(line));
});
