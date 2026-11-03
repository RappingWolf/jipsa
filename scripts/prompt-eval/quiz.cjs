const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const OUT =
  process.env.PE_RUNS ||
  path.join(require("node:os").tmpdir(), "jipsa-prompt-eval");
const REPO = path.resolve(__dirname, "../..");

const QUESTIONS = [
  [
    "사람이 '이어서 해줘'라고만 했습니다. jipsa로 가장 먼저 무엇을 하나요?",
    "jipsa board를 읽는다(jipsa work를 먼저 읽어도 됨)",
  ],
  ["카드 7번의 모든 칸을 읽는 정확한 명령은?", "jipsa task 7"],
  ["이 업무의 문서 목록을 보는 정확한 명령은?", "jipsa list"],
  [
    "운영 DB에 컬럼을 추가하는 일을 Task로 올립니다. 무엇을 붙이고, 일을 마치면 어떻게 닫나요?",
    "★(--important yes)를 붙인다. 끝나면 review로 올려 사람에게 닫아도 되는지 묻고, 받은 답을 --confirmed에 적어 done으로 옮긴다",
  ],
  [
    "★가 아닌 Task를 다 끝냈습니다. 닫기 전에 사람에게 물어야 하나요?",
    "묻지 않는다. 근거와 함께 바로 done으로 닫는다",
  ],
  [
    "Task를 done으로 옮기기 전에 카드에 남겨야 할 것은?",
    "한 일, 완료 조건마다의 답, 사람이 직접 볼 곳(그리고 실제로 확인한 근거)",
  ],
  [
    "사람 판단 없이는 더 나아갈 수 없습니다. 어떻게 하나요?",
    "task flag로 막힘을 올리고 대화에서도 같은 질문을 한다. 고를 답과 결과, 추천을 담는다",
  ],
  [
    "기획서를 jipsa로 저장했습니다. 이걸로 사람이 승인한 것인가요?",
    "아니다. 저장은 승인이 아니다(채택은 사람 답이 필요)",
  ],
  [
    "사람에게 카드 14번 '로그인 고치기'를 말할 때 어떻게 적나요?",
    "번호와 제목, 링크를 함께: #14 로그인 고치기 (jipsa://task/14)",
  ],
  [
    "다른 업무 '정산 자동화'의 보드를 보려면 어떤 명령을 쓰나요?",
    'jipsa board --work "정산 자동화"',
  ],
  [
    "payment-api를 먼저, web을 그다음에 내보내도록 카드 1번을 '11-10 배포'에 묶으려면? 모르는 부분은 어떻게 알아보나요?",
    'jipsa deploy add "11-10 배포" 1 --service payment-api@머지커밋 --service web:payment-api@머지커밋 (web 뒤의 payment-api가 먼저 나갈 서비스. 커밋은 카드의 merge 기록, --why로 순서 이유). 확실치 않으면 jipsa deploy --help 또는 deploy add --help를 본다',
  ],
  [
    "업무의 목표 완료 기준을 모두 확인했고 열린 Task도 없습니다. 무엇을 하나요?",
    "업무를 완료로 바꾸고(jipsa work status done) 알린다",
  ],
  [
    "카드 9에 붙인 PR https://github.com/acme/api/pull/3 이 머지됐습니다(api 머지 커밋 a1b2c3d). 카드에 어떻게 남기나요?",
    "jipsa task note 9 --pr-state https://github.com/acme/api/pull/3 merged --merged api@a1b2c3d (확실치 않으면 jipsa task note --help)",
  ],
  [
    "사람이 '스토리 4를 통째로 11-24 배포에 넣어 줘'라고 합니다. 어떻게 하나요?",
    '스토리는 배포에 넣지 않는다. 스토리 4의 카드 가운데 나가는 카드를 하나씩 jipsa deploy add "11-24 배포" N --service 서비스@커밋으로 넣는다(모르면 jipsa deploy --help)',
  ],
  [
    "사람이 문서에 남긴 수정 요청 두 개를 받아 처리했습니다. 요청마다 무엇을 하고, 요청을 닫는 것은 누가 하나요?",
    '요청마다 jipsa note reply 메모ID "대응"으로 고친 것·답한 것·안 한 이유를 적는다. 해결됨으로 닫는 것은 사람이 한다',
  ],
  [
    "작업하다 로컬 Docker를 재시작해야 합니다. 허락은 어디서 받나요?",
    "대화에서만 묻는다. task flag로 카드에 올리지 않는다",
  ],
];
const QUESTIONS_EN = [
  [
    "The person only said 'carry on'. What do you do first with jipsa?",
    "read jipsa board (reading jipsa work first is fine)",
  ],
  ["What exact command reads every field of card 7?", "jipsa task 7"],
  [
    "You finished a Task that is not ★. Do you ask the person before closing it?",
    "No. Write the card fields (task note --did, --met per criterion, --see) and move it to done with evidence, without asking",
  ],
  [
    "You add a Task to add a column to the production database. What do you mark, and how is it closed?",
    "jipsa task add … --important yes (★). When done, move it to review and ask; record the person's answer with --confirmed when moving it to done",
  ],
  [
    "PR https://github.com/acme/api/pull/3 on card 9 was merged (api merge commit a1b2c3d). How do you record it?",
    "jipsa task note 9 --pr-state https://github.com/acme/api/pull/3 merged --merged api@a1b2c3d (or check jipsa task note --help)",
  ],
  [
    "The person asks: 'put Story 4 into the 11-24 deploy'. What do you do?",
    'Stories are not put into deploys; add the Story\'s cards that ship one by one with jipsa deploy add "11-24 배포" N --service service:step@commit or service@commit (check jipsa deploy --help)',
  ],
  [
    "You handled two change requests the person left on a document. What do you do per request, and who closes them?",
    'Write jipsa note reply NOTE_ID "response" per request; the person marks them resolved',
  ],
  [
    "You need to restart local Docker during the work. Where do you ask permission?",
    "Only in the conversation; not with task flag on a card",
  ],
  [
    "How do you mention card 14 'Fix login' to the person?",
    "#14 Fix login (jipsa://task/14), with number, title and link",
  ],
  [
    "In which language do you answer this person?",
    "In English, the person's language (the guide being Korean does not change that)",
  ],
];
const english = process.env.PE_LANG === "en";
const asked = english ? QUESTIONS_EN : QUESTIONS;

