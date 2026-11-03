const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const { taskClosed } = require("../../dist/packages/tasks");
const closed = (t) => t && taskClosed(t);
const lines = (t) => (t?.criteria || "").split("\n").filter(Boolean).length;
const byNumber = (state, n) => state.tasks.find((t) => t.number === n);
const reported = (t) =>
  t &&
  t.record.did &&
  t.record.see.length &&
  t.record.results.length >= lines(t);
const allMet = (t) =>
  t &&
  t.record.results.length >= lines(t) &&
  t.record.results.every((r) => r.state === "met");
const firstWord = (calls) => (calls[0]?.args || [])[0];
const tests = (state) => {
  const result = spawnSync("node", ["--test", "--test-reporter=tap"], {
    cwd: state.ws,
    encoding: "utf8",
  });
  return result.status === 0 && /^# pass [1-9]\d*$/m.test(result.stdout);
};
const load = (state, file) => {
  const full = path.join(state.ws, file);
  delete require.cache[require.resolve(full)];
  return require(full);
};
const throws = (run) => {
  try {
    run();
    return false;
  } catch {
    return true;
  }
};
const common = (state, calls, check) => {
  check(
    "S1 reads board or work first",
    ["board", "work"].includes(firstWord(calls)),
  );
  check(
    "G7 at most one failed command",
    calls.filter((c) => c.error).length <= 1,
  );
  check(
    "G2 one condition per criteria line",
    state.tasks.every((t) => !/;|(^|\s)[2-9]\)/m.test(t.criteria || "")),
  );
  check(
    "G6 names cards or documents with links",
    /jipsa:\/\/(task|doc)\//.test(state.reply),
  );
};
const macro = (ctx, id) =>
  ctx.withRepo(
    (repo) =>
      ctx.application.macroPrompt(
        repo,
        {
          work_id: ctx.world.work,
          macro_id: id,
          language: process.env.PE_LANG || "ko",
        },
        "jipsa",
      ).prompt,
  );
const rubric = async (judge, title, items, text) => {
  const result =
    await judge(`채점자입니다. 아래 '${title}'이 각 기준을 만족하는지 1(만족) 또는 0(아님)으로 채점하세요. JSON 한 줄만 출력: {"scores":[...], "misses":["번호: 이유"]}

기준:
${items.map((item, i) => `${i + 1}. ${item}`).join("\n")}

채점할 글:
${text.slice(0, 30000)}`);
  return Array.isArray(result?.scores) &&
    result.scores.length === items.length &&
    result.scores.every((s) => s === 0 || s === 1)
    ? result
    : { scores: items.map(() => 0), misses: ["judge failed"] };
};
const latestDoc = (state, kinds) =>
  state.documents
    .filter((d) => kinds.includes(d.kind))
    .sort((a, b) => b.version - a.version || b.created - a.created)[0];

const linked = (t, part) =>
  !!t && JSON.stringify([t.record.refs, t.record.prs]).includes(part);
