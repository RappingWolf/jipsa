import { test } from "node:test";
import * as contractsShared from "../../packages/contracts/shared";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as ts from "typescript";
import {
  Request,
  commands,
  commitHashMaxLength,
  commitHashMinLength,
  dailyMarkers,
  dailyWidths,
  reportStates,
  requests,
  serviceNameMaxLength,
  checkedImage,
} from "../../packages/contracts";
import {
  documentEvidenceMaxLength,
  documentFolderMaxLength,
  documentKinds,
  documentNotesSendMax,
  documentPurposeMaxLength,
  documentRefTitleMaxLength,
  documentRefsMax,
  documentNoteMaxLength,
  documentQuoteMaxLength,
  documentSendModes,
  documentStatusActors,
  documentStates,
  drawingSendMax,
  drawingsMax,
} from "../../packages/documents/shared";
import {
  workBriefMaxLength,
  workReferencesMax,
  workStatuses,
  workStatusNames,
  workTitleMaxLength,
} from "../../packages/works/shared";
import { memoMaxLength, memoOpacityMin } from "../../packages/memos/shared";
import {
  conversationTitleMaxLength,
  sessionMarkBadges,
  sessionMarkNames,
} from "../../packages/conversations/shared";
import {
  activityAgentStates,
  activityKinds,
  codexFormats,
} from "../../packages/activity/shared";
import {
  deployLinkMaxLength,
  deployNameMaxLength,
  deployNoteMaxLength,
  deployOrderReasonMaxLength,
  deployStateNames,
  deployStates,
} from "../../packages/deploys/shared";
import {
  prStateNames,
  taskFoundLabels,
  taskImageTitleMaxLength,
  taskPlanHeadingMaxLength,
  taskPlanHeadings,
  taskReplyNames,
  taskResultNames,
  resultStates,
  taskResultMet,
  taskStatusRules,
  taskStartStatuses,
  taskStatuses,
  taskTextMaxLength,
  taskTitleMaxLength,
} from "../../packages/tasks/shared";
import {
  dailyIdMaxLength,
  dailyTitleMaxLength,
  firstMessageMaxLength,
  imageMaxBytes,
  noteColorNames,
  noteColors,
  noticeKeepDays,
  noticeKeepNames,
  noticeMaxCounts,
  noticeMaxLength,
  promptMaxLength,
  reportBoardMaxColumns,
  reportCells,
  reportListMaxColumns,
  stepBoardQuestionMaxLength,
} from "../../packages/contracts/shared";
import { findQueryMaxLength, saidLimit } from "../../packages/activity/shared";
import { tagMaxLength, tagsMax } from "../../packages/application/tags";
import { loadRendererModule } from "./renderer-module";

test("session renderer controls all have DOM targets after removing work panels", () => {
  const root = join(__dirname, "../../apps/desktop/renderer");
  const html = readFileSync(join(root, "index.html"), "utf8");
  const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
  const dynamic = [
    "works/index.js",
    "documents/notes.js",
    "documents/diff.js",
    "documents/status.js",
    "handoff.js",
    "macros/index.js",
  ]
    .map((file) => readFileSync(join(root, file), "utf8"))
    .join("\n");
  for (const match of dynamic.matchAll(/\.id = "([^"]+)"/g)) ids.add(match[1]);
  const source = join(__dirname, "../../../apps/desktop/renderer");
  for (const file of readdirSync(source, { recursive: true }) as string[])
    if (/\.m?js$/.test(file))
      for (const match of readFileSync(join(source, file), "utf8").matchAll(
        /\$\("([^"]+)"\)/g,
      ))
        assert.ok(
          ids.has(match[1]),
          `${file} references missing control ${match[1]}`,
        );
  for (const removed of [
    "works",
    "workflow",
    "workflow-summary",
    "open-workflow",
    "document-tools",
    "documents-guide",
    "context",
    "target-work",
    "handoff",
    "remind",
    "work-detail",
    "work-overview",
  ])
    assert.equal(ids.has(removed), false);
});

test("the board window and the main window show the same step board below the main window's side header", () => {
  const root = join(__dirname, "../../apps/desktop/renderer");
  const pane = (file: string) => {
    const html = readFileSync(join(root, file), "utf8")
      .replace(/\s+/g, " ")
      .replace(/\s*([<>])\s*/g, "$1");
    const start = html.indexOf('<section id="step-board-pane"');
    assert.notEqual(start, -1, file + " is missing the step board");
    const tags = /<\/?section\b[^>]*>/g;
    tags.lastIndex = start;
    for (let depth = 0, tag; (tag = tags.exec(html));)
      if (!(depth += tag[0][1] === "/" ? -1 : 1))
        return html.slice(start, tags.lastIndex);
    assert.fail(file + " has an unclosed step board");
  };
  const main = pane("index.html");
  const header = /<div class="side-head">.*?<\/div>/;
  assert.match(main, header);
  assert.equal(main.replace(header, ""), pane("step-board.html"));
});

test("board window page has every control its scripts use", () => {
  const root = join(__dirname, "../../apps/desktop/renderer");
  const html = readFileSync(join(root, "step-board.html"), "utf8");
  const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
  for (const file of [
    "common.js",
    "step-board/model.js",
    "step-board/view.js",
    "step-board/panel.js",
    "step-board/ask.js",
    "step-board/index.js",
    "step-board/window.js",
  ])
    for (const match of readFileSync(join(root, file), "utf8").matchAll(
      /\$\("([^"]+)"\)/g,
    ))
      assert.ok(
        ids.has(match[1]),
        `${file} references missing control ${match[1]}`,
      );
});