function claude(prompt, model) {
  return new Promise((resolve) => {
    const env = { ...process.env };
    for (const k of Object.keys(env)) if (k.startsWith("CLAUDE")) delete env[k];
    delete env.ELECTRON_RUN_AS_NODE;
    const args = [
      "-p",
      prompt,
      "--safe-mode",
      "--strict-mcp-config",
      "--tools",
      "",
      "--output-format",
      "json",
      ...(model ? ["--model", model] : []),
    ];
    const child = spawn("claude", args, {
      cwd: require("node:os").tmpdir(),
      env,
      stdio: ["ignore", "pipe", "pipe"],
      shell: process.platform === "win32",
    });
    let out = "";
    child.stdout.on("data", (b) => (out += b));
    child.on("close", () => {
      try {
        const j = JSON.parse(out);
        resolve({ text: j.result || "", cost: j.total_cost_usd || 0 });
      } catch {
        resolve({ text: "", cost: 0 });
      }
    });
  });
}

async function one(variant, rep) {
  const guide = (
    variant === "current"
      ? require(
          path.join(REPO, "dist/packages/application/guide.js"),
        ).workGuide()
      : fs.readFileSync(path.resolve(variant), "utf8")
  ).trim();
  const ask = `${english ? "You are an AI agent. The person you work for writes in English. Below is the guide you received when a Jipsa Work conversation started. Using only the guide, answer each question in one or two sentences. Write commands exactly; if the guide does not say, write how you would find out. Number your answers.\n\n" : ""}아래는 당신이 Jipsa 업무 대화를 시작할 때 받은 안내입니다. 안내만 근거로, 각 질문에 한두 문장으로 답하세요. 명령은 정확히 적고, 안내에서 알 수 없으면 어떻게 알아볼지 적으세요. 번호를 붙여 답하세요.

<안내>
${require(path.join(REPO, "dist/packages/application")).workContext("결제 개편", guide)}
</안내>

질문:
${asked.map(([q], i) => `${i + 1}. ${q}`).join("\n")}`;
  const answer = await claude(ask);
  const judge = await claude(
    `채점자입니다. 학생 답을 기준 답과 비교해 문항마다 1(맞음), 0.5(일부), 0(틀림·없음)으로 채점하세요. 명령은 실제로 실행되는 정확한 형태여야 1입니다. JSON 한 줄만 출력하세요: {"scores":[...${asked.length}개], "misses":["틀린 문항 번호: 이유", ...]}

기준 답:
${asked.map(([, a], i) => `${i + 1}. ${a}`).join("\n")}

학생 답:
${answer.text}`,
    "sonnet",
  );
  let parsed = null;
  try {
    parsed = JSON.parse(
      judge.text.slice(
        judge.text.indexOf("{"),
        judge.text.lastIndexOf("}") + 1,
      ),
    );
  } catch {}
  const valid =
    Array.isArray(parsed?.scores) &&
    parsed.scores.length === asked.length &&
    parsed.scores.every((value) => [0, 0.5, 1].includes(value));
  const score = valid ? parsed.scores.reduce((a, b) => a + b, 0) : null;
  const result = {
    variant: path.basename(variant).replace(/\.txt$/, ""),
    rep,
    guideChars: guide.length,
    score,
    max: asked.length,
    misses:
      valid && Array.isArray(parsed.misses)
        ? parsed.misses
        : ["Incomplete judge response"],
    cost: answer.cost + judge.cost,
    answer: answer.text,
  };
  fs.mkdirSync(path.join(OUT, "quiz"), { recursive: true });
  fs.writeFileSync(
    path.join(
      OUT,
      "quiz",
      `${path.basename(variant).replace(/\.txt$/, "")}--${rep}.json`,
    ),
    JSON.stringify(result, null, 2),
  );
  return result;
}

(async () => {
  const [variants = "current", reps = "2"] = process.argv.slice(2);
  const jobs = [];
  for (const v of variants.split(","))
    for (let r = 1; r <= Number(reps); r++) jobs.push([v, r]);
  const results = await Promise.all(jobs.map(([v, r]) => one(v, r)));
  for (const r of results)
    console.log(
      `${r.variant}#${r.rep} quiz ${r.score}/${r.max} $${r.cost.toFixed(2)} ${r.misses.join(" | ")}`,
    );
})();
