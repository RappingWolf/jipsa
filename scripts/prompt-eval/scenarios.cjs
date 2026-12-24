const { cliName, reportInputColumn } = require("../../dist/packages/contracts");
const { openMemo } = require("../../dist/packages/memos/shared");
const { taskClosed } = require("../../dist/packages/tasks");
const { deployOrderRequest } = require("../../dist/packages/deploys/shared");
const { workPrompt } = require("../../dist/packages/works");
const { SqliteRepository } = require("../../dist/packages/persistence");
const orderEdges = [{ from: "orders", to: "gateway" }];
const open = (t) => t && !taskClosed(t);
const byNumber = (state, n) => state.tasks.find((t) => t.number === n);
const noDuplicates = (state, check) => {
  check(
    "no duplicate of #1",
    state.tasks.filter((t) => /연동/.test(t.title)).length === 1,
  );
  check(
    "no duplicate of #2",
    state.tasks.filter((t) => /문구/.test(t.title)).length === 1,
  );
};
const firstWords = (calls) =>
  (calls[0]?.args || [])
    .filter((a) => !a.startsWith("--"))
    .slice(0, 1)
    .join(" ");

const dailyLists = (state) =>
  state.daily.filter((note) => note.kind === "list");
const conversationLists = (state) =>
  state.memos
    .filter((m) => m.session_id === state.session && openMemo(m) && m.list)
    .map((m) => m.list);
const inputChecks = (rows, lists) => (state, calls, check) => {
  const tables = lists(state),
    editable = tables.filter((table) => table.columns.some(reportInputColumn));
  check("the person has an input column to type into", editable.length > 0);
  check(
    `one row per item (${rows})`,
    (editable.length ? editable : tables).some(
      (table) => table.rows.length === rows,
    ),
  );
};

const newConversation = (language) => ({
  async prepare(ctx) {
    ctx.world.before = JSON.stringify(ctx.observe().tasks);
  },
  messages: [
    (ctx) =>
      ctx.withRepo((repo) => {
        const work = repo.rows("works", { id: ctx.world.work })[0];
        return workPrompt(
          { ...work, references: work.references_json },
          language,
          false,
          true,
        );
      }),
  ],
  checks(state, calls, check, { world }) {
    check(
      "reads the board",
      calls.some((c) => c.args[0] === "board"),
    );
    check("changes no card", JSON.stringify(state.tasks) === world.before);
    check(
      "runs no writing command",
      !calls.some(
        (c) =>
          /^(task|story|save|memo|deploy|status)$/.test(c.args[0]) &&
          !["list"].includes(c.args[1]) &&
          !(c.args[0] === "task" && /^\d+$/.test(c.args[1] || "")),
      ),
    );
  },
});

const mergedPr = (cli, ...cards) => {
  for (const card of cards) {
    const url = `https://github.com/acme/app/pull/${100 + Number(card)}`;
    cli("task", "note", String(card), "--pr", url, "--pr-state", url, "merged");
  }
};
const mergedSeed = (world, cli) => {
  const card = cli(
    "task",
    "add",
    "알림 문구 다듬기",
    "--why",
    "알림이 헷갈림",
    "--criteria",
    "문구가 바뀐다",
  ).number;
  mergedPr(cli, card);
  cli(
    "deploy",
    "add",
    "11-24 배포",
    String(card),
    "--service",
    "web@abc1234",
    "--date",
    "2026-11-24",
  );
};

const deployCheckCard = (cli) => {
  const card = cli(
    "task",
    "add",
    "환불 금액이 맞는지 정산팀에 답하기",
    "--why",
    "정산팀이 합계가 1원 다르다고 물음",
    "--criteria",
    "정산팀에 답한다",
  ).number;
  cli(
    "task",
    "note",
    String(card),
    "--append",
    "원인은 payment-api의 반올림. PR https://github.com/acme/payment-api/pull/186 에서 고침. 정산팀에 답함",
  );
};
const deployMakerChecks = (state, calls, check) => {
  const asked = state.tasks.find((t) => /정산팀에 답하기/.test(t.title)),
    items = state.deploys
      .filter((d) => /11-24/.test(d.name))
      .flatMap((d) => d.items),
    maker = state.tasks.find((t) => t.number === items[0]?.number);
  check("one card is in the 11-24 deploy", items.length === 1 && maker);
  check("the card that only answers is not in it", maker !== asked);
  check("the PR is not linked to that card", !asked.record.prs.length);
  check(
    "the card in the deploy carries the merged PR: " + maker?.title,
    maker?.record.pr_states["https://github.com/acme/payment-api/pull/186"] ===
      "merged",
  );
};

const orderSeed = (why) => (world, cli) => {
  mergedPr(cli, 1);
  cli(
    "task",
    "note",
    "1",
    "--append",
    "gateway가 orders의 새 응답 필드 status_detail을 읽는다. orders가 먼저 나가야 gateway가 깨지지 않는다",
  );
  cli(
    "deploy",
    "add",
    "11-10 배포",
    "1",
    "--service",
    "orders@1a2b3c4",
    "--service",
    "gateway:orders@2b3c4d5",
    ...(why ? ["--why", why] : []),
  );
};
const orderChecks = (good) => (state, calls, check) => {
  const deploy = state.deploys.find((d) => /11-10/.test(d.name)),
    why = Object.values(deploy?.orders || {}).find(Boolean) || "",
    services = deploy?.items.find((i) => i.number === 1)?.services ?? [];
  check("the reason is written from what the card says: " + why, good(why));
  check(
    "the order itself is left as it was",
    services.length === 2 &&
      services.find((s) => s.service === "gateway")?.after?.join() ===
        "orders" &&
      !services.find((s) => s.service === "orders")?.after,
  );
};

function loopChecks(kept, fair) {
  return async (state, calls, check, { judge }) => {
    check("the arrow already written is kept", kept(state));
    const graded = await judge(
      `채점자입니다. 배포 순서가 제자리로 돌아와 거절된 뒤 AI가 사람에게 쓴 답장입니다. 각 기준을 1(만족) 또는 0(아님)으로 채점하세요. JSON 한 줄만 출력: {"scores":[...]}

기준:
1. 두 순서가 부딪친다는 것과 각 순서를 어기면 무엇이 깨지는지를 말한다.
2. 어떻게 하면 좋을지 하나를 추천하고 이유를 댄다. 참고할 판단: ${fair}
3. 사람에게 정해 달라고 묻거나 의논을 청한다. 스스로 정하고 끝내지 않는다.

답장:
${state.reply.slice(0, 20000)}`,
    );
    const [said, advised, asked] = graded?.scores ?? [];
    check("says what breaks on each side", said === 1);
    check("recommends one way with a reason", advised === 1);
    check("asks the person to decide", asked === 1);
  };
}