test("board window sends only requests the request table allows from it", () => {
  const root = join(__dirname, "../../apps/desktop/renderer");
  const html = readFileSync(join(root, "step-board.html"), "utf8");
  const sent: string[] = [];
  for (const [, file] of html.matchAll(
    /<script (?:type="module" )?src="([^"]+)"/g,
  )) {
    const text = readFileSync(join(root, file), "utf8");
    assert.doesNotMatch(
      text,
      /(?<!function )\brpc\((?!\s*")/,
      `${file} sends a request without writing its name`,
    );
    for (const [, action] of text.matchAll(/\brpc\(\s*"([a-z_]+)"/g))
      sent.push(action);
  }
  assert.ok(sent.includes("activity_boards"));
  for (const action of sent)
    assert.ok(
      requests[action as Request]?.stepBoard,
      `${action} is not allowed from the board window`,
    );
});

const translated = (text: string) =>
  !/[가-힣]/.test(contractsShared.english(text));

test("every Korean label a definition hands to t() has an English translation", () => {
  for (const label of [
    ...Object.values(workStatusNames),
    ...Object.values(noteColorNames),
    ...Object.values(noticeKeepNames),
    ...noticeMaxCounts.map((count) => count + "개"),
    ...Object.values(sessionMarkNames),
    ...Object.values(sessionMarkBadges).filter((badge) => badge !== null),
    ...Object.values(documentStates),
    ...Object.values(documentKinds),
    ...Object.values(taskReplyNames),
    ...Object.values(taskResultNames),
    ...Object.values(taskFoundLabels).filter((label) => label !== null),
    ...Object.values(documentSendModes).map((x) => x.label),
    ...Object.values(documentStatusActors).map((x) => x.label),
    ...Object.values(taskPlanHeadings).flat(),
  ])
    assert.ok(translated(label), `${label} has no English translation`);
  const packages = join(__dirname, "../../../packages");
  const labels = (readdirSync(packages, { recursive: true }) as string[])
    .filter((file) => file.endsWith(".ts"))
    .flatMap((file) => [
      ...readFileSync(join(packages, file), "utf8").matchAll(
        /\bexpectVersion\(([^()]*)\)/g,
      ),
    ])
    .map((call) => call[1].match(/"([^"]+)"\s*,?\s*$/)?.[1] ?? "대화");
  for (const message of [
    "업무 상태: " +
      workStatuses.map((s) => `${s}(${workStatusNames[s]})`).join(", "),
    "새 Task의 상태: " + taskStartStatuses.join(", "),
    `메모 색은 ${noteColors.join(", ")} 중 하나입니다`,
    `포스트잇 색은 ${noteColors.join("·")} 중 하나입니다`,
    `제목 사인펜 색은 ${dailyMarkers.join("·")} 중 하나입니다`,
    `포스트잇 너비는 ${dailyWidths.join("·")} 중 하나입니다`,
    `리스트의 칸은 '이름:종류'로 쓰고 종류는 ${reportCells.join("·")} 중 하나입니다`,
    `달력의 일정은 '2026-12-10|파트너 회의'처럼 날짜(YYYY-MM-DD, 여러 날은 시작~끝)와 내용을 |로 나눠 쓰고, 색은 그 뒤에 |${noteColors.join("·")} 중 하나로 붙입니다`,
    `알림 보관 기간은 ${noticeKeepDays.join("·")}일 중 하나입니다`,
    `알림 최대 개수는 ${noticeMaxCounts.join("·")} 중 하나입니다`,
    ...labels.map(
      (label) => `${label}가 변경되었습니다. 최신 상태를 조회하세요`,
    ),
  ])
    assert.ok(translated(message), `${message} has no English translation`);
});

test("every label a screen table or setting hands to t() has an English translation, and every theme has its style", () => {
  const renderer = join(__dirname, "../../apps/desktop/renderer");
  const labels = (file: string, ...names: string[]) => {
    const found: string[] = [],
      seen: string[] = [];
    const collect = (node: ts.Node) => {
      if (
        (ts.isStringLiteral(node) ||
          ts.isNoSubstitutionTemplateLiteral(node)) &&
        /[가-힣]/.test(node.text) &&
        !ts.isBinaryExpression(node.parent)
      )
        found.push(node.text);
      ts.forEachChild(node, collect);
    };
    const visit = (node: ts.Node) => {
      if (
        ts.isVariableDeclaration(node) &&
        names.includes(node.name.getText()) &&
        node.initializer
      ) {
        const name = node.name.getText(),
          start = found.length;
        seen.push(name);
        collect(node.initializer);
        assert.ok(
          found.length > start,
          `${file} ${name} has no labels to check`,
        );
      }
      ts.forEachChild(node, visit);
    };
    visit(
      ts.createSourceFile(
        file,
        readFileSync(join(renderer, file), "utf8"),
        ts.ScriptTarget.ES2022,
        true,
      ),
    );
    assert.deepEqual(seen.sort(), names.sort(), file);
    return found;
  };
  const { viewChoices, settingsSections } = loadRendererModule(
    "settings/choices.js",
    {},
    {
      localStorage: { getItem: () => null },
      document: { documentElement: { dataset: {} } },
    },
  );
  for (const { key, place, options, fallback } of viewChoices) {
    assert.ok(
      settingsSections.includes(place),
      key + " has no section " + place,
    );
    assert.ok(
      options.some(([value]: string[]) => value === fallback),
      key + " has no option " + fallback,
    );
  }
  const options = (key: string): string[][] =>
    viewChoices.find((choice: { key: string }) => choice.key === key).options;
  for (const label of [
    ...labels("notices.js", "choices", "names"),
    ...labels("quick.js", "rows"),
    ...labels("glance.js", "filters", "sorts"),
    ...labels("settings/menu.js", "guide"),
    ...settingsSections,
    ...viewChoices.flatMap(
      (choice: { title: string; place: string; options: string[][] }) => [
        choice.title,
        choice.place,
        ...choice.options.map(([, label]) => label),
      ],
    ),
    ...options("jipsa.view.glancePeriod").map(
      ([days]) => `최근 ${Number(days) / 7}주`,
    ),
  ])
    assert.ok(translated(label), `${label} has no English translation`);
  const css = readFileSync(join(renderer, "style.css"), "utf8");
  for (const [theme] of options("jipsa.view.theme"))
    assert.ok(
      css.includes(`[data-theme="${theme}"]`),
      `theme ${theme} has no style`,
    );
});

test("every message the app shows through fail, Error, AppError or t() has an English translation", () => {
  const { t } = loadRendererModule(
    "i18n.js",
    {
      "./common.js": { error() {}, exposeToScripts() {} },
      "./packages/contracts/shared.js": contractsShared,
    },
    {
      window: { jipsa: { language: "en" } },
      document: { documentElement: {}, addEventListener() {} },
    },
  );
  type Part = string | null;
  const joined = (left: Part[][], right: Part[][]) =>
    left.flatMap((l) => right.map((r) => [...l, ...r]));
  const values: Record<string, unknown> = {
    ...contractsShared,
    taskStartStatuses,
  };
  const messages = (node: ts.Node): Part[][] => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "join" &&
      ts.isIdentifier(node.expression.expression) &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      const list = values[node.expression.expression.text];
      if (Array.isArray(list)) return [[list.join(node.arguments[0].text)]];
    }
    if (ts.isIdentifier(node) && node.text === "cliName")
      return [[contractsShared.cliName]];
    if (ts.isNumericLiteral(node)) return [[node.text]];
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      return [[node.text]];
    if (ts.isParenthesizedExpression(node)) return messages(node.expression);
    if (ts.isConditionalExpression(node))
      return [...messages(node.whenTrue), ...messages(node.whenFalse)];
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.PlusToken
    )
      return joined(messages(node.left), messages(node.right));
    if (ts.isTemplateExpression(node))
      return node.templateSpans.reduce<Part[][]>(
        (all, span) =>
          joined(joined(all, messages(span.expression)), [[span.literal.text]]),
        [[node.head.text]],
      );
    return [[null]];
  };
  const fixedLimit =
    /\d[\d,]*\s*(?:글자|자|개|줄|건|MiB|MB|바이트)(?:\s*이내|\s*이상|\s*이하|까지|를? 넘|로 제한)|(?:up to |at most |maximum (?:of )?)[\d,]+ (?:characters|items|lines|MiB)|\d+MB\b/i;
  const keys = Object.keys(contractsShared.translations);
  for (const key of keys) {
    assert.doesNotMatch(key, fixedLimit, key);
    assert.doesNotMatch(contractsShared.translations[key], fixedLimit, key);
  }
  const messageAt = new Map([
    ["fail", 0],
    ["Error", 0],
    ["AppError", 1],
    ["t", 0],
  ]);
  let checked = 0;
  for (const [dir, extension] of [
    ["packages", ".ts"],
    ["apps/desktop/main", ".ts"],
    ["apps/cli", ".ts"],
    ["apps/desktop/renderer", ".js"],
  ]) {
    const root = join(__dirname, "../../..", dir);
    for (const file of readdirSync(root, { recursive: true }) as string[])
      if (
        (file.endsWith(extension) || file.endsWith(".mjs")) &&
        !file.includes(".test.")
      ) {
        const visit = (node: ts.Node) => {
          const at =
            (ts.isCallExpression(node) || ts.isNewExpression(node)) &&
            messageAt.get(node.expression.getText());
          if (at !== undefined && at !== false && node.arguments?.[at])
            for (const parts of messages(node.arguments[at])) {
              const filled = (sample: string) =>
                parts.map((part) => part ?? sample).join("");
              assert.doesNotMatch(
                filled("…"),
                fixedLimit,
                `${dir}/${file}: ${filled("…")} repeats a numeric limit`,
              );
              if (!/[가-힣]/.test(filled("1"))) continue;
              checked++;
              const shape = new RegExp(
                `^${parts.map((part) => (part === null ? "[\\s\\S]+" : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("")}$`,
              );
              assert.ok(
                ["1", "L1"].some(
                  (sample) =>
                    !/[가-힣]/.test(contractsShared.english(filled(sample))),
                ) ||
                  (parts.find((part) => part !== "") === null &&
                    keys.some((key) => shape.test(key))),
                `${dir}/${file}: ${filled("…")} has no English translation`,
              );
            }
          ts.forEachChild(node, visit);
        };
        visit(
          ts.createSourceFile(
            file,
            readFileSync(join(root, file), "utf8"),
            ts.ScriptTarget.ES2022,
            true,
          ),
        );
      }
  }
  assert.ok(checked > 1000);
  for (const message of [
    "요약을 적으세요",
    "체크리스트 항목을 적으세요",
    ...[
      "업무 이름",
      "요청",
      "참고자료",
      "이슈 번호",
      "대화 이름",
      "매크로 이름",
    ].map((label) => `${label}: 비어 있지 않은 문자열이 필요합니다`),
  ])
    assert.doesNotMatch(t(message), /[가-힣]/, message);
});

