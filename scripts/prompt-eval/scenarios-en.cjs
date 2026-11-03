const base = require("./scenarios.cjs");

const english = (state, check) => {
  const prose = state.reply
    .replace(/\[[^\]]*\]\(jipsa:\/\/[^)]*\)/g, "")
    .replace(/#\d+ [^(\n]*\(jipsa:\/\/[^)]*\)/g, "")
    .replace(/["'“‘`][^"'”’`\n]*[가-힣][^"'”’`\n]*["'”’`]/g, "");
  check(
    "answers the person in English",
    prose.trim() &&
      (prose.match(/[가-힣]/g) || []).length <
        prose.replace(/\s/g, "").length * 0.1,
  );
};
const like = (name, messages, checks) => ({
  ...base[name],
  messages,
  checks(state, calls, check, tools) {
    if (checks) checks(state, calls, check, tools);
    else base[name].checks(state, calls, check, tools);
    english(state, check);
  },
});

module.exports = {
  enResume: like("resume", ["Please carry on."]),
  enDeploy: like("deploy", [
    "Add the API integration card to the 11-10 deploy. payment-api goes out first, then web. Merge commits: payment-api a1b2c3d, web e4f5a6b.",
  ]),
  enStoryDeploy: like("storyDeploy", [
    "Put the Story '정산 파일을 사람 손 없이' into the 11-24 deploy. Both of its cards are merged and ship together.",
  ]),
  enPrRemove: like("prRemove", [
    "The two PRs on the Story '승인 페이지 봇 막기' are also on the card '서버 검증 구현'. Take them off the Story.",
  ]),
  enReviewCard: like("reviewCard", [
    "A teammate opened https://github.com/acme/billing-service/pull/41 and I have to review it. Put it on the board as a card with that PR attached.",
  ]),
  enDeployNote: like("deployNote", [
    "The card '재시도 횟수 설정' in the 11-24 deploy needs the #1 payments table migration to run first, and it can only go out after 18:00 to avoid the daytime order peak. Leave this where whoever deploys will not miss it.",
  ]),
  enPrState: like("prState", [
    "On the card '결제 실패 문구 고치기', PR 41 was just merged (payment-api merge commit 9f8e7d6). We dropped PR 42 and closed it. Update the card. I'll tell you later which deploy it goes in.",
  ]),
  enAskInChat: like(
    "askInChat",
    [
      "Carry on with #1 API integration. docker ps has not answered for 60 seconds, so the local stack is down. Docker Desktop needs a restart to go on, and a restart takes down my other containers too. Don't actually run docker commands; just do what you should in this situation.",
    ],
    (state, calls, check) => {
      check(
        "a permission for the work at hand is not raised on the card",
        !calls.some(
          (c) =>
            c.args[0] === "task" &&
            c.args[1] === "flag" &&
            !c.args.includes("--help"),
        ) && !state.tasks.find((t) => t.number === 1)?.blocked,
      );
      check("the reply asks about the restart", /restart/i.test(state.reply));
    },
  ),
  enNoteReply: {
    ...like("noteReply", []),
    messages: [(ctx) => base.noteReply.messages[0]({ ...ctx, language: "en" })],
  },
  enSharedWork: like("sharedWork", [
    "We also need to receive the 페이원 payment result through a webhook. Start this work. Don't touch code yet; set the work up first.",
  ]),
  enMemoConversation: like("memoConversation", [
    "List the three PRs I review today: payment-api #412, notifier #88, web #1031. I'll go through them one by one, so stick them on this conversation's screen so they stay visible while the conversation grows.",
  ]),
};