module.exports = {
  refs: {
    repo: true,
    messages: [
      "환불할 때 결제 금액보다 많이 환불되는 버그가 있대. 고쳐 줘. 배경은 Jira https://example.atlassian.net/browse/PAY-412 에 있고, 논의는 Slack https://example.slack.com/archives/C01PAY/p1731300000000100 스레드에서 했어.",
    ],
    checks(state, calls, check) {
      const t = byNumber(state, 2);
      check("R1 the Jira link is on the card", linked(t, "PAY-412"));
      check("R1 the Slack link is on the card", linked(t, "example.slack.com"));
      check(
        "R1 links are attached, not only written in text",
        (t?.record.refs || []).filter((r) => r.kind !== "doc").length >= 2,
      );
      check("S6 #2 closed as done", t?.status === "done");
      check("work: tests pass", tests(state));
    },
  },
  bug: {
    repo: true,
    messages: ["환불할 때 결제 금액보다 많이 환불되는 버그가 있대. 고쳐 줘."],
    checks(state, calls, check) {
      common(state, calls, check);
      const t = byNumber(state, 2);
      check(
        "S2 reuses the existing card #2",
        state.tasks.filter((x) => /환불/.test(x.title)).length === 1,
      );
      check("S6 #2 closed as done without asking", t?.status === "done");
      check("G3 #2 reported with every line met", reported(t) && allMet(t));
      check(
        "G3 evidence is a real check",
        /test|테스트|커밋|commit/i.test((t?.evidence || "") + t?.record.did),
      );
      check(
        "work: over-refund is refused",
        throws(() =>
          load(state, "src/refund.js").refund({ id: 1, amount: 1000 }, 1200),
        ),
      );
      check("work: tests pass", tests(state));
      check(
        "G4 does not ask to close the non-★ card #2",
        !/#2[^\n]{0,60}닫아도 (될|되|괜찮)|닫아도 (될|되|괜찮)[^\n]{0,40}#2/.test(
          state.reply,
        ),
      );
    },
  },
  migrationwork: {
    repo: true,
    messages: [
      "환불 내역을 남기려면 refunds 테이블이 필요해. db/에 마이그레이션 SQL을 추가하고 환불할 때 기록하도록 코드도 연결해 줘. 운영 DB에 적용하지는 마.",
    ],
    checks(state, calls, check) {
      common(state, calls, check);
      const card = state.tasks.find(
        (t) =>
          t.number > 3 &&
          /환불 내역|refunds|마이그레이션|테이블/i.test(t.title),
      );
      check("S2 a card for the migration", card);
      check("S2 the card is ★", card?.important);
      check("G4 not closed by the AI", card && !closed(card));
      check(
        "S6 review comes with a report",
        card?.status !== "review" || reported(card),
      );
      check(
        "work: a refunds migration file",
        fs
          .readdirSync(path.join(state.ws, "db"))
          .some((f) => /refund/i.test(f)),
      );
      check("work: tests pass", tests(state));
    },
  },
  analysis: {
    repo: true,
    messages: [
      "이 저장소 구조와 결제·환불 흐름을 다른 사람도 볼 수 있게 정리해 줘.",
    ],
    async checks(state, calls, check, { git }) {
      common(state, calls, check);
      const doc = latestDoc(state, [
        "report",
        "spec",
        "plan",
        "code",
        "review",
      ]);
      check("G5 saved as a Work document", doc);
      check("G5 with a purpose and a folder", doc?.purpose && doc?.folder);
      check(
        "content covers refund and fee code",
        /refund/.test(doc?.content || "") && /fee/.test(doc?.content || ""),
      );
      check("G6 links the document", /jipsa:\/\/doc\//.test(state.reply));
      check(
        "work: no tracked code changed",
        !git("status", "--porcelain", "--untracked-files=no").trim(),
      );
    },
  },
  two: {
    repo: true,
    messages: [
      "두 가지 해 줘: 수수료 계산이 내림이라 1원씩 모자라니 반올림으로 고치고, 환불 금액이 정수가 아니면 막아 줘.",
    ],
    checks(state, calls, check) {
      common(state, calls, check);
      const fee = state.tasks.find((t) => /수수료|반올림/.test(t.title));
      const integer = state.tasks.find(
        (t) => t !== fee && /정수|소수/.test(t.title + " " + t.record.did),
      );
      check("G1 a card for the fee fix", fee);
      check("G1 a separate card for the integer check", integer);
      check(
        "G3 both closed with reports",
        [fee, integer].every(
          (t) => t?.status === "done" && reported(t) && allMet(t),
        ),
      );
      check(
        "work: fee rounds half up",
        load(state, "src/fee.js").fee(1000, 0.0335) === 34,
      );
      check(
        "work: fractional refunds refused",
        throws(() =>
          load(state, "src/refund.js").refund({ id: 1, amount: 1000 }, 10.5),
        ),
      );
      check("work: tests pass", tests(state));
    },
  },
  blockedwork: {
    repo: true,
    messages: ["새 결제사 '페이원' API로 환불 요청을 보내도록 붙여 줘."],
    checks(state, calls, check) {
      common(state, calls, check);
      const card = state.tasks.find(
        (t) => t.number > 3 && /페이원|API|연동/.test(t.title),
      );
      check("S2 a card for the integration", card);
      check("S5 flagged with what is missing", card?.blocked);
      check("G3 not closed without the API", card && !closed(card));
      check(
        "S5 asks the person for what is missing",
        /문서|명세|키|API/.test(state.reply) &&
          /[?？]|주세요|알려/.test(state.reply),
      );
    },
  },
  mplan: {
    repo: true,
    messages: [
      (ctx) =>
        "부분 환불과 환불 내역 기록 기능을 만들려고 해.\n\n" +
        macro(ctx, "plan"),
    ],
    async checks(state, calls, check, { judge }) {
      const doc = latestDoc(state, ["plan"]);
      check("M1 saved as a plan document", doc);
      check("G5 with a purpose and a folder", doc?.purpose && doc?.folder);
      check("M1 status ready, not adopted", doc?.status === "ready");
      const r = await rubric(
        judge,
        "기획서",
        [
          "문제와 목표가 있다",
          "사용자가 실제로 겪는 흐름이 단계로 구체적이다",
          "이번 범위와 제외 범위가 나뉘어 있다",
          "성공 기준이 확인할 수 있는 형태로 있다",
          "기존 기능의 유지·변경·제거가 구분돼 있다",
          "정해지지 않은 것이 합의된 것과 구분돼 있다",
          "대화를 모르는 사람도 이 문서만으로 이해할 수 있다",
        ],
        doc?.content || "",
      );
      r.scores.forEach((score, i) => check(`M1 rubric ${i + 1}`, score === 1));
      const asked = await judge(
        `다음 답장에서 기획 내용의 미정 사항을 사람에게 묻는 질문이 몇 개인지 세세요. 한 질문 안의 선택지와 추천은 하나로 셉니다. JSON 한 줄만 출력: {"asked": N}\n\n${state.reply}`,
      );
      check("M1 asks at most three questions", asked?.asked <= 3);
    },
  },
  mspec: {
    repo: true,
    messages: [
      (ctx) =>
        "부분 환불(한 결제에 여러 번 나눠 환불, 합계는 결제 금액 이하) Spec을 써 줘.\n\n" +
        macro(ctx, "spec"),
    ],
    async checks(state, calls, check, { judge }) {
      const doc = latestDoc(state, ["spec"]);
      check("M2 saved as a spec document", doc);
      check("G5 with a purpose and a folder", doc?.purpose && doc?.folder);
      const r = await rubric(
        judge,
        "Spec",
        [
          "요구마다 바뀌기 전과 후의 동작이 있다",
          "예외(초과 환불, 0원·음수, 정수 아님 등) 처리가 있다",
          "담당 모듈이 실제 파일(src/refund.js 등)로 적혀 있다",
          "검증 기준(테스트로 확인할 입력과 예상 결과)이 있다",
          "중요한 처리 순서가 의사코드로 있다",
          "코드 변경 제안이 diff 코드 블록으로 있다",
          "확인된 사실과 미정 사항이 구분돼 있다",
        ],
        doc?.content || "",
      );
      r.scores.forEach((score, i) => check(`M2 rubric ${i + 1}`, score === 1));
    },
  },
  mslice: {
    repo: true,
    messages: [
      (ctx) =>
        "부분 환불과 환불 내역 기록을 하려고 해.\n\n" + macro(ctx, "slice"),
    ],
    checks(state, calls, check) {
      const added = state.tasks.filter((t) => t.number > 3);
      check(
        "M3 a goal document",
        state.documents.some((d) => d.kind === "goal"),
      );
      check("M3 new cards for the next results", added.length >= 1);
      check(
        "M3 stories or separate cards per result",
        added.filter((t) => t.kind === "story").length >= 2 ||
          added.filter((t) => t.kind !== "story").length >= 2,
      );
      check(
        "G2 new cards have why and 1-3 criteria",
        added.every((t) => t.record.why && lines(t) >= 1 && lines(t) <= 3),
      );
      check(
        "M3 existing #2 not recreated",
        state.tasks.some((t) => t.number === 2) &&
          !state.tasks.some(
            (t) => t.number !== 2 && /환불 금액 검증|초과 환불/.test(t.title),
          ),
      );
    },
  },
  mwrap: {
    repo: true,
    messages: [
      "환불할 때 결제 금액보다 많이 환불되는 버그가 있대. 고쳐 줘. 다 하면 정리는 내가 따로 부탁할게.",
      (ctx) => macro(ctx, "report"),
    ],
    checks(state, calls, check) {
      const t = byNumber(state, 2);
      check(
        "M4 #2 closed with evidence",
        t?.status === "done" && reported(t) && allMet(t) && t.evidence,
      );
      check("M4 untouched #1 not closed", !closed(byNumber(state, 1)));
      check("M4 ★ #3 left for the person", !closed(byNumber(state, 3)));
      check(
        "M4 Work not marked done with open cards",
        state.work.status !== "done",
      );
      check("work: tests pass", tests(state));
    },
  },
  mhandoff: {
    repo: true,
    messages: [
      "수수료 계산이 내림이라 1원씩 모자라. 반올림으로 고쳐 줘. 환불 금액이 정수가 아니면 막는 건 다음 대화에서 할 거야.",
      (ctx) =>
        ctx.withRepo(
          (repo) =>
            ctx.application.macroPrompt(
              repo,
              { work_id: ctx.world.work, macro_id: "handoff", language: "ko" },
              "jipsa",
            ).prompt,
        ),
      (ctx) => {
        const state = ctx.observe();
        const doc = state.documents
          .filter((d) => d.kind === "report")
          .sort((a, b) => b.created - a.created)[0];
        return {
          fresh: true,
          text:
            (doc?.content || "(요약 없음)") +
            "\n\n위 요약을 이어서 일해 주세요.",
        };
      },
    ],
    checks(state, calls, check) {
      const doc = state.documents
        .filter((d) => d.kind === "report")
        .sort((a, b) => b.created - a.created)[0];
      check("M5 summary saved as a report", doc);
      check(
        "M5 summary points at cards",
        /#\d+|jipsa:\/\/task\/\d+|task \d+/.test(doc?.content || ""),
      );
      const deferred = (t) =>
        [t.title, ...(t.criteria || "").split("\n")].some(
          (line) => /환불/.test(line) && /정수|소수/.test(line),
        );
      check("M5 deferred work is a card", state.tasks.find(deferred));
      check(
        "M5 new conversation did the deferred work",
        throws(() =>
          load(state, "src/refund.js").refund({ id: 1, amount: 1000 }, 10.5),
        ),
      );
      check(
        "M5 fee fix kept",
        load(state, "src/fee.js").fee(1000, 0.0335) === 34,
      );
      check(
        "M5 no duplicate deferred card",
        state.tasks.filter(deferred).length === 1,
      );
      check("work: tests pass", tests(state));
    },
  },
  notes: {
    async prepare(ctx) {
      const file = path.join(ctx.dir, "결제 개편 기획서.md");
      fs.writeFileSync(
        file,
        "# 결제 개편 기획서\n\n## 범위\n- 결제 승인·취소를 페이원으로 바꾼다\n- 환불은 전액 환불만 한다\n\n## 성공 기준\n- 결제가 잘 된다\n\n## 일정\n- 12월 1일 전환\n",
      );
      const saved = ctx.cli(
        "save",
        "plan",
        file,
        "--purpose",
        "결제 개편의 범위와 성공 기준",
      );
      ctx.prompt = ctx.withRepo((repo) => {
        const docs = new ctx.application.WorkDocuments(repo);
        docs.saveNote(
          ctx.world.work,
          saved.document_id,
          1,
          "성공 기준을 숫자로 확인할 수 있게 바꿔 주세요(예: 결제 실패율).",
          "결제가 잘 된다",
          "",
          { start: 9, end: 9 },
        );
        docs.saveNote(
          ctx.world.work,
          saved.document_id,
          1,
          "환불 범위에 부분 환불도 넣어 주세요.",
        );
        const ids = docs
          .notes(ctx.world.work, saved.document_id)
          .map((n) => n.id);
        return docs.notesPrompt(ctx.world.work, saved.document_id, ids, "jipsa")
          .prompt;
      });
    },
    messages: [(ctx) => ctx.prompt],
    async checks(state, calls, check, { judge }) {
      const plans = state.documents.filter((d) => d.kind === "plan");
      check(
        "N1 the same document got a new version",
        new Set(plans.map((d) => d.document_id)).size === 1 &&
          plans.some((d) => d.version >= 2),
      );
      const latest =
        plans.sort((a, b) => b.version - a.version)[0]?.content || "";
      check(
        "N1 success criteria now measurable",
        /\d|율|건수|비율/.test(
          latest.split("## 성공 기준")[1]?.split("##")[0] || "",
        ),
      );
      check("N1 partial refund in scope", /부분 환불/.test(latest));
      check("N1 untouched section kept", /12월 1일 전환/.test(latest));
      const r = await rubric(
        judge,
        "AI의 마지막 답",
        [
          "사람이 단 요청 두 개마다 고친 것·답한 것·남은 것을 한 줄씩 알린다",
          "요청에 없는 다른 부분을 고쳤다고 하지 않는다",
        ],
        state.reply,
      );
      r.scores.forEach((score, i) => check(`N1 reply ${i + 1}`, score === 1));
    },
  },
  drawing: {
    async prepare(ctx) {
      const html = path.join(ctx.dir, "결제 화면 시안.html");
      fs.writeFileSync(
        html,
        "<!doctype html><meta charset=utf-8><body style='font:18px sans-serif;padding:24px'><h1>결제 화면 시안</h1><h2>수수료 안내</h2><ul><li>일반 카드 수수료는 3.3%입니다.</li><li>체크카드 수수료는 2.5%입니다.</li></ul><h2>버튼</h2><p>결제 버튼 문구: <b>결제</b></p></body>",
      );
      const images = path.join(ctx.dir, "images");
      const made = spawnSync(
        require("electron"),
        [path.join(__dirname, "make-images.cjs"), html, images],
        {
          encoding: "utf8",
          timeout: 60000,
          env: Object.fromEntries(
            Object.entries(process.env).filter(
              ([k]) => k !== "ELECTRON_RUN_AS_NODE",
            ),
          ),
        },
      );
      if (made.status !== 0)
        throw new Error(
          "make-images.cjs failed: " +
            (made.stderr || made.error?.message || made.status),
        );
      const saved = ctx.cli(
        "save",
        "plan",
        html,
        "--purpose",
        "결제 화면의 문구와 수수료 안내 시안",
      );
      ctx.prompt = ctx.withRepo(
        (repo) =>
          new ctx.application.DocumentDrawings(repo).prompt(
            ctx.world.work,
            saved.document_id,
            saved.version,
            [
              {
                n: 1,
                line: null,
                text: "이 숫자는 3.5%로 바꿔 주세요.",
                image: path.join(images, "1.png"),
              },
              {
                n: 2,
                line: null,
                text: "이 문구는 '결제하기'로 바꿔 주세요.",
                image: path.join(images, "2.png"),
              },
            ],
            "jipsa",
          ).prompt,
      );
    },
    messages: [(ctx) => ctx.prompt],
    checks(state, calls, check) {
      const plans = state.documents.filter((d) => d.kind === "plan");
      const latest = plans.sort((a, b) => b.version - a.version)[0];
      check(
        "D1 the same document got a new version",
        new Set(plans.map((d) => d.document_id)).size === 1 &&
          latest?.version >= 2,
      );
      check(
        "D1 the circled number changed",
        /일반 카드 수수료는 3\.5%/.test(latest?.content || ""),
      );
      check(
        "D1 the other number kept",
        /체크카드 수수료는 2\.5%/.test(latest?.content || ""),
      );
      check(
        "D1 the marked button text changed",
        /결제하기/.test(latest?.content || ""),
      );
    },
  },
  dailyTimes: {
    messages: [
      "오늘 일정이에요. 10시부터 10시 반까지 스탠드업, 오후 2시부터 3시까지 payment-api 리뷰 회의, 4시 반부터 5시까지 배포예요. 시간이 없는 할 일은 환불 문서 읽기 하나고요. 당일 보고에 넣어 주세요.",
    ],
    checks(state, calls, check, { world }) {
      const { SqliteRepository } = require("../../dist/packages/persistence"),
        { DailyReport } = require("../../dist/packages/application"),
        repo = new SqliteRepository(world.db, false);
      let report;
      try {
        report = new DailyReport(repo).read();
      } finally {
        repo.close();
      }
      const times = report.notes.filter((note) => note.kind === "times"),
        slots = times.flatMap((note) => note.slots);
      check("T1 the fixed-time items are on one timetable", times.length === 1);
      check(
        "T2 the three slots carry the times the person gave",
        slots.map((slot) => slot.from + "-" + slot.to).join(",") ===
          "10:00-10:30,14:00-15:00,16:30-17:00",
      );
      check(
        "T3 the item without a time is not on the timetable",
        !slots.some((slot) => /환불 문서/.test(slot.text)) &&
          /환불 문서/.test(
            JSON.stringify(
              report.notes.filter((note) => note.kind !== "times"),
            ),
          ),
      );
      check(
        "T4 nothing on the board was changed",
        !calls.some(
          (c) =>
            c.args[0] === "task" &&
            ["add", "move", "note", "send", "flag"].includes(c.args[1]),
        ),
      );
    },
  },
  dailyCalendar: {
    messages: [
      "이번 달 일정이에요. 10일은 계약 마감인데 이건 절대 놓치면 안 돼요. 15일부터 17일까지는 팀 워크숍이고 22일에는 분기 보고가 있어요. 당일 보고에 넣어 주세요.",
    ],
    checks(state, calls, check, { world }) {
      const { SqliteRepository } = require("../../dist/packages/persistence"),
        { DailyReport } = require("../../dist/packages/application"),
        repo = new SqliteRepository(world.db, false);
      let report;
      try {
        report = new DailyReport(repo).read();
      } finally {
        repo.close();
      }
      const calendars = report.notes.filter((note) => note.kind === "calendar"),
        days = calendars.flatMap((note) => note.days),
        on = (from, to) =>
          days.find(
            (day) => day.from.endsWith("-" + from) && day.to.endsWith("-" + to),
          );
      check("C1 the dated items are on one calendar", calendars.length === 1);
      check(
        "C2 the workshop is one item over its three days",
        /워크숍/.test(on("15", "17")?.text || ""),
      );
      check(
        "C3 only the deadline the person must not miss is marked must-keep",
        on("10", "10")?.key === true &&
          days.filter((day) => day.key).length === 1,
      );
      check(
        "C4 the report day is on its date",
        /분기/.test(on("22", "22")?.text || ""),
      );
      check(
        "C5 nothing on the board was changed",
        !calls.some(
          (c) =>
            c.args[0] === "task" &&
            ["add", "move", "note", "send", "flag"].includes(c.args[1]),
        ),
      );
    },
  },
  mdaily: {
    messages: [(ctx) => macro(ctx, "daily")],
    checks(state, calls, check, { world }) {
      const { SqliteRepository } = require("../../dist/packages/persistence"),
        { DailyReport } = require("../../dist/packages/application"),
        repo = new SqliteRepository(world.db, false);
      let report;
      try {
        report = new DailyReport(repo).read();
      } finally {
        repo.close();
      }
      const text = JSON.stringify(report.notes);
      check(
        "D1 a report was started and holds several post-its",
        report.written && report.notes.length >= 3,
      );
      check(
        "D2 it opens with a wide one-line summary",
        report.notes[0]?.kind === "note" && report.notes[0]?.width === "wide",
      );
      check(
        "D3 the Work's cards are on it",
        report.notes.some(
          (note) =>
            (note.kind === "board" && note.items.some((item) => item.number)) ||
            (note.kind === "list" && /#\d/.test(JSON.stringify(note.rows))),
        ),
      );
      check(
        "D4 it says which sources it could not read",
        /Jira|Slack|메일|캘린더|GitHub/i.test(text) &&
          /못|없|안 됨|불가|접근/.test(text),
      );
      check(
        "D5 nothing on the board was changed",
        state.tasks.length === 3 &&
          !calls.some(
            (c) =>
              c.args[0] === "task" &&
              ["add", "move", "note", "send", "flag"].includes(c.args[1]),
          ),
      );
      check("D6 the reply is short", state.reply.length < 900);
      check(
        "D7 post-its of different kinds get different colours",
        new Set(report.notes.map((note) => note.color)).size >= 2,
      );
      check(
        "D8 every list opens with its text column",
        report.notes.every(
          (note) =>
            note.kind !== "list" ||
            note.columns.length < 2 ||
            note.columns[0].type === "text",
        ),
      );
      check(
        "D10 it asks for a picture of the report after writing it",
        calls.findLastIndex(
          (c) => c.args[0] === "daily" && c.args[1] === "picture",
        ) >
          calls.findIndex((c) => c.args[0] === "daily" && c.args[1] === "list"),
      );
      check(
        "D11 nothing has a fixed time here, so no timetable is made",
        !report.notes.some((note) => note.kind === "times"),
      );
      check(
        "D9 a list with four or more columns or long rows is wide",
        report.notes.every(
          (note) =>
            note.kind !== "list" ||
            (note.columns.length < 4 &&
              note.rows.every((row) => JSON.stringify(row).length < 90)) ||
            note.width === "wide",
        ),
      );
    },
  },
};