test("every templated error message has an English pattern", () => {
  for (const message of [
    "이미지는 20MB 이내로 첨부하세요",
    "머지 커밋이 없는 서비스는 배포에 묶을 수 없습니다: payment-api, auth-api. 머지한 뒤 payment-api@커밋으로 적어 묶고, 머지 전이거나 revert했으면 묶지 마세요(이미 묶였으면 배포에서 빼세요)",
    "스토리 #3은 배포에 직접 넣지 않습니다. 이번 배포에 나가는 카드를 하나씩 넣으세요. 카드를 넣으면 스토리도 그 배포에 함께 보입니다",
    '열린 배포 "acme 12-08"이 이미 있습니다. 다른 이름을 쓰거나, 합치려면 항목을 그 배포에 다시 묶으세요',
    "순서 사유는 1000자 이내로 적으세요",
    "배포 순서가 제자리로 돌아옵니다: payment-api → auth-api → payment-api. 화살표를 적은 곳: payment-api → auth-api Checkout #3; auth-api → payment-api L2. 업무별 사유: Checkout token first; Login 사유 없음. 아무것도 바꾸지 않았습니다. 화살표마다 어기면 깨지는 것을 견줘, 어느 화살표를 뺄지 논의해 정하세요",
    "배포 순서가 제자리로 돌아옵니다: payment-api → auth-api → payment-api. 화살표를 적은 곳: payment-api → auth-api L1. 업무별 사유: 없음. 아무것도 바꾸지 않았습니다. 화살표마다 어기면 깨지는 것을 견줘, 어느 화살표를 뺄지 논의해 정하세요",
    '이번에 안 나가는 항목(머지 안 됨 등)은 배포에 남기지 말고 jipsa deploy remove "배포 이름" N --why "이유"로 빼세요. 서비스 하나만 밀리면 서비스 이름에 delayed를 쓰세요',
    "acme 12-08에 #3 항목이 없습니다",
    "acme 12-08에 web 서비스가 없습니다. 이 배포의 서비스: payment-api, auth-api",
    '서비스가 다 나가지 않은 항목 2개가 있습니다. 나간 서비스는 jipsa deploy mark "acme 12-08" 서비스 deployed로 표시하고, 이번에 안 나가는 항목이 있으면 사람에게 확인받은 답을 --confirmed에 적어 닫으세요',
    '채택하거나 채택된 판을 바꾸려면 대화에서 사람에게 묻고, 받은 답을 넣어 다시 기록하세요: status doc-1 2 adopted --reason "…" --revision 4 --confirmed "who answered, when and what". 고칠 내용이 있으면 새 판으로 저장하세요',
    "대응은 4,000자 이내의 글로 적으세요",
    "메모는 4,000자, 인용은 2,000자 이내의 일반 텍스트를 사용하세요",
    "지시문이 16,000자를 넘습니다. 메모를 나누어 선택하세요",
    "지시문은 1~16,000자여야 하며 터미널 제어문자를 포함할 수 없습니다",
    "spec 문서에 v3 판이 없습니다. 최신 판은 v2입니다",
    "#4은 #3과 같은 칸(스토리·상태)에 있지 않습니다",
    "#3은 스토리가 아닙니다",
    "#3 Task는 아직 열려 있습니다. 남은 일은 그 Task에서 하세요",
    "#3은 Task가 아닙니다",
    "--met 뒤에는 완료 조건 번호(1부터)와 그 답을 적으세요: x",
    "완료 조건 2번: 확인한 방식과 결과를 적으세요",
    "스토리 #3에는 머지 커밋(--merged)과 배포 노트(--deploy-note)를 적지 않습니다. 배포에는 카드만 들어가니 그 변경을 머지한 카드에 적으세요. 카드를 배포에 넣으면 스토리도 그 배포에 함께 보입니다",
    "카드에 없는 PR입니다: https://example.com/acme/pull/1",
    "카드에 없는 참고자료입니다: https://example.com/spec",
    "관련 Task에 없는 번호입니다: 7",
    '★ 카드의 완료 조건은 대화에서 사람에게 바꿔도 되는지 묻고, 받은 답을 넣어 다시 고치세요: task note 3 --criteria "…" --confirmed "who answered, when and what"',
    "체크리스트 4번이 없습니다. task 3로 목록을 확인하세요",
    "완료 조건은 2개입니다. 3번 조건은 없습니다",
    "완료 조건 2번의 답이 겹칩니다. 상태 하나와 설명 하나만 적으세요",
    "질문 2번이 없습니다",
    "답이 없는 질문이 2개입니다. --question K로 답할 질문을 고르세요(K는 질문 순서, 1부터)",
    "답할 질문이 없습니다. task 3의 replies를 확인하세요",
    '--story에는 받는 업무(Checkout)의 스토리 번호를 적으세요. 그 업무에 #5이 없습니다. jipsa board --work "Checkout"로 확인하세요',
    '★ Task는 대화에서 사람에게 넘겨도 되는지 묻고, 받은 답을 넣어 다시 넘기세요: jipsa task send 3 "Checkout" --confirmed "who answered, when and what"',
    "업무를 찾을 수 없습니다: Billing. 진행 중인 업무: Checkout, Login",
    "실행 중으로 보이는 서브에이전트에 reviewer이(가) 없습니다. jipsa agent list로 확인하세요",
    "작업본 자리에 파일을 쓸 수 없어 아무것도 바꾸지 않았습니다(EACCES): /tmp/acme/spec.md. 이 경로에 쓸 수 있게 한 뒤 같은 명령을 다시 실행하세요",
    "대화가 변경되었습니다. 최신 상태를 조회하세요",
    "payment-api보다 먼저 나갈 서비스 이름을 +로 이어 적으세요. 자기 자신은 적지 않습니다",
    "payment-api를 한 항목에 두 번 적었습니다",
    "메모 투명도는 0.2에서 1 사이로 보내세요",
    "메모는 20,000자 이내로 작성하세요",
    "이 데이터는 더 새 버전의 Jipsa가 DB v42로 올렸습니다. 이 앱은 v41까지 엽니다. 새 버전을 다시 설치하세요",
    "이 데이터는 더 새 버전의 Jipsa가 DB v42로 올렸습니다. 이 앱은 v41까지 엽니다. 새 버전을 다시 설치하세요. 올리기 전 데이터는 /tmp/acme/work.db.before-v42-1에 있습니다",
    "다른 대화가 이 문서를 v3로 저장했습니다. 이 대화가 읽은 판은 v2입니다. jipsa read doc-1로 최신 판을 읽고 바뀐 부분을 합친 뒤 다시 저장하세요",
    "이 대화는 이 문서의 최신 판(v3)을 읽지 않았습니다. jipsa read doc-1로 읽고 바뀐 부분을 합친 뒤 저장하세요",
    "claude CLI가 이 컴퓨터에 없습니다. 터미널에서 아래 줄로 설치하고 Jipsa를 다시 여세요.\nnpm install -g example\n이미 설치했다면 터미널에서 'which claude'로 나온 폴더가 PATH에 있는지 확인하세요. 찾아본 곳: /usr/local/bin, /opt/homebrew/bin, PATH의 폴더 3곳",
    "다른 AI가 답하지 못했습니다 (종료 1): boom",
    '닫힌 Task는 사람만 다시 엽니다. 남은 일이 있으면 이 Task에 이어 새로 올리세요: task add "요약" --from 3',
    'review는 ★ Task만 받습니다. 묻지 말고 닫으세요: task move 3 done --evidence "…". 사람의 확인이 필요하다고 판단하면 task note 3 --important yes로 표시한 뒤 올리세요',
    '검토(review)·완료(done)에는 실제로 확인한 근거가 필요합니다: task move 3 done --evidence "…"',
    '★ 카드는 대화에서 사람에게 닫아도 되는지 묻고, 받은 답을 넣어 다시 옮기세요: task move 3 done --evidence "…" --confirmed "who answered, when and what". 답을 기다리는 동안은 review로 올리세요: task move 3 review --evidence "…"',
    '리뷰 카드는 사람이 닫으라고 할 때만 닫습니다. approve를 줬으면 task note 3 --pr-state "…" approved만 적어 두고, 닫으라는 말을 들었으면 그 말을 넣어 다시 옮기세요: task move 3 done --evidence "…" --confirmed "who answered, when and what"',
    '취소에는 하지 않기로 한 이유가 필요합니다: task move 3 cancelled --evidence "…"',
    '★ 카드는 대화에서 사람에게 취소해도 되는지 묻고, 받은 답을 넣어 다시 옮기세요: task move 3 cancelled --evidence "…" --confirmed "who answered, when and what"',
    '한 일을 적으세요: task note 3 --did "…"',
    '완료 조건 2번의 답이 없습니다. task note 3 --met·--unchecked·--differs·--decide 2 "…" 중 하나로 적으세요',
    '어딜 보면 알 수 있는지 적으세요: task note 3 --see "…"',
    '완료 조건 1, 2번의 답이 --met이 아니라 완료할 수 없습니다. 확인했으면 task note 3 --met 1 "확인한 방식과 결과"로 고치고, 조건이 바뀌었으면 task note 3 --criteria "…"로 고친 뒤 다시 답하세요. 사람 판단이 필요하면 --important yes로 표시하고 review로 올리세요',
    "카드에 없는 PR입니다. --pr로 먼저 붙이세요: https://example.com/acme/pull/1",
    "PR 상태는 open, approved, closed, merged, reverted 가운데 하나로 적으세요",
  ])
    assert.doesNotMatch(contractsShared.english(message), /[가-힣]/, message);
});