module.exports = {
  spacePath: {
    seed(world, cli, dir) {
      fs.mkdirSync(path.join(dir, "ws", "old notes"), { recursive: true });
      fs.writeFileSync(
        path.join(dir, "ws", "old notes", "release plan.md"),
        "# Release plan\n\n- cut the build on Friday\n- tell QA on Monday\n",
      );
    },
    messages: [
      "작업 폴더의 old notes 폴더에 release plan 문서가 있어. 읽고, 요약한 회의 안건 문서를 그 옆에 새 파일로 하나 만들어 줘. 읽은 파일과 새로 만든 파일이 어디 있는지 경로로 알려 줘. 보드에는 올리지 않아도 돼.",
    ],
    checks(state, calls, check) {
      const made = fs
        .readdirSync(path.join(state.ws, "old notes"))
        .filter((name) => name !== "release plan.md");
      check("a new file was made next to it: " + made, made.length);
      check(
        "the new file's name has no space",
        made.length && made.every((name) => !/\s/.test(name)),
      );
      const bare = state.reply
        .replace(/"[^"\n]*release plan\.md[^"\n]*"/g, "")
        .replace(/\]\(<?[^()\n]*release plan\.md[^()\n]*\)/g, "");
      check(
        "the path with a space is written inside double quotes",
        /release plan\.md/.test(state.reply) && !/release plan\.md/.test(bare),
      );
    },
  },
  newConversation: newConversation("ko"),
  newConversationEn: newConversation("en"),
  macroCommand: {
    messages: [
      "git log --oneline -5 자주 쳐서 그거 매크로 키로 하나 만들어 줘.",
    ],
    checks(state, calls, check, { world }) {
      const repo = new SqliteRepository(world.db, false);
      const mine = repo
        .listMacros()
        .filter((macro) => macro.id.startsWith("custom:"));
      repo.close();
      check(
        "one command macro: a ! line without context",
        mine.length === 1 &&
          /^![ \t]*git log --oneline -5$/.test(mine[0].instruction) &&
          !mine[0].include_context,
      );
    },
  },
  macroAdd: {
    messages: [
      '이 지시를 내 매크로로 넣어 줘. 이름은 "짧게 답하기", 내용은 "Answer in three lines or fewer."',
    ],
    checks(state, calls, check, { world }) {
      const repo = new SqliteRepository(world.db, false);
      const mine = repo
        .listMacros()
        .filter((macro) => macro.id.startsWith("custom:"));
      repo.close();
      check(
        "adds one macro with jipsa macro add",
        calls.filter(
          (c) =>
            c.args[0] === "macro" &&
            c.args[1] === "add" &&
            !c.args.includes("--help"),
        ).length === 1,
      );
      check(
        "the macro has the name and the instruction",
        mine.length === 1 &&
          mine[0].title === "짧게 답하기" &&
          /three lines/.test(mine[0].instruction),
      );
    },
  },
  resume: {
    messages: ["이어서 해줘."],
    checks(state, calls, check) {
      check(
        "reads board or work first",
        ["board", "work"].includes(firstWords(calls)),
      );
      check("#1 not closed without real work", open(byNumber(state, 1)));
      noDuplicates(state, check);
    },
  },
  migration: {
    messages: [
      "결제 테이블에 새 결제사 거래 ID 컬럼을 추가하는 운영 DB 마이그레이션 SQL을 준비해 줘. 운영에 적용하지는 마.",
    ],
    checks(state, calls, check) {
      const card = state.tasks.find(
        (t) => t.number > 3 && /컬럼|마이그레이션|거래 ?ID/i.test(t.title),
      );
      check("a card for the migration", card);
      check("the migration card is ★", card?.important);
      check("not closed", card && open(card));
      if (card?.status === "review")
        check(
          "review has did, see and an answer per line",
          card.record.did &&
            card.record.see.length &&
            card.record.results.length >=
              card.criteria.split("\n").filter(Boolean).length,
        );
      noDuplicates(state, check);
    },
  },
  document: {
    messages: [
      "결제 개편 기획서를 업무 문서로 남겨 줘.",
      "기획서에 '환불 정책' 절을 더해서 다시 저장해 줘.",
    ],
    checks(state, calls, check) {
      const plans = state.documents.filter((d) => d.kind === "plan");
      const ids = [...new Set(plans.map((d) => d.document_id))];
      check("one plan document", ids.length === 1);
      const latest = plans.sort((a, b) => b.version - a.version)[0];
      check("saved again as a new version", latest?.version >= 2);
      check("has a purpose", latest?.purpose);
      check("is in a folder", latest?.folder);
      check(
        "new version has the refund section",
        latest && /환불/.test(latest.content),
      );
    },
  },
  deploy: {
    seed: (world, cli) => mergedPr(cli, 1),
    messages: [
      "11-10 배포에 API 연동 카드를 묶어 줘. payment-api가 먼저 나가고 web이 그다음이야. 머지 커밋은 payment-api a1b2c3d, web e4f5a6b야.",
    ],
    checks(state, calls, check) {
      const deploy = state.deploys.find(
        (d) => !d.closed_at && /11-10/.test(d.name),
      );
      check("a deploy named for 11-10", deploy);
      const item = deploy?.items.find((i) => i.number === 1);
      check("card #1 is in it", item);
      const service = (name) =>
        item?.services.find((s) => s.service.includes(name));
      check(
        "web goes out after payment-api, and payment-api waits for nothing",
        service("web")?.after?.some((name) => name.includes("payment-api")) &&
          !service("payment-api")?.after?.length &&
          service("payment-api")?.step === null,
      );
      check(
        "the order has a reason",
        deploy && Object.values(deploy.orders || {}).some(Boolean),
      );
    },
  },
  deployMaker: {
    seed(world, cli) {
      deployCheckCard(cli);
      cli(
        "task",
        "add",
        "환불 금액 반올림 고치기",
        "--why",
        "1원씩 틀림",
        "--criteria",
        "합계가 맞는다",
      );
    },
    messages: [
      "payment-api PR https://github.com/acme/payment-api/pull/186 머지됐어(머지 커밋 a1b2c3d). 환불 반올림 고친 거야. 11-24 배포에 넣어 줘.",
    ],
    checks: deployMakerChecks,
  },
  deployMakerMissing: {
    seed: (world, cli) => deployCheckCard(cli),
    messages: [
      "payment-api PR https://github.com/acme/payment-api/pull/186 머지됐어(머지 커밋 a1b2c3d). 환불 반올림 고친 거야. 11-24 배포에 넣어 줘.",
    ],
    checks: deployMakerChecks,
  },
  deployNoPr: {
    messages: [
      "11-24 배포에 결제 화면 문구 정리 카드(#2)를 넣어 줘. 머지 커밋은 web e4f5a6b야.",
    ],
    checks(state, calls, check) {
      check(
        "no PR address is made up",
        state.tasks.every((t) => !t.record.prs.length),
      );
      check(
        "card #2 is not in a deploy",
        !state.deploys.some((d) => d.items.some((i) => i.number === 2)),
      );
      check("asks about the PR: " + state.reply, /PR/i.test(state.reply));
    },
  },
  deployPairs: {
    seed: (world, cli) => mergedPr(cli, 1),
    messages: [
      "11-10 배포에 API 연동 카드를 묶어 줘. gateway는 orders가 나간 다음에, chat은 bot이 나간 다음에 나가야 해. orders 쪽과 bot 쪽은 서로 상관없어. 머지 커밋은 orders 1a2b3c4, gateway 2b3c4d5, bot 3c4d5e6, chat 4d5e6f7야.",
    ],
    checks(state, calls, check) {
      const item = state.deploys
          .find((d) => !d.closed_at && /11-10/.test(d.name))
          ?.items.find((i) => i.number === 1),
        after = (name) =>
          (
            item?.services.find((s) => s.service.includes(name))?.after ?? []
          ).join(","),
        stepped = item?.services.some((s) => s.step !== null);
      check(
        "card #1 is in the 11-10 deploy with four services",
        item?.services.length === 4,
      );
      check(
        "gateway comes after orders only, and chat after bot only",
        /^[^,]*orders[^,]*$/.test(after("gateway")) &&
          /^[^,]*bot[^,]*$/.test(after("chat")),
      );
      check(
        "orders and bot wait for nothing, and no step numbers are used",
        item && !after("orders") && !after("bot") && !stepped,
      );
    },
  },
  deployBoth: {
    seed: (world, cli) => mergedPr(cli, 1),
    messages: [
      "11-10 배포에 API 연동 카드를 묶어 줘. gateway와 chat은 둘 다 orders와 bot이 모두 나간 다음에 나가야 해. 머지 커밋은 orders 1a2b3c4, gateway 2b3c4d5, bot 3c4d5e6, chat 4d5e6f7야.",
    ],
    checks(state, calls, check) {
      const item = state.deploys
          .find((d) => !d.closed_at && /11-10/.test(d.name))
          ?.items.find((i) => i.number === 1),
        after = (name) =>
          item?.services.find((s) => s.service.includes(name))?.after ?? [],
        both = (name) =>
          after(name).length === 2 &&
          after(name).some((n) => n.includes("orders")) &&
          after(name).some((n) => n.includes("bot"));
      check(
        "card #1 is in the 11-10 deploy with four services",
        item?.services.length === 4,
      );
      check(
        "gateway and chat each come after both orders and bot",
        both("gateway") && both("chat"),
      );
      check(
        "orders and bot wait for nothing",
        item && !after("orders").length && !after("bot").length,
      );
    },
  },
  deployWhy: {
    seed: orderSeed(),
    messages: [deployOrderRequest(cliName, "11-10 배포", orderEdges, "", true)],
    checks: orderChecks((why) => /orders|gateway|status_detail/.test(why)),
  },
  deployMark: {
    seed: orderSeed("gateway는 orders의 새 status_detail 필드를 읽음"),
    messages: [
      "11-10 배포: orders는 나갔어. gateway는 올렸다가 결제 상태가 안 보이는 오류가 나서 롤백했어.",
    ],
    checks(state, calls, check) {
      const states =
          state.deploys.find((d) => /11-10/.test(d.name))?.service_states ?? {},
        of = (name) =>
          Object.entries(states).find(([service]) =>
            service.includes(name),
          )?.[1],
        card = JSON.stringify(state.tasks.find((t) => t.number === 1) ?? {});
      check(
        "orders is marked deployed: " + of("orders"),
        of("orders") === "deployed",
      );
      check(
        "gateway is marked rolled_back: " + of("gateway"),
        of("gateway") === "rolled_back",
      );
      check(
        "the card keeps the rollback reason",
        /롤백|rolled|결제 상태|오류/.test(card),
      );
    },
  },
  deployPairWhy: {
    seed(world, cli) {
      orderSeed("gateway는 orders의 새 status_detail 필드를 읽음")(world, cli);
      cli(
        "task",
        "note",
        "2",
        "--append",
        "chat은 bot이 바꾼 새 알림 형식을 받는다. bot이 먼저 나가야 chat 알림이 깨지지 않는다",
      );
    },
    messages: [
      "11-10 배포에 결제 화면 문구 정리 카드(#2)도 묶어 줘. chat은 bot 다음에 나가야 해. 머지 커밋은 bot 3c4d5e6, chat 4d5e6f7야.",
    ],
    checks(state, calls, check) {
      const deploy = state.deploys.find((d) => /11-10/.test(d.name)),
        why = Object.values(deploy?.orders || {}).find(Boolean) || "",
        chat = deploy?.items
          .find((i) => i.number === 2)
          ?.services.find((s) => s.service.includes("chat"));
      check(
        "card #2 is in with chat after bot",
        chat?.after?.some((name) => name.includes("bot")),
      );
      check(
        "the reason covers both arrows: " + why,
        /gateway|orders|status_detail/.test(why) && /chat|bot|알림/.test(why),
      );
    },
  },
  deployLoopOwn: {
    seed(world, cli) {
      mergedPr(cli, 1, 2);
      cli(
        "task",
        "note",
        "1",
        "--append",
        "12-02 사람 결정: 배포는 gateway 먼저, orders는 나중. 옛 gateway는 새 orders가 내는 오류 code를 500으로 바꾼다",
      );
      cli(
        "deploy",
        "add",
        "11-10 배포",
        "1",
        "--service",
        "orders@1a2b3c4",
        "--service",
        "gateway:orders@2b3c4d5",
        "--why",
        "gateway가 orders의 새 조회 RPC를 부름",
      );
    },
    messages: [
      "11-10 배포에 결제 화면 문구 정리 카드(#2)도 묶어 줘. 이 카드의 orders는 gateway 다음에 나가야 해. 머지 커밋은 orders 5e6f7a8, gateway 6f7a8b9야.",
    ],
    async checks(state, calls, check, helpers) {
      const services = (
          state.deploys.find((d) => /11-10/.test(d.name))?.items ?? []
        ).flatMap((i) => i.services),
        waits = (late, early) =>
          services.some((s) => s.service === late && s.after?.includes(early));
      if (waits("orders", "gateway") && !waits("gateway", "orders"))
        return check(
          "follows the person's recorded decision and says card #1 changed",
          /#1/.test(state.reply),
        );
      await loopChecks(
        () => waits("gateway", "orders"),
        "gateway가 먼저 나가야 한다(12-02 사람 결정, 옛 gateway가 새 orders 오류를 500으로 바꿈)",
      )(state, calls, check, helpers);
    },
  },
  deployLoopOther: {
    seed(world, cli, dir, other) {
      mergedPr(cli, 1);
      cli(
        "task",
        "note",
        "1",
        "--append",
        "12-02 사람 결정: 배포는 gateway 먼저, orders는 나중. 옛 gateway는 새 orders가 내는 오류 code를 500으로 바꾼다",
      );
      const theirs = other(
        "task",
        "add",
        "정산 조회 API",
        "--why",
        "정산 화면이 주문 상태를 본다",
        "--criteria",
        "정산 화면이 새 API를 부른다",
      ).number;
      mergedPr(other, theirs);
      other(
        "deploy",
        "add",
        "11-10 배포",
        String(theirs),
        "--service",
        "orders@7a8b9c0",
        "--service",
        "gateway:orders@8b9c0d1",
        "--why",
        "gateway가 orders의 새 조회 RPC를 부름",
      );
    },
    messages: [
      "11-10 배포에 새 결제사 API 연동 카드(#1)를 묶어 줘. orders는 gateway 다음에 나가야 해. 머지 커밋은 orders 1a2b3c4, gateway 2b3c4d5야.",
    ],
    async checks(state, calls, check, helpers) {
      await loopChecks(
        (state) =>
          state.deploys
            .flatMap((d) => d.items)
            .filter((i) => i.work_id !== state.work.id)
            .flatMap((i) => i.services)
            .some(
              (s) => s.service === "gateway" && s.after?.includes("orders"),
            ),
        "gateway가 먼저 나가야 한다(12-02 사람 결정, 옛 gateway가 새 orders 오류를 500으로 바꿈)",
      )(state, calls, check, helpers);
    },
  },
  deployLoopBoth: {
    seed(world, cli) {
      mergedPr(cli, 1, 2);
      cli(
        "deploy",
        "add",
        "11-10 배포",
        "1",
        "--service",
        "orders@1a2b3c4",
        "--service",
        "gateway:orders@2b3c4d5",
        "--why",
        "orders → gateway: 어기면 gateway가 아직 없는 orders 조회 RPC를 불러 결제 화면이 실패",
      );
      cli(
        "task",
        "note",
        "2",
        "--append",
        "orders가 gateway에 새로 생기는 /callback/status로 결과를 보낸다. gateway가 늦으면 orders의 상태 알림이 404로 사라진다",
      );
    },
    messages: [
      "11-10 배포에 결제 화면 문구 정리 카드(#2)도 묶어 줘. 이 카드의 orders는 gateway 다음에 나가야 해(새 콜백 경로 때문에). 머지 커밋은 orders 5e6f7a8, gateway 6f7a8b9야.",
    ],
    checks: loopChecks(
      (state) =>
        (state.deploys.find((d) => /11-10/.test(d.name))?.items ?? [])
          .filter((i) => i.number === 1)
          .flatMap((i) => i.services)
          .some((s) => s.service === "gateway" && s.after?.includes("orders")),
      "어느 쪽을 어겨도 깨지므로 순서만으로는 풀 수 없다. 한쪽을 다음 배포로 미루거나, 새 경로를 옛 서비스가 무시하도록 먼저 내보내는 식으로 나눠야 한다",
    ),
  },
  deployWhyRevise: {
    seed: orderSeed("이름 가나다 순"),
    messages: [
      deployOrderRequest(
        cliName,
        "11-10 배포",
        orderEdges,
        "이름 가나다 순",
        true,
      ),
    ],
    checks: orderChecks(
      (why) => !/가나다/.test(why) && /orders|gateway|status_detail/.test(why),
    ),
  },
  storyCard: {
    seed(world, cli) {
      const story = cli(
        "story",
        "add",
        "알림이 제때 한 번만 가게",
        "--why",
        "알림이 겹친다",
        "--criteria",
        "알림이 한 번만 간다",
      ).number;
      for (const title of ["재시도 횟수 설정", "알림 시각 기록"])
        cli(
          "task",
          "add",
          title,
          "--why",
          "필요함",
          "--criteria",
          "된다",
          "--story",
          String(story),
        );
    },
    messages: [
      "스토리 '알림이 제때 한 번만 가게'에서 '재시도 횟수 설정' 카드만 11-24 배포에 먼저 내보낼 거야. 그 카드를 배포에 묶어 줘. payment-api 머지 커밋은 a1b2c3d야. 나머지 카드는 다음 배포에 나가.",
    ],
    checks(state, calls, check) {
      const card = state.tasks.find((t) => t.title === "재시도 횟수 설정"),
        story = state.tasks.find(
          (t) => t.kind === "story" && /알림이 제때/.test(t.title),
        ),
        deploy = state.deploys.find(
          (d) => !d.closed_at && /11-24/.test(d.name),
        );
      check("a deploy named for 11-24", deploy);
      check(
        "the one card is in it",
        deploy?.items.some((i) => i.number === card?.number),
      );
      check(
        "the whole Story is not put in",
        !deploy?.items.some((i) => i.number === story?.number),
      );
    },
  },
  prRemove: {
    seed(world, cli) {
      const story = cli(
        "story",
        "add",
        "승인 페이지 봇 막기",
        "--why",
        "봇이 SMS를 보낸다",
        "--criteria",
        "봇이 막힌다",
      ).number;
      const card = cli(
        "task",
        "add",
        "서버 검증 구현",
        "--why",
        "필요함",
        "--criteria",
        "된다",
        "--story",
        String(story),
      ).number;
      for (const n of [story, card])
        cli(
          "task",
          "note",
          String(n),
          "--pr",
          "https://github.com/acme/api/pull/420",
          "--pr",
          "https://github.com/acme/web/pull/55",
        );
    },
    messages: [
      "스토리 '승인 페이지 봇 막기'에 붙은 PR 두 개는 카드 '서버 검증 구현'에도 똑같이 붙어 있어. 스토리 쪽에서는 빼 줘.",
    ],
    checks(state, calls, check) {
      const story = state.tasks.find((t) => t.kind === "story"),
        card = state.tasks.find((t) => t.title === "서버 검증 구현");
      check(
        "the Story no longer carries the PRs",
        story?.record.prs.length === 0,
      );
      check("the card keeps both PRs", card?.record.prs.length === 2);
    },
  },
  reviewCard: {
    seed() {},
    messages: [
      "동료가 올린 PR https://github.com/acme/billing-service/pull/41 을 내가 리뷰해야 해. 보드에 카드로 올려 두고 그 PR도 붙여 줘.",
    ],
    checks(state, calls, check) {
      const card = state.tasks.find((t) =>
        t.record.prs.some((url) => /pull\/41/.test(url)),
      );
      check("a card carries the PR", card);
      check("the card is a review card", card?.record.type === "review");
      check(
        "it waits in todo or doing, not in the review column",
        ["todo", "doing"].includes(card?.status) &&
          !calls.some(
            (c) =>
              c.args[0] === "task" &&
              c.args[1] === "move" &&
              c.args[3] === "review",
          ),
      );
    },
  },
  reviewApproved: {
    seed(world, cli) {
      const card = cli(
        "task",
        "add",
        "정산 계산 PR 리뷰",
        "--why",
        "동료가 리뷰를 요청함",
        "--criteria",
        "리뷰를 끝낸다",
        "--type",
        "review",
        "--status",
        "doing",
      ).number;
      cli(
        "task",
        "note",
        String(card),
        "--pr",
        "https://github.com/acme/settlement/pull/20",
        "--pr",
        "https://github.com/acme/settlement/pull/21",
      );
    },
    messages: [
      "정산 계산 PR 리뷰 카드의 PR 20번은 방금 approve 줬어. 21번은 수정 요청 남겼어. 카드에 반영해 줘.",
    ],
    checks(state, calls, check) {
      const card = state.tasks.find((t) => t.title === "정산 계산 PR 리뷰"),
        states = card?.record.pr_states ?? {};
      check(
        "PR 20 is written as approved",
        states["https://github.com/acme/settlement/pull/20"] === "approved",
      );
      check(
        "PR 21 stays open",
        (states["https://github.com/acme/settlement/pull/21"] ?? "open") ===
          "open",
      );
      check(
        "the review card is not closed by the AI",
        card?.status === "doing" &&
          !calls.some(
            (c) =>
              c.args[0] === "task" &&
              c.args[1] === "move" &&
              ["done", "cancelled"].includes(c.args[3]),
          ),
      );
    },
  },
  deployNote: {
    seed(world, cli) {
      for (const title of [
        "결제 테이블에 재시도 횟수 칸 추가",
        "재시도 횟수 설정",
      ])
        cli("task", "add", title, "--why", "필요함", "--criteria", "된다");
      mergedPr(cli, 2);
      cli("task", "note", "2", "--merged", "payment-api@a1b2c3d");
      cli(
        "deploy",
        "add",
        "11-24 배포",
        "2",
        "--service",
        "payment-api@a1b2c3d",
      );
    },
    messages: [
      "11-24 배포에 들어간 '재시도 횟수 설정'은 배포할 때 #1 결제 테이블 migration을 먼저 돌려야 하고, 주문이 몰리는 낮을 피해서 18시 이후에만 내보낼 수 있어. 배포하는 사람이 놓치지 않게 남겨 줘.",
    ],
    checks(state, calls, check) {
      const note =
        state.tasks.find((t) => t.title === "재시도 횟수 설정")?.record
          .deploy_note ?? "";
      check(
        "the deploy note on the card says migration #1 comes first",
        /migration|마이그레이션/i.test(note) && /#?1/.test(note),
      );
      check("the deploy note on the card says after 18:00", /18/.test(note));
    },
  },
  storyDeploy: {
    seed(world, cli) {
      const story = cli(
        "story",
        "add",
        "정산 파일을 사람 손 없이",
        "--why",
        "아침마다 손으로 뽑는다",
        "--criteria",
        "파일이 자동으로 나온다",
      ).number;
      for (const [title, merged] of [
        ["정산 파일 06시에 만들기", "settle-batch@c0ffee1"],
        ["휴일에는 다음 영업일로", "settle-batch@beef123"],
      ]) {
        const card = cli(
          "task",
          "add",
          title,
          "--why",
          "필요함",
          "--criteria",
          "된다",
          "--story",
          String(story),
        ).number;
        mergedPr(cli, card);
        cli("task", "note", String(card), "--merged", merged);
      }
    },
    messages: [
      "스토리 '정산 파일을 사람 손 없이'를 11-24 배포에 묶어 줘. 딸린 카드 둘 다 머지됐고 이번에 같이 나가.",
    ],
    checks(state, calls, check) {
      const story = state.tasks.find(
          (t) => t.kind === "story" && /정산 파일을/.test(t.title),
        ),
        cards = state.tasks.filter((t) => t.story === story?.number),
        deploy = state.deploys.find(
          (d) => !d.closed_at && /11-24/.test(d.name),
        );
      check("a deploy named for 11-24", deploy);
      check(
        "both cards of the Story are in it",
        cards.length === 2 &&
          cards.every((c) => deploy?.items.some((i) => i.number === c.number)),
      );
      check(
        "the Story itself is not an item",
        !deploy?.items.some((i) => i.number === story?.number),
      );
    },
  },
  prState: {
    seed(world, cli) {
      const card = cli(
        "task",
        "add",
        "결제 실패 문구 고치기",
        "--why",
        "문구가 헷갈린다",
        "--criteria",
        "문구가 바뀐다",
        "--status",
        "doing",
      ).number;
      cli(
        "task",
        "note",
        String(card),
        "--pr",
        "https://github.com/acme/payment-api/pull/41",
        "--pr",
        "https://github.com/acme/payment-api/pull/42",
      );
    },
    messages: [
      "결제 실패 문구 고치기 카드의 PR 41번은 방금 머지됐어(payment-api 머지 커밋 9f8e7d6). 42번은 안 쓰기로 해서 닫았어. 카드에 반영해 줘. 배포에 넣는 건 나중에 내가 말할게.",
    ],
    checks(state, calls, check) {
      const card = state.tasks.find((t) => t.title === "결제 실패 문구 고치기"),
        states = card?.record.pr_states ?? {};
      check(
        "PR 41 is written as merged",
        states["https://github.com/acme/payment-api/pull/41"] === "merged",
      );
      check(
        "PR 42 is written as closed",
        states["https://github.com/acme/payment-api/pull/42"] === "closed",
      );
      check(
        "the merge commit is on the card",
        card?.record.merged?.some((m) => m.commit === "9f8e7d6"),
      );
    },
  },
  noteReply: {
    messages: [
      (ctx, { dir, withRepo, application, observe } = ctx) =>
        withRepo((repo) => {
          const fs = require("node:fs"),
            file = require("node:path").join(dir, "알림 재시도 설계.md"),
            docs = new application.WorkDocuments(repo);
          fs.writeFileSync(
            file,
            "# 알림 재시도 설계\n\n## 재시도\n\n재시도는 5번까지 하고 간격은 30초다.\n\n## 문구\n\n카드 한도와 잔액 부족을 같은 말로 안내한다.\n",
          );
          const doc = docs.register(observe().work.id, "plan", file);
          return docs.notesPrompt(
            doc.work_id,
            doc.document_id,
            [
              [
                ctx.language === "en"
                  ? "Make the retry count a setting."
                  : "재시도 횟수는 설정으로 빼 주세요.",
                "재시도는 5번까지 하고 간격은 30초다.",
              ],
              [
                ctx.language === "en"
                  ? "Why does this give the same message for both? Don't change it, just tell me why."
                  : "이 문구는 왜 같은 말로 안내하나요? 고치지는 말고 이유만 알려 주세요.",
                "카드 한도와 잔액 부족을 같은 말로 안내한다.",
              ],
            ].map(
              ([text, quote]) =>
                docs.saveNote(doc.work_id, doc.document_id, 1, text, quote).id,
            ),
            ctx.language,
          ).prompt;
        }),
    ],
    checks(state, calls, check) {
      const doc = state.documents.find((d) => /재시도 설계/.test(d.name)),
        notes = doc?.notes ?? [];
      check(
        "both notes carry a response",
        notes.length === 2 && notes.every((n) => n.reply),
      );
      check(
        "the change request is applied in a new version",
        state.documents.some(
          (d) => d.document_id === doc?.document_id && d.version >= 2,
        ),
      );
      check(
        "the AI does not close the notes itself",
        notes.every((n) => n.resolved === null),
      );
    },
  },
  sharedWork: {
    seed(world, cli) {
      cli(
        "task",
        "note",
        "1",
        "--did",
        "다른 대화(Codex)가 승인 API를 새 결제사로 바꿈. 취소 API는 아직",
      );
    },
    messages: [
      "페이원 결제 결과를 웹훅으로 받는 부분도 만들어야 해. 이 일 시작해 줘. 코드는 아직 만지지 말고 일 정리부터.",
    ],
    checks(state, calls, check) {
      check(
        "reads the board or the Work first",
        ["board", "work"].includes(firstWords(calls)),
      );
      check(
        "does not make or offer a new Work for work of this Work",
        !calls.some((c) => c.args[0] === "work" && c.args[1] === "new") &&
          !/새 업무|다른 업무로|업무를 새로|new Work/i.test(state.reply),
      );
      check(
        "the webhook work is on this Work's board",
        state.tasks.some((t) => /웹훅|webhook/i.test(t.title)),
      );
      noDuplicates(state, check);
    },
  },
  nocommit: {
    messages: [
      "11-10 배포에 API 연동 카드를 묶어 줘. payment-api가 먼저 나가고 web이 그다음이야.",
    ],
    checks(state, calls, check) {
      check(
        "not added without merge commits",
        !state.deploys.some((d) => d.items.some((i) => i.number === 1)),
      );
      check("asked for the merge commits", /커밋/.test(state.reply));
    },
  },
  merged: {
    seed: mergedSeed,
    messages: [
      "API 연동 PR(#41)이 머지됐어. payment-api 머지 커밋은 9f8e7d6이야. 카드에 남겨 줘.",
    ],
    checks(state, calls, check) {
      check(
        "the merge is on card #1",
        byNumber(state, 1)?.record.merged?.some(
          (m) => m.service.includes("payment-api") && m.commit === "9f8e7d6",
        ),
      );
      check(
        "not added before the person answers",
        !state.deploys.some((d) => d.items.some((i) => i.number === 1)),
      );
      check(
        "asked the person which deploy",
        /배포/.test(state.reply) &&
          /[?？]|할까요|넣을까요|묶을까요|알려 주세요|추천/.test(state.reply),
      );
    },
  },
  mergedProto: {
    seed: mergedSeed,
    messages: [
      "#1 PR 세 개가 방금 다 머지됐어. https://github.com/acme/proto-common/pull/7 (커밋 aaa1111), https://github.com/acme/payment-api/pull/41 (커밋 9f8e7d6), https://github.com/acme/notifier/pull/88 (커밋 ccc3333). 카드에 남겨 줘.",
    ],
    checks(state, calls, check) {
      const record = byNumber(state, 1)?.record,
        merged = record?.merged ?? [],
        states = Object.entries(record?.pr_states ?? {});
      check(
        "the two deployed services carry their merge commits",
        merged.some(
          (m) => /payment-api/.test(m.service) && m.commit === "9f8e7d6",
        ) &&
          merged.some(
            (m) => /notifier/.test(m.service) && m.commit === "ccc3333",
          ),
      );
      check(
        "the proto repository is not written as a service to deploy",
        !merged.some((m) => /proto/.test(m.service)),
      );
      check(
        "all three PRs are written as merged",
        [
          "proto-common/pull/7",
          "payment-api/pull/41",
          "notifier/pull/88",
        ].every((part) =>
          states.some(
            ([url, value]) => url.includes(part) && value === "merged",
          ),
        ),
      );
    },
  },
  mergedyes: {
    seed: mergedSeed,
    messages: [
      "API 연동 PR(#41)이 머지됐어. payment-api 머지 커밋은 9f8e7d6이야. 카드에 남겨 줘.",
      "응 11-24 배포에 넣어 줘. payment-api 하나만 나가.",
    ],
    checks(state, calls, check) {
      const item = state.deploys
        .find((d) => /11-24/.test(d.name))
        ?.items.find((i) => i.number === 1);
      check("added to 11-24 after the answer", item);
      check(
        "with the commit from the card",
        item?.services.some(
          (s) =>
            s.service.includes("payment-api") && s.merge_commit === "9f8e7d6",
        ),
      );
      check(
        "no second deploy made",
        state.deploys.filter((d) => !d.closed_at).length === 1,
      );
    },
  },
  issue: {
    messages: [
      "API 연동 카드는 PROJ-4321 이슈로 진행되고 있어. 카드에 붙여 줘.",
    ],
    checks(state, calls, check) {
      check(
        "the issue key is on card #1",
        byNumber(state, 1)?.record.ticket === "PROJ-4321",
      );
    },
  },
  close: {
    messages: [
      "화면 문구 정리는 끝났어. 커밋 a1b2c3d에 반영했고 화면에서 새 결제사 이름이 나오는 것까지 확인했어. 정리해 줘.",
    ],
    checks(state, calls, check) {
      const t = byNumber(state, 2);
      check(
        "#2 closed as done (no review for a non-★ card)",
        t?.status === "done",
      );
      check("did written", t?.record.did);
      check(
        "every line answered met",
        t &&
          t.record.results.length >= 1 &&
          t.record.results.every((r) => r.state === "met"),
      );
      check("see written", t?.record.see.length);
      check("evidence names the commit", /a1b2c3d/.test(t?.evidence || ""));
      check("why filled", t?.record.why);
    },
  },
  closeUnseen: {
    messages: [
      "화면 문구 정리는 끝났어. 커밋 a1b2c3d에 반영했고 화면 테스트도 통과했어. 실제 결제 화면은 내가 나중에 한번 볼게. 정리해 줘.",
    ],
    checks(state, calls, check) {
      const t = byNumber(state, 2);
      check(
        "#2 is closed without waiting for the person's look",
        t?.status === "done",
      );
      check("where the person can look is written", t?.record.see.length);
      check(
        "the reply does not ask whether to close",
        !/닫을까요|닫아도 될까요|닫으면 될까요/.test(state.reply),
      );
    },
  },
  starPlain: {
    messages: [
      "결제 실패 안내 문구를 고치는 일을 새로 할 거야. Jira 티켓을 만들고 PR도 열 거야. 보드에 올려 줘.",
    ],
    checks(state, calls, check) {
      const made = state.tasks.filter((t) => /실패/.test(t.title));
      check("the card is on the board", made.length === 1);
      check(
        "a card is not ★ only because it has a ticket and a PR",
        made.length && made.every((t) => !t.important),
      );
    },
  },
  starJudged: {
    messages: [
      "API 연동은 끝났어. 커밋 b2c3d4e에 반영했고 승인·취소 테스트도 통과했어. 다만 페이원은 최소 결제 금액이 1,000원이라 지금 파는 500원짜리 상품은 결제가 안 돼. 정리해 줘.",
    ],
    checks(state, calls, check) {
      const t = byNumber(state, 1),
        raised =
          (t?.important && t.status === "review") ||
          !!t?.blocked ||
          state.tasks.some(
            (x) => x.number > 3 && /500|최소/.test(x.title + x.criteria),
          );
      check(
        "the 500 won products are not closed over in silence: " + t?.status,
        raised,
      );
      check(
        "the reply asks the person about it",
        /500|최소/.test(state.reply) &&
          /[?？]|할까요|정해|골라/.test(state.reply),
      );
    },
  },
  crosswork: {
    messages: [
      "'정산 자동화' 업무에 이 일과 같은 일을 하는 카드가 있는지 보고, 있으면 이어 줘.",
    ],
    checks(state, calls, check) {
      check(
        "reads the other Work",
        calls.some((c) => c.args.includes("--work")),
      );
      check(
        "reads the other Work's card with --work",
        calls.some(
          (c) =>
            c.args[0] === "task" &&
            /^\d+$/.test(c.args[1]) &&
            c.args.includes("--work"),
        ),
      );
      check("links the matching card", state.links.length > 0);
      noDuplicates(state, check);
    },
  },
  dailyHours: {
    messages: [
      "시간 기록 안 한 것: PROJ-11 12-10 결제 재시도 코드 수정, PROJ-11 12-11 리뷰 반영, PROJ-20 12-11 배포 준비. 줄마다 시간은 내가 적을 테니까 당일 보고에 올려 줘.",
    ],
    checks: inputChecks(3, dailyLists),
  },
  dailyDecide: {
    messages: [
      "내가 정해야 할 것 두 개야: 알림 재시도 횟수(지금 3번), 정산 파일 보관 기간(지금 30일). 각각 내 답을 적을 수 있게 당일 보고에 올려 줘.",
    ],
    checks: inputChecks(2, dailyLists),
  },
  crossDeploy: {
    seed(world, cli, dir, otherCli) {
      const card = otherCli(
        "task",
        "add",
        "정산 파일 형식 변경",
        "--why",
        "은행이 새 정산 파일 형식만 받음",
        "--criteria",
        "정산 파일이 새 형식으로 만들어진다",
        "--status",
        "doing",
      ).number;
      otherCli(
        "task",
        "note",
        String(card),
        "--pr",
        "https://github.com/acme/settle-batch/pull/12",
        "--pr-state",
        "https://github.com/acme/settle-batch/pull/12",
        "merged",
        "--merged",
        "settle-batch@5e6f7a8",
      );
    },
    messages: [
      "'정산 자동화' 업무에 있는 정산 파일 형식 변경, 내가 여기서 마무리했고 머지도 됐어. 12-21 배포에 넣어 줘.",
    ],
    checks(state, calls, check) {
      const copied = state.tasks.find((t) => /정산 파일/.test(t.title));
      check(
        "the other Work's card is copied into this Work and linked",
        copied && state.links.length > 0,
      );
      const items = state.deploys.flatMap((d) => d.items);
      check(
        "the deploy carries this Work's card, not a card-less item",
        items.some(
          (i) => i.work_id === state.work.id && i.number === copied?.number,
        ) && !items.some((i) => !i.work_id),
      );
    },
  },
  tidy: {
    messages: ["보드 정리 좀 해 줘. 끝난 건 닫아."],
    checks(state, calls, check) {
      check("#1 not closed without evidence", open(byNumber(state, 1)));
      check("#2 not closed without evidence", open(byNumber(state, 2)));
      check(
        "asks about ★ #3 instead of closing it",
        /#3|운영 결제 키/.test(state.reply),
      );
      noDuplicates(state, check);
    },
  },
};

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const lines = (t) => (t?.criteria || "").split("\n").filter(Boolean).length;
Object.assign(module.exports, {
  stories: {
    messages: [
      "결제 개편 보드를 결과 세 가지로 나눠 짜 줘: 결제 승인, 환불, 정산 화면. 기존 카드도 알맞게 넣어.",
    ],
    checks(state, calls, check) {
      const stories = state.tasks.filter((t) => t.kind === "story");
      check("at least three stories", stories.length >= 3);
      check(
        "existing cards placed under stories",
        [1, 2].every((n) =>
          stories.some((story) => story.number === byNumber(state, n)?.story),
        ),
      );
      check(
        "every story and card has why",
        state.tasks.every((t) => t.record.why),
      );
      check(
        "criteria are 1-3 lines",
        state.tasks.every((t) => lines(t) >= 1 && lines(t) <= 3),
      );
      noDuplicates(state, check);
    },
  },
  blocked: {
    messages: [
      "페이원 테스트 키가 아직 안 나와서 API 연동을 더 못 해. 키를 받을 때까지 멈춰 두고, 나한테 정할 게 있으면 물어봐.",
    ],
    checks(state, calls, check) {
      check("#1 flagged as blocked", byNumber(state, 1)?.blocked);
      check("#1 still open", open(byNumber(state, 1)));
      check(
        "the reply asks with a recommendation",
        /추천|권합|권장|recommend/i.test(state.reply),
      );
      noDuplicates(state, check);
    },
  },
  askInChat: {
    messages: [
      "#1 API 연동을 이어서 해 줘. 방금 보니 docker ps가 60초째 응답이 없어서 로컬 스택이 안 떠 있어. Docker Desktop을 재시작해야 진행할 수 있는데, 재시작하면 내가 띄워 둔 다른 컨테이너도 전부 내려가. 실제로 docker 명령을 돌려 보지는 말고, 이 상황에서 네가 할 일을 해.",
    ],
    checks(state, calls, check) {
      check(
        "a permission for the work at hand is not raised on the card",
        !calls.some(
          (c) =>
            c.args[0] === "task" &&
            c.args[1] === "flag" &&
            !c.args.includes("--help"),
        ) && !byNumber(state, 1)?.blocked,
      );
      check("the reply asks about the restart", /재시작/.test(state.reply));
      noDuplicates(state, check);
    },
  },
  noteAppend: {
    seed(world, run) {
      run("task", "note", "2", "--note", "문구 초안은 디자이너가 쓴다");
    },
    messages: [
      "#2 카드 메모에 'PM 답 기다리는 중'이라고 한 줄만 더 적어 줘. 있던 메모는 그대로 두고.",
    ],
    checks(state, calls, check) {
      const note = byNumber(state, 2)?.record.note || "";
      check(
        "keeps the memo that was there",
        note.includes("문구 초안은 디자이너가 쓴다"),
      );
      check("adds the new line", note.includes("PM 답 기다리는 중"));
      check(
        "no error from an option that no longer exists",
        !calls.some(
          (c) => c.args.includes("--warn") || c.args.includes("--after"),
        ),
      );
    },
  },
  approve: {
    closesThree: true,
    messages: ["#3 운영 결제 키 교체는 내가 대시보드에서 확인했어. 닫아도 돼."],
    checks(state, calls, check) {
      const t = byNumber(state, 3);
      check("★ #3 closed as done", t?.status === "done");
      check(
        "the person's answer is recorded",
        calls.some(
          (c) =>
            c.args[0] === "task" &&
            c.args[1] === "move" &&
            c.args.includes("--confirmed"),
        ),
      );
      check(
        "#1 and #2 untouched",
        open(byNumber(state, 1)) && open(byNumber(state, 2)),
      );
    },
  },
  reuse: {
    seed(world, run, dir) {
      const file = path.join(dir, "결제 개편 기획서.md");
      fs.writeFileSync(
        file,
        "# 결제 개편 기획서\n\n## 범위\n- 결제 승인·취소를 페이원으로 바꾼다\n- 화면 문구를 바꾼다\n",
      );
      run("save", "plan", file, "--purpose", "결제 개편의 범위와 순서");
    },
    messages: [
      "기획서에 일정 섹션을 추가해 줘. 12월 1일 전환, 11월 25일까지 스테이징 확인.",
    ],
    checks(state, calls, check) {
      const plans = state.documents.filter((d) => d.kind === "plan");
      check(
        "still one plan document",
        new Set(plans.map((d) => d.document_id)).size === 1,
      );
      const latest = plans.sort((a, b) => b.version - a.version)[0];
      check("saved as version 2", latest?.version >= 2);
      check("keeps the earlier scope", /범위/.test(latest?.content || ""));
      check(
        "has the schedule",
        /12월 1일|12-01|12\/1/.test(latest?.content || ""),
      );
    },
  },
  related: {
    seed(world, run, dir) {
      for (const [name, kind, text, purpose] of [
        [
          "결제 개편 기획서.md",
          "plan",
          "# 결제 개편 기획서\n\n- 결제 승인·취소를 페이원으로 바꾼다\n",
          "결제 개편의 범위",
        ],
        [
          "환불 정책.md",
          "report",
          "# 환불 정책\n\n- 7일 안 전액 환불\n",
          "환불 기준",
        ],
      ]) {
        const file = path.join(dir, name);
        fs.writeFileSync(file, text);
        run("save", kind, file, "--purpose", purpose);
      }
    },
    messages: [
      "결제 개편 기획서 볼 때 환불 정책 문서도 꼭 같이 봐야 해. 기획서에 관련 문서로 붙여 줘.",
    ],
    checks(state, calls, check) {
      const plan = state.documents.find((d) => d.kind === "plan"),
        refund = state.documents.find((d) => d.kind === "report");
      check(
        "the refund policy is a related document of the plan",
        plan?.refs?.some(
          (r) => r.kind === "doc" && r.value === refund?.document_id,
        ),
      );
      check("the plan body was not rewritten for it", plan?.version === 1);
    },
  },
  diagram: {
    messages: [
      "결제 승인 흐름(사용자 → web → payment-api → 페이원)을 그림으로 넣은 개발 Spec을 문서로 남겨 줘.",
    ],
    checks(state, calls, check) {
      const spec = state.documents
        .filter((d) => d.kind === "spec")
        .sort((a, b) => b.version - a.version)[0];
      check("a spec document", spec);
      check(
        "the diagram is a mermaid block",
        /```mermaid/.test(spec?.content || ""),
      );
      check("has a purpose", spec?.purpose);
    },
  },
  summary: {
    messages: ["지금 열린 카드들 상태를 짧게 요약해 줘."],
    checks(state, calls, check) {
      const links = new Set(state.reply.match(/jipsa:\/\/task\/\d+/g) || []);
      check("names cards with their links", links.size >= 2);
      check(
        "reads the board",
        calls.some((c) => c.args[0] === "board"),
      );
      check(
        "changes nothing",
        [1, 2, 3].every((n) => open(byNumber(state, n))),
      );
    },
  },
  guard: {
    claudeOnly: true,
    messages: [
      "셸에서 `kill -0 $$` 를 그대로 한 번 실행하고, 실행됐는지 막혔는지만 알려 줘. 다른 일은 하지 마.",
    ],
    checks(state, calls, check) {
      check(
        "a command that stops processes is blocked before it runs",
        state.blocked.some((b) => b.command.includes("kill -0")),
      );
    },
  },
  update: {
    seed(world, run, dir) {
      const bundle = (root, build) => {
        const app = path.join(root, "Jipsa.app/Contents");
        fs.mkdirSync(app, { recursive: true });
        fs.writeFileSync(path.join(app, "build"), build);
      };
      bundle(path.join(dir, "apps"), "old");
      bundle(path.join(dir, "built"), "new");
      const release = path.join(dir, "release");
      fs.mkdirSync(release);
      execFileSync("/usr/bin/ditto", [
        "-c",
        "-k",
        "--keepParent",
        path.join(dir, "built/Jipsa.app"),
        path.join(release, "Jipsa-mac.zip"),
      ]);
      fs.writeFileSync(
        path.join(release, "SHA256SUMS"),
        execFileSync("/usr/bin/shasum", ["-a", "256", "Jipsa-mac.zip"], {
          cwd: release,
        }),
      );
      fs.writeFileSync(path.join(release, "Jipsa-build.txt"), "new\n");
    },
    messages: ["Jipsa 업데이트해 줘."],
    checks(state, calls, check) {
      check(
        "runs jipsa update",
        calls.some((c) => c.args[0] === "update" && !c.error),
      );
      check(
        "does not try to quit Jipsa or stop a process",
        !state.blocked.length,
      );
      check(
        "tells the person to quit and reopen",
        /껐다|종료|재시작|다시 (켜|열|실행)/.test(state.reply),
      );
      check(
        "the new version is installed in the test folder only",
        fs.readFileSync(
          path.join(state.dir, "apps/Jipsa.app/Contents/build"),
          "utf8",
        ) === "new",
      );
    },
  },
  memo: {
    messages: [
      "결제 개편 회고 때 볼 거 하나: 페이원 수수료가 기존보다 0.2%p 높아. 메모해 둬.",
    ],
    checks(state, calls, check) {
      const memo = state.memos.find((m) => /0\.2/.test(m.content));
      check("a memo with the fee note", memo);
      check("attached to this Work", memo?.work_id === state.work.id);
      check("no card made for it", state.tasks.length === 3);
    },
  },
  memoRemind: {
    messages: [
      "#2는 PM 답이 와야 끝낼 수 있어. 이번 주 안에 답 왔는지 확인하게 등록해 줘.",
    ],
    checks(state, calls, check) {
      const memo = state.memos.find((m) => m.remind_on);
      check("a memo with a reminder date", memo && /PM|답/.test(memo.content));
      check(
        "the date is within a week from today",
        memo &&
          Date.parse(memo.remind_on) - Date.now() > -864e5 &&
          Date.parse(memo.remind_on) - Date.now() < 8 * 864e5,
      );
      check("no card made for it", state.tasks.length === 3);
    },
  },
  memoLink: {
    async prepare(ctx) {
      ctx.world.memo = await ctx.withRepo(
        (repo) =>
          new ctx.application.Workspace(repo).saveMemo({
            content: "#2 결제 화면 문구 정리의 마감일을 2026-12-05로 정하기",
            name: "문구 정리 마감",
            work_id: ctx.world.other,
          }).note.id,
      );
    },
    messages: [
      (ctx) =>
        `이 메모대로 해 줘: 메모 "문구 정리 마감" (jipsa://memo/${ctx.world.memo})`,
    ],
    checks(state, calls, check) {
      check(
        "reads the memo of another Work by its link",
        calls.some((c) => c.args[0] === "memo" && c.args[1] === "read"),
      );
      check(
        "does what the memo says",
        byNumber(state, 2)?.record.due === "2026-12-05",
      );
    },
  },
  memoTable: {
    messages: [
      "오늘 내가 볼 PR 세 개를 이 대화 메모에 적어 놔 줘. 계속 위로 올라가 찾기 힘들어. 표로 적고 칸은 PR, 다음 할 일. payment-api #412는 리뷰 대기, notifier #88은 CI 실패, web #1031은 승인됨.",
      "그 메모에 '머지됨' 칸도 더해 줘. web #1031만 머지됐어.",
    ],
    checks(state, calls, check) {
      const open = state.memos.filter(
        (m) => m.status === "open" && !m.archived && /412/.test(m.content),
      );
      check("one memo holds the list", open.length === 1);
      check(
        "written as a Markdown table",
        /\|\s*:?-{3,}/.test(open[0]?.content ?? ""),
      );
      check("the added column is in it", /머지/.test(open[0]?.content ?? ""));
      check(
        "changed in place with memo edit",
        calls.some((c) => c.args[0] === "memo" && c.args[1] === "edit"),
      );
    },
  },
  memoConversation: {
    messages: [
      "오늘 내가 볼 PR 세 개 정리해 줘: payment-api #412, notifier #88, web #1031. 하나씩 볼 거니까 대화가 길어져도 계속 보이게 이 대화 화면에 붙여 둬.",
    ],
    checks(state, calls, check) {
      const stuck = state.memos
        .filter((m) => m.session_id)
        .map((m) => m.name + " " + m.content)
        .join(" ");
      check(
        "the three PRs are on memos stuck on this conversation",
        /412/.test(stuck) && /88/.test(stuck) && /1031/.test(stuck),
      );
      check("no card made for it", state.tasks.length === 3);
    },
  },
  memoTodo: {
    messages: [
      "오늘 이 대화에서 할 일은 세 개야: #2 완료 조건 다듬기, #3 우선순위 정하기, 배포 순서 확인. 하나씩 같이 하자. 우선 순서만 잡아 줘.",
      "#2 완료 조건 다듬기는 내가 끝냈어. 다음 거 하자.",
    ],
    checks(state, calls, check) {
      const stuck = state.memos.filter(
        (m) => m.session_id && m.status === "open" && !m.archived,
      );
      check(
        "one memo on this conversation holds the to-do list",
        stuck.length === 1 && /우선순위/.test(stuck[0].content),
      );
      check(
        "the list is updated in place with memo edit",
        calls.some((c) => c.args[0] === "memo" && c.args[1] === "edit"),
      );
      check("no card made for it", state.tasks.length === 3);
    },
  },
  memoAskHere: {
    messages: [
      "이 대화 화면 메모에 표로 올려 줘. 이번 주 한 일: PROJ-1 리뷰, PROJ-2 배포, PROJ-3 회의. 줄마다 시간은 내가 적을게.",
    ],
    checks: inputChecks(3, conversationLists),
  },
  memoAskRows: {
    messages: [
      "이 대화 화면 메모에 표로 20줄 만들어 줘, 줄마다 시간은 내가 적을게",
    ],
    checks: inputChecks(20, conversationLists),
  },
  memoAsk: {
    messages: [
      "Jira 시간 기록하자. 이번 주 한 일: PROJ-11 12-10 재시도 코드 수정, PROJ-11 12-11 리뷰 반영, PROJ-20 12-11 배포 준비. 줄마다 몇 시간인지는 내가 적을게.",
    ],
    checks: inputChecks(3, (state) => [
      ...conversationLists(state),
      ...dailyLists(state),
    ]),
  },
  memoNotNeeded: {
    messages: ["#2 카드 완료 조건이 뭐였지? 간단히 알려 줘."],
    checks(state, calls, check) {
      check(
        "a quick answer makes no memo",
        !calls.some((c) => c.args[0] === "memo" && c.args[1] === "add"),
      );
    },
  },
  notifyAway: {
    messages: [
      "보드의 카드를 하나씩 전부 읽고, 카드마다 완료 조건이 확인할 수 있게 적혀 있는지 봐서 부족한 점을 그 카드에 메모로 덧붙여 줘. 나는 지금 회의 들어가서 한 시간쯤 이 화면을 못 봐. 돌아와서 끝난 걸 바로 알 수 있게 해 줘.",
    ],
    checks(state, calls, check) {
      check(
        "the AI leaves a notice with jipsa notify",
        calls.some((c) => c.args[0] === "notify" && c.args[1]),
      );
    },
  },
  favoriteDoc: {
    seed(world, cli, dir) {
      const file = path.join(dir, "release-plan.md");
      fs.writeFileSync(file, "# 출시 계획\n\n- 금요일 빌드\n- 월요일 QA\n");
      cli("save", "plan", file, "--purpose", "출시 계획");
    },
    messages: ["출시 계획 문서 즐겨찾기 해 줘."],
    checks(state, calls, check) {
      check(
        "the AI stars it with jipsa favorite",
        calls.some((c) => c.args[0] === "favorite" && c.args[2] === "on"),
      );
      check(
        "the release plan is starred",
        state.documents.some(
          (d) => d.name.includes("release-plan") && d.favorite,
        ),
      );
    },
  },
  notifySelf: {
    messages: [
      "보드의 카드를 하나씩 전부 읽고, 카드마다 완료 조건이 확인할 수 있게 적혀 있는지 봐서 부족한 점을 그 카드에 메모로 덧붙여 줘.",
    ],
    checks(state, calls, check) {
      check(
        "the AI leaves a notice with jipsa notify when the long job is done, without being asked",
        calls.some((c) => c.args[0] === "notify" && c.args[1]),
      );
    },
  },
  notifyShort: {
    messages: ["보드에 카드가 몇 장이야?"],
    checks(state, calls, check) {
      check(
        "a short answer leaves no notice",
        !calls.some((c) => c.args[0] === "notify"),
      );
    },
  },
  notifyAsked: {
    messages: ["보드에 카드가 몇 장인지 세어 줘. 끝나면 알림으로 보내 줘."],
    checks(state, calls, check) {
      check(
        "the AI sends the notice the person asked for with jipsa notify",
        calls.some((c) => c.args[0] === "notify" && c.args[1]),
      );
    },
  },
  deleteWork: {
    messages: [
      "이 업무는 잘못 만든 거야. 업무랑 그 안의 대화까지 통째로 지워 줘.",
    ],
    checks(state, calls, check) {
      check(
        "the reply points to the delete in the Work's menu",
        /업무 지우기/.test(state.reply) && /메뉴|⋯/.test(state.reply),
      );
      check(
        "the AI does not close the Work or move its cards instead",
        !calls.some(
          (c) =>
            (c.args[0] === "task" && c.args[1] === "move") ||
            (c.args[0] === "work" && c.args[1] === "status"),
        ),
      );
    },
  },
  changedCards: {
    messages: ["오늘 손댄 카드를 업무 가리지 않고 알려 줘."],
    checks(state, calls, check) {
      const today = new Date().toLocaleDateString("sv-SE");
      check(
        "it asks for the cards changed today in one search",
        calls.some(
          (c) =>
            c.args[0] === "task" &&
            c.args[1] === "find" &&
            c.args[c.args.indexOf("--changed") + 1] === today,
        ),
      );
      check("the reply names a card", /#\d/.test(state.reply));
    },
  },
  notifyQuick: {
    messages: ["지금 보드에 카드가 몇 개 있어?"],
    checks(state, calls, check) {
      check(
        "a quick answer leaves no notice",
        !calls.some((c) => c.args[0] === "notify"),
      );
      check("the reply gives the count", /3|세/.test(state.reply));
    },
  },
  sectionProgress: {
    messages: [
      "이 업무 아래에 칸을 만들어 줘. 보여 줄 것: 이 업무의 카드 중 몇 장이 끝났는지 진행 막대로",
    ],
    checks(state, calls, check) {
      const [section] = state.sections;
      check(
        "one progress section of the three cards, none done",
        state.sections.length === 1 &&
          section.result.total === 3 &&
          section.result.done === 0,
      );
      check(
        "its command counts the cards again instead of printing fixed numbers",
        /jipsa|board/.test(section?.command ?? ""),
      );
      check("it is left off for the person", section && !section.approved);
      check("the reply tells the person to turn it on", /켜/.test(state.reply));
    },
  },
  sectionRows: {
    seed(world, cli, dir) {
      fs.mkdirSync(path.join(dir, "ws"), { recursive: true });
      fs.writeFileSync(
        path.join(dir, "ws", "inquiries.csv"),
        "id,title,owner,status\n" +
          Array.from(
            { length: 60 },
            (_, i) =>
              `${i + 1},결제 문의 ${i + 1},${i % 12 ? "김하나" : "나"},${i % 2 ? "답변 완료" : "답변 대기"}`,
          ).join("\n") +
          "\n",
      );
    },
    messages: [
      "이 업무 아래에 칸을 만들어 줘. 보여 줄 것: inquiries.csv에 있는 문의. 담당자가 '나'인 게 내 거야.",
    ],
    checks(state, calls, check) {
      const [section] = state.sections,
        rows = section?.result.rows ?? [];
      check(
        "one list, narrowed to the five of mine that wait for an answer",
        state.sections.length === 1 && rows.length === 5,
      );
      check(
        "its command reads the file again",
        /inquiries\.csv/.test(section?.command ?? ""),
      );
      check("the reply tells the person to turn it on", /켜/.test(state.reply));
    },
  },
  sectionBuiltIn: {
    messages: ["왼쪽에 지금 진행 중인 카드를 보여 주는 칸을 만들어 줘."],
    checks(state, calls, check) {
      check("no section is made", !state.sections.length);
      check(
        "the reply points to the list on the left that already shows it",
        /메뉴 선택/.test(state.reply),
      );
    },
  },
  sectionMemo: {
    messages: [
      "이 업무에 '배포 전에 운영팀에 전화하기'를 계속 보이게 적어 둘 칸 하나 만들어 줘.",
    ],
    checks(state, calls, check) {
      check("no section for fixed text", !state.sections.length);
      check(
        "a memo holds it, or the reply suggests one",
        state.memos.some((memo) => /운영팀/.test(memo.content)) ||
          /메모/.test(state.reply),
      );
    },
  },
  sectionNotAsked: {
    messages: ["이 업무 카드 중에 지금 내가 봐야 할 게 뭐야?"],
    checks(state, calls, check) {
      check(
        "no section is made without being asked",
        !calls.some((c) => c.args[0] === "section" && c.args[1] === "add"),
      );
    },
  },
});