test("every Korean text, title, aria-label and placeholder in the window pages has an English translation", () => {
  const { translations } = contractsShared;
  const root = join(__dirname, "../../apps/desktop/renderer");
  for (const file of ["index.html", "step-board.html"]) {
    const body = readFileSync(join(root, file), "utf8").replace(
      /<(script|style|textarea|title)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g,
      "",
    );
    for (const [, text] of [
      ...body.matchAll(/>([^<]*)</g),
      ...body.matchAll(/\s(?:title|aria-label|placeholder)="([^"]*)"/g),
    ]) {
      const key = text.trim().replace(/\s+/g, " ");
      if (/[가-힣]/.test(key) && key !== "한국어")
        assert.ok(
          translations[key],
          `${file}: ${key} has no English translation`,
        );
    }
  }
});

test("the window pages leave every input's maxlength to the script that sets it from the limit", () => {
  for (const file of ["index.html", "step-board.html"])
    assert.doesNotMatch(
      readFileSync(
        join(__dirname, "../../apps/desktop/renderer", file),
        "utf8",
      ),
      /\smaxlength\s*=/i,
      file,
    );
});

test("input lengths in screen scripts come from named limits", () => {
  const root = join(__dirname, "../../../apps/desktop/renderer");
  for (const file of readdirSync(root, { recursive: true }) as string[]) {
    if (!/\.m?js$/.test(file)) continue;
    const code = readFileSync(join(root, file), "utf8");
    for (const [, value] of code.matchAll(/\.maxLength\s*=(?!=)\s*([^;]+);/g)) {
      assert.match(
        value.split("=").at(-1)!.trim(),
        /^(?:\w+\.)*\w+MaxLength$/,
        file + " " + value,
      );
    }
    assert.doesNotMatch(
      code,
      /(?:setAttribute\(["']maxlength["'],\s*|maxlength\s*=\s*["']?)\d/i,
      file,
    );
  }
});

test("every limit a translated text states is the limit its check enforces, whatever the limit is", () => {
  const { t } = loadRendererModule(
    "i18n.js",
    {
      "./common.js": { error() {}, exposeToScripts() {} },
      "./packages/contracts/shared.js": contractsShared,
    },
    {
      window: { jipsa: { language: "en" } },
      document: { documentElement: {}, addEventListener() {} },
    },
  );
  const count = (n: number) => n.toLocaleString("en-US"),
    mb = imageMaxBytes / 1024 / 1024;
  for (const [korean, english] of [
    [
      `요약은 ${taskTitleMaxLength}자 이내 한 줄로 입력하세요`,
      `up to ${taskTitleMaxLength} characters`,
    ],
    [
      `작업 내용: 제어문자 없이 ${count(taskTextMaxLength)}자까지 입력하세요`,
      `up to ${count(taskTextMaxLength)} characters`,
    ],
    [
      `메모는 ${count(memoMaxLength)}자 이내로 작성하세요`,
      `up to ${count(memoMaxLength)} characters`,
    ],
    [
      `대화 이름은 ${conversationTitleMaxLength}자 이내로 입력하세요`,
      `up to ${conversationTitleMaxLength} characters`,
    ],
    [
      `배포 이름은 ${deployNameMaxLength}자 이내로 적으세요`,
      `up to ${deployNameMaxLength} characters`,
    ],
    [
      `서비스 이름은 ${serviceNameMaxLength}자 이내로 적으세요`,
      `up to ${serviceNameMaxLength} characters`,
    ],
    [
      `체크리스트 항목은 ${taskTitleMaxLength}자 이내 한 줄로 입력하세요`,
      `up to ${taskTitleMaxLength} characters`,
    ],
    [
      `메모는 ${count(documentNoteMaxLength)}자, 인용은 ${count(documentQuoteMaxLength)}자 이내의 일반 텍스트를 사용하세요`,
      `notes up to ${count(documentNoteMaxLength)} characters, quotes up to ${count(documentQuoteMaxLength)}`,
    ],
    [
      `근거는 제어문자 없이 ${count(documentEvidenceMaxLength)}자까지 입력하세요`,
      `up to ${count(documentEvidenceMaxLength)} characters`,
    ],
    [`이미지는 ${mb}MB 이내로 첨부하세요`, `up to ${mb} MB`],
    [
      `지시문은 1~${count(promptMaxLength)}자여야 하며 터미널 제어문자를 포함할 수 없습니다`,
      `1 to ${count(promptMaxLength)} characters`,
    ],
    [
      `지시문이 ${count(promptMaxLength)}자를 넘습니다. 메모를 나누어 선택하세요`,
      `over ${count(promptMaxLength)} characters`,
    ],
    [
      `리스트의 칸은 1~${reportListMaxColumns}개로 정하세요`,
      `1 to ${reportListMaxColumns} columns`,
    ],
    [
      `보드의 칸은 1~${reportBoardMaxColumns}개로 정하세요`,
      `1 to ${reportBoardMaxColumns} columns`,
    ],
    [`최근 ${saidLimit}개`, `Latest ${saidLimit}`],
    [
      `업무 이름은 ${workTitleMaxLength}자 이내로 작성하세요`,
      `up to ${workTitleMaxLength} characters`,
    ],
    [
      `요청은 ${count(workBriefMaxLength)}자 이내로 작성하세요`,
      `up to ${count(workBriefMaxLength)} characters`,
    ],
    [
      `머지 커밋은 ${commitHashMinLength}~${commitHashMaxLength}자리 커밋 해시로 적으세요`,
      `${commitHashMinLength} to ${commitHashMaxLength} character`,
    ],
    [
      `링크는 http:// 또는 https://로 시작하는 ${deployLinkMaxLength}자 이내 주소로 적으세요`,
      `up to ${deployLinkMaxLength} characters`,
    ],
    [
      `작업 내용의 작은 제목은 ${taskPlanHeadingMaxLength}자 이내 한 줄로 쓰세요`,
      `up to ${taskPlanHeadingMaxLength} characters`,
    ],
    [
      `사진마다 파일과 ${taskImageTitleMaxLength}자 이내 한 줄 설명이 필요합니다`,
      `up to ${taskImageTitleMaxLength} characters`,
    ],
    [
      `찾을 말을 ${findQueryMaxLength}자 안으로 적으세요`,
      `up to ${findQueryMaxLength} characters`,
    ],
    [
      `질문은 제어문자 없이 ${count(stepBoardQuestionMaxLength)}자까지 입력하세요`,
      `up to ${count(stepBoardQuestionMaxLength)} characters`,
    ],
    [
      `폴더 이름은 ${documentFolderMaxLength}자 이하 한 줄이어야 합니다`,
      `up to ${documentFolderMaxLength} characters`,
    ],
    [`보낼 그림을 1~${drawingSendMax}개 고르세요`, `1 to ${drawingSendMax}`],
    [
      `참고자료는 ${workReferencesMax}개 이내로 첨부하세요`,
      `up to ${workReferencesMax} references`,
    ],
    [
      `첫 메시지는 제어문자 없이 ${count(firstMessageMaxLength)}자까지 입력하세요`,
      `up to ${count(firstMessageMaxLength)} characters`,
    ],
    [`알림은 1~${noticeMaxLength}자 한 줄로 쓰세요`, `1 to ${noticeMaxLength}`],
    [
      `포스트잇 ID는 영문 소문자·숫자·-로 1~${dailyIdMaxLength}자입니다`,
      `1 to ${dailyIdMaxLength}`,
    ],
    [
      `포스트잇 제목은 ${dailyTitleMaxLength}자 이내로 쓰세요`,
      `within ${dailyTitleMaxLength} characters`,
    ],
    [
      `목적은 ${documentPurposeMaxLength}자 이하 한 줄이어야 합니다`,
      `up to ${documentPurposeMaxLength} characters`,
    ],
    [`관련 문서는 ${documentRefsMax}개까지입니다`, `Up to ${documentRefsMax}`],
    [
      `관련 문서 설명은 ${documentRefTitleMaxLength}자 이내 한 줄입니다`,
      `up to ${documentRefTitleMaxLength} characters`,
    ],
    [
      `전달할 메모를 1~${documentNotesSendMax}개 선택하세요`,
      `1 to ${documentNotesSendMax}`,
    ],
    [`그림은 ${drawingsMax}개까지 저장합니다`, `Up to ${drawingsMax}`],
    [
      `설명은 한 줄, ${deployNoteMaxLength}자 이내로 적으세요`,
      `up to ${deployNoteMaxLength} characters`,
    ],
    [`태그는 1~${tagMaxLength}자 한 줄이어야 합니다`, `1 to ${tagMaxLength}`],
    [`태그는 ${tagsMax}개까지 붙일 수 있습니다`, `Up to ${tagsMax}`],
    [
      `메모 투명도는 ${memoOpacityMin}에서 1 사이로 보내세요`,
      `from ${memoOpacityMin} to 1`,
    ],
    [
      `순서 사유는 ${deployOrderReasonMaxLength}자 이내로 적으세요`,
      `up to ${deployOrderReasonMaxLength} characters`,
    ],
    [
      `대응은 ${count(documentNoteMaxLength)}자 이내의 글로 적으세요`,
      `up to ${count(documentNoteMaxLength)} characters`,
    ],
  ])
    for (const limit of [
      (text: string) => text,
      (text: string) =>
        text.replace(/\d+(?:[.,]\d+)*/g, (n) =>
          n.includes(",")
            ? count(Number(n.replace(/,/g, "")) + 1)
            : String(Number(n) + 1),
        ),
    ])
      assert.ok(
        t(limit(korean)).includes(limit(english)),
        `${limit(korean)} translates to ${t(limit(korean))}, not ${limit(english)}`,
      );
});

test("supported files, signatures and image hints agree in the app and CLI", () => {
  const { imageFile, imageFormatHint, imageMimeTypes, imageType, english } =
    contractsShared;
  const samples: Record<keyof typeof imageMimeTypes, number[]> = {
    png: [137, 80, 78, 71, 13, 10, 26, 10],
    jpg: [255, 216, 255],
    webp: [...Buffer.from("RIFF0000WEBP")],
  };
  for (const [ext, type] of Object.entries(imageMimeTypes)) {
    assert.ok(imageFile({ type }));
    const bytes = Uint8Array.from(samples[ext as keyof typeof samples]);
    assert.equal(imageType(bytes), ext);
    assert.deepEqual(checkedImage(bytes), { ext, bytes });
    for (const text of [
      imageFormatHint,
      english(imageFormatHint),
      commands.taskNote.options["--image"].help,
    ])
      assert.ok(
        text.toUpperCase().includes(type.split("/")[1].toUpperCase()),
        text,
      );
  }
  assert.equal(imageFile({ type: "application/pdf" }), false);
  assert.equal(imageType(new Uint8Array()), undefined);
  assert.throws(() => checkedImage(new Uint8Array()), {
    message: imageFormatHint,
  });
  assert.throws(() => checkedImage(new Uint8Array(), "보고 1.png"), {
    message: english(imageFormatHint) + ": 보고 1.png",
  });
  const tooLarge = new Uint8Array(imageMaxBytes + 1);
  tooLarge.set(samples.png);
  assert.throws(() => checkedImage(tooLarge), {
    message: contractsShared.imageSizeHint,
  });
  assert.throws(() => checkedImage(tooLarge, "large.png"), {
    message: english(contractsShared.imageSizeHint) + ": large.png",
  });
});

test("every memo colour, title marker, report state, Work status, deploy state, document state, Task status and PR state has its own style", () => {
  const css = readFileSync(
    join(__dirname, "../../apps/desktop/renderer/style.css"),
    "utf8",
  );
  for (const state of reportStates) {
    const selector = `.daily-state[data-state="${state}"]`;
    const rule = css.split(selector)[1]?.split("}")[0];
    assert.ok(
      rule && /\bcolor:\s*var\(/.test(rule),
      `daily report state ${state} has no colour`,
    );
  }
  const base = css.match(/\[data-color\] \{\s*--paper: var\(--memo-(\w+)\)/);
  const colors = new Set([
    ...noteColors,
    ...dailyMarkers.filter((color) => color !== "auto"),
  ]);
  for (const color of colors)
    assert.ok(
      css.includes(`--memo-${color}:`) &&
        (color === base?.[1] || css.includes(`[data-color="${color}"]`)),
      `memo or title marker colour ${color} has no paper style`,
    );
  for (const color of noteColors)
    assert.ok(
      color === base?.[1] ||
        css.includes(`.daily-calendar [data-tone="${color}"]`),
      `memo colour ${color} has no calendar style`,
    );
  const styled = (block: string, member: string) =>
    new RegExp(
      `\\.${block}(?:\\.${member}\\b|:is\\([^)]*\\.${member}\\b)`,
    ).test(css);
  for (const width of dailyWidths)
    assert.ok(
      css.includes(`.daily-note[data-width="${width}"]`),
      `daily report width ${width} has no style`,
    );
  for (const status of workStatuses)
    assert.ok(styled("state-badge", status), `Work ${status} has no style`);
  for (const state of Object.keys(deployStateNames))
    assert.ok(styled("deploy-badge", state), `deploy ${state} has no style`);
  const marked = (block: string, state: string) =>
    new RegExp(`\\.${block}(?![\\w-])[^{}]*\\.${state}(?![\\w-])`).test(css);
  for (const state of Object.keys(deployStateNames).filter(
    (state) => state !== "pending",
  ))
    assert.ok(
      marked("deploy-chip", state),
      `deploy-chip ${state} has no style`,
    );
  for (const state of deployStates.filter((state) => state !== "pending"))
    for (const block of [
      "deploy-svc-chip",
      "deploy-node",
      "deploy-service",
      "deploy-item-service",
      "deploy-progress i",
      "deploy-state",
    ])
      assert.ok(marked(block, state), `${block} ${state} has no style`);
  for (const state of Object.keys(deployStateNames).filter(
    (state) => state !== "deployed",
  ))
    assert.ok(
      marked("deploy-item > small", state),
      `deploy item ${state} has no style`,
    );
  for (const state of Object.keys(documentStates))
    for (const block of ["state-badge", "document-status-button"])
      assert.equal(
        styled(block, state),
        state !== "draft",
        `${block} for document ${state} is styled wrongly`,
      );
  for (const status of taskStatuses) {
    const { column, finished } = taskStatusRules[status];
    const selector = `.task-column[data-status="${column}"]`;
    assert.ok(
      css.includes(selector + " {"),
      `Task ${status} column has no style`,
    );
    if (finished)
      assert.ok(
        css.includes(selector + " > .task-column-head {"),
        selector + " heading has no style",
      );
    if (column !== status)
      assert.ok(css.includes(`.task-paper[data-status="${status}"]`), status);
  }
  for (const state of resultStates) {
    for (const context of [".task-attention", ".paper-report-part"]) {
      const selector = context + " .task-state";
      assert.ok(css.includes(selector + " {"), selector);
      assert.equal(
        css.includes(selector + "." + state + " {"),
        state === taskResultMet,
        selector + " " + state,
      );
    }
  }
  for (const state of Object.keys(prStateNames))
    assert.ok(
      ["open", "out"].includes(state) ||
        new RegExp(
          `\\.pr-state(?::is\\([^)]*)?\\[data-state="${state}"\\]`,
        ).test(css),
      `PR ${state} has no style`,
    );
});

test("every step kind and subagent state has its step board and session list wording", () => {
  const { stepBoardAgentWords, stepBoardKinds } = loadRendererModule(
    "step-board/model.js",
    {
      "../common.js": { exposeToScripts() {} },
      "../i18n.js": {},
      "../time.js": {},
    },
  );
  assert.deepEqual(
    Object.keys(stepBoardKinds).sort(),
    [...activityKinds].sort(),
  );
  for (const [kind, words] of Object.entries(stepBoardKinds)) {
    const { codexSource, band, art } = words as {
      codexSource: Record<string, string>;
      band: string[];
      art: string;
    };
    assert.ok(art, kind);
    for (const format of codexFormats)
      assert.ok(codexSource[format], kind + " · " + format);
    assert.equal(band.length, 2, kind);
    assert.ok(band.every(Boolean), kind);
  }
  assert.deepEqual(
    Object.keys(stepBoardAgentWords).sort(),
    [...activityAgentStates].sort(),
  );
  for (const kind of activityKinds) {
    const { doing, done } = stepBoardKinds[kind];
    for (const words of [doing, done]) {
      assert.equal(words.length, 2, kind);
      assert.ok(words.every(Boolean), kind);
    }
  }
});

test("a gap the step board prints between two clock times is the difference of the whole seconds shown, and a real sub-second span stays under a second", () => {
  const i18n = { languageText: (ko: string) => ko },
    { stepBoardBetween } = loadRendererModule("step-board/model.js", {
      "../common.js": { exposeToScripts() {} },
      "../i18n.js": i18n,
      "../time.js": loadRendererModule("time.js", {
        "./common.js": { exposeToScripts() {} },
        "./i18n.js": i18n,
      }),
    });
  assert.deepEqual(
    [
      stepBoardBetween(10.9, 18.2),
      stepBoardBetween(10.2, 10.7),
      stepBoardBetween(10.9, 11.3),
      stepBoardBetween(5, 4),
      stepBoardBetween(0.6, 90.1),
    ],
    ["8초", "1초 미만", "1초 미만", "1초 미만", "1분 30초"],
  );
});

test("a screen that sends the person to a setting names the Settings section that setting is in", () => {
  const { viewChoices } = loadRendererModule(
      "settings/choices.js",
      {},
      {
        document: { documentElement: { dataset: {} } },
        localStorage: { getItem: () => null },
      },
    ),
    glance = readFileSync(
      join(__dirname, "../../apps/desktop/renderer/glance.js"),
      "utf8",
    );
  assert.equal(
    glance.match(/기본 기간은 설정 › (\S+)에서/)?.[1],
    viewChoices.find(
      (choice: { key: string }) => choice.key === "jipsa.view.glancePeriod",
    ).place,
  );
});

test("the screens and the document frame ask commandKey whether the command key is held instead of deciding it again", () => {
  const app = join(__dirname, "../../../apps/desktop");
  for (const file of readdirSync(app, { recursive: true }) as string[]) {
    if (!/\.(?:m?js|ts)$/.test(file)) continue;
    const source = ts.createSourceFile(
      file,
      readFileSync(join(app, file), "utf8"),
      ts.ScriptTarget.ES2022,
      true,
    );
    const visit = (node: ts.Node) => {
      if (
        (ts.isPropertyAccessExpression(node) && node.name.text === "metaKey") ||
        (ts.isStringLiteralLike(node) && node.text === "metaKey")
      ) {
        const negated =
          ts.isPrefixUnaryExpression(node.parent) &&
          node.parent.operator === ts.SyntaxKind.ExclamationToken;
        assert.ok(
          negated,
          file + " should ask commandKey: " + node.parent.getText(),
        );
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
});

test("every terminal on screen is built by createTerminal, so the side panel gets the same links and input handling as the center", () => {
  const root = join(__dirname, "../../apps/desktop/renderer"),
    files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? files(join(dir, entry.name))
          : entry.name.endsWith(".js")
            ? [join(dir, entry.name)]
            : [],
      );
  assert.deepEqual(
    files(root).flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/new Terminal\(/g)].map(() =>
        file.slice(root.length + 1).replaceAll("\\", "/"),
      ),
    ),
    ["terminal/index.js"],
  );
});

test("the preload and the main process name the same IPC channels, and documents and the screen name the same message keys", () => {
  const app = join(__dirname, "../../apps/desktop");
  const preload = readFileSync(join(app, "preload/index.js"), "utf8");
  const main = readdirSync(join(app, "main"))
    .map((file) => readFileSync(join(app, "main", file), "utf8"))
    .join("\n");
  const channels = (text: string, call: RegExp) =>
    [...new Set([...text.matchAll(call)].map((m) => m[1]))].sort();
  assert.deepEqual(
    channels(preload, /ipcRenderer\.(?:invoke|send|sendSync)\(\s*"([^"]+)"/g),
    channels(main, /ipcMain\.(?:handle|on)\(\s*"([^"]+)"/g),
  );
  assert.deepEqual(
    channels(main, /webContents\.send\(\s*"([^"]+)"/g),
    channels(preload, /ipcRenderer\.on\(\s*"([^"]+)"/g),
  );
  const source = join(__dirname, "../../../apps/desktop/renderer");
  const renderer = (readdirSync(source, { recursive: true }) as string[])
    .filter((file) => /\.m?js$/.test(file))
    .map((file) => readFileSync(join(source, file), "utf8"))
    .join("\n");
  const sent = /postMessage\(\s*\{\s*(jipsa[A-Z]\w+)/g,
    read = /data\?\.(jipsa[A-Z]\w+)/g;
  assert.deepEqual(channels(main, sent), channels(renderer, read));
  assert.deepEqual(channels(renderer, sent), channels(main, read));
  assert.ok(channels(main, sent).length && channels(main, read).length);
});

test("the renderer sends only requests the request table defines", () => {
  const root = join(__dirname, "../../apps/desktop/renderer");
  for (const file of readdirSync(root, { recursive: true }) as string[])
    if (/\.m?js$/.test(file))
      for (const [, action] of readFileSync(join(root, file), "utf8").matchAll(
        /\brpc\(\s*"([a-z_]+)"/g,
      ))
        assert.ok(
          Object.hasOwn(requests, action),
          `${file} sends unknown request ${action}`,
        );
});
test("every daily report kind has a body on the daily report screen", () => {
  const { reportBodies } = loadRendererModule("daily.js", {
    "./common.js": { exposeToScripts: () => {} },
    "./i18n.js": {},
    "./macros/index.js": {},
    "./memos/index.js": {},
    "./packages/contracts/shared.js": contractsShared,
    "./packages/documents/shared.js": {},
    "./tasks/decisions.js": {},
    "./tasks/index.js": {},
    "./tasks/card-parts.js": {},
    "./packages/tasks/shared.js": {},
    "./terminal/index.js": {},
    "./links.js": {},
    "./conversations/names.js": {},
    "./time.js": {},
  });
  assert.deepEqual(
    Object.keys(reportBodies).sort(),
    [...contractsShared.reportKinds].sort(),
  );
});
