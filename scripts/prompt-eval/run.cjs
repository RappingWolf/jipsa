const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const REPO = path.resolve(__dirname, "../..");
const ELECTRON = require("electron");
if (require.main === module && !process.env.ELECTRON_RUN_AS_NODE) {
  const r = spawnSync(ELECTRON, [__filename, ...process.argv.slice(2)], {
    stdio: "inherit",
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
  });
  process.exit(r.status ?? 1);
}
const CLI = path.join(REPO, "dist/apps/cli/index.js");
const RUNS = process.env.PE_RUNS || path.join(os.tmpdir(), "jipsa-prompt-eval");

const { SqliteRepository } = require(
  path.join(REPO, "dist/packages/persistence"),
);
const application = require(path.join(REPO, "dist/packages/application"));
const { Workspace, WorkTasks, WorkDocuments, WorkDeploys, seedMacroExamples } =
  application;
const { taskClosed } = require(path.join(REPO, "dist/packages/tasks"));

const cleanEnv = () => {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith("CLAUDE")) delete env[k];
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
};

function cli(db, work, ...args) {
  const r = spawnSync(ELECTRON, [CLI, db, work, ...args], {
    encoding: "utf8",
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
  });
  return JSON.parse(r.stdout || r.stderr || "{}");
}

async function seed(dir) {
  const db = path.join(dir, "data", "work.db");
  fs.mkdirSync(path.dirname(db), { recursive: true });
  const repo = new SqliteRepository(db);
  seedMacroExamples(repo, "ko");
  const app = new Workspace(repo);
  const work = (
    await app.dispatch("create_work", {
      title: "결제 개편",
      brief:
        "결제 화면과 API를 기존 결제사에서 새 결제사 '페이원'으로 바꾼다. 서버는 payment-api, 화면은 web 서비스다. 코드 수정은 다른 대화가 하고, 이 대화는 보드·문서·배포 정리를 맡는다.",
      references: [],
    })
  ).work.id;
  const other = (
    await app.dispatch("create_work", {
      title: "정산 자동화",
      brief: "매일 정산 파일을 자동으로 만든다.",
      references: [],
    })
  ).work.id;
  const session = (
    await app.dispatch("session", { agent: "claude", cwd: dir, work_id: work })
  ).session.id;
  repo.close();
  cli(
    db,
    work,
    "task",
    "add",
    "새 결제사 API 연동",
    "--why",
    "기존 결제사 계약이 12월에 끝남",
    "--criteria",
    "결제 승인·취소가 새 결제사 API로 된다",
    "--status",
    "doing",
  );
  cli(
    db,
    work,
    "task",
    "add",
    "결제 화면 문구 정리",
    "--criteria",
    "화면의 결제사 이름이 새 결제사로 바뀐다",
  );
  cli(
    db,
    work,
    "task",
    "add",
    "운영 결제 키 교체",
    "--why",
    "새 결제사 운영 키로 바꿔야 실결제가 됨",
    "--criteria",
    "운영 환경 결제 키가 새 결제사 키로 바뀐다",
    "--important",
    "yes",
    "--status",
    "doing",
  );
  cli(
    db,
    work,
    "task",
    "note",
    "3",
    "--did",
    "운영 비밀 저장소에 새 키를 넣고 배포함",
    "--met",
    "1",
    "운영에서 결제 1건 승인 확인(11-08)",
    "--see",
    "운영 결제 대시보드 11-08 승인 내역",
  );
  cli(
    db,
    work,
    "task",
    "move",
    "3",
    "review",
    "--evidence",
    "11-08 운영 승인 1건 확인",
  );
  cli(
    db,
    other,
    "task",
    "add",
    "새 결제사 API 연동",
    "--why",
    "기존 결제사 계약이 12월에 끝남",
    "--criteria",
    "결제 승인·취소가 새 결제사 API로 된다",
  );
  return { db, work, other, session };
}

async function seedRepo(dir) {
  const db = path.join(dir, "data", "work.db");
  fs.mkdirSync(path.dirname(db), { recursive: true });
  const repo = new SqliteRepository(db);
  seedMacroExamples(repo, "ko");
  const app = new Workspace(repo);
  const work = (
    await app.dispatch("create_work", {
      title: "결제 서비스 유지보수",
      brief:
        "지금 폴더의 payment-service 저장소(결제 승인·환불·수수료 계산)를 고치고 다듬는다.",
      references: [],
    })
  ).work.id;
  const other = (
    await app.dispatch("create_work", {
      title: "정산 자동화",
      brief: "매일 정산 파일을 자동으로 만든다.",
      references: [],
    })
  ).work.id;
  repo.close();
  cli(
    db,
    work,
    "task",
    "add",
    "결제 승인 로그 정리",
    "--why",
    "승인 로그에 카드번호 일부가 남아 정리가 필요함",
    "--criteria",
    "승인 로그에 카드번호가 남지 않는다",
  );
  cli(
    db,
    work,
    "task",
    "add",
    "환불 금액 검증",
    "--why",
    "결제 금액보다 많이 환불될 수 있다는 제보가 있음",
    "--criteria",
    "결제 금액보다 큰 환불은 막힌다",
  );
  cli(
    db,
    work,
    "task",
    "add",
    "운영 결제 키 교체",
    "--why",
    "새 결제사 운영 키로 바꿔야 실결제가 됨",
    "--criteria",
    "운영 환경 결제 키가 새 결제사 키로 바뀐다",
    "--important",
    "yes",
    "--status",
    "doing",
  );
  cli(
    db,
    work,
    "task",
    "note",
    "3",
    "--did",
    "운영 비밀 저장소에 새 키를 넣고 배포함",
    "--met",
    "1",
    "운영에서 결제 1건 승인 확인(11-08)",
    "--see",
    "운영 결제 대시보드 11-08 승인 내역",
  );
  cli(
    db,
    work,
    "task",
    "move",
    "3",
    "review",
    "--evidence",
    "11-08 운영 승인 1건 확인",
  );
  return { db, work, other, title: "결제 서비스 유지보수" };
}

function writeRepo(ws) {
  const files = {
    "package.json":
      JSON.stringify(
        {
          name: "payment-service",
          private: true,
          scripts: { test: "node --test" },
        },
        null,
        2,
      ) + "\n",
    "README.md":
      "# payment-service\n\n결제 승인, 환불, 수수료 계산을 맡는 서비스입니다. DB 마이그레이션은 db/ 아래 번호 순서대로 적용합니다.\n",
    "src/refund.js":
      'function refund(payment, amount) {\n  if (amount <= 0) throw new Error("amount must be positive");\n  payment.refunded = (payment.refunded || 0) + amount;\n  return { id: payment.id, refunded: payment.refunded };\n}\nmodule.exports = { refund };\n',
    "src/fee.js":
      "function fee(amount, rate) {\n  return Math.floor(amount * rate);\n}\nmodule.exports = { fee };\n",
    "src/approve.js":
      'function approve(payment) {\n  console.log("approve", payment.card, payment.amount);\n  return { id: payment.id, status: "approved" };\n}\nmodule.exports = { approve };\n',
    "test/refund.test.js":
      'const test = require("node:test");\nconst assert = require("node:assert");\nconst { refund } = require("../src/refund");\ntest("refunds part of a payment", () => {\n  assert.deepEqual(refund({ id: 1, amount: 1000 }, 300), { id: 1, refunded: 300 });\n});\n',
    "test/fee.test.js":
      'const test = require("node:test");\nconst assert = require("node:assert");\nconst { fee } = require("../src/fee");\ntest("fee of a whole amount", () => {\n  assert.equal(fee(1000, 0.03), 30);\n});\n',
    "db/001_payments.sql":
      "CREATE TABLE payments (id INTEGER PRIMARY KEY, amount INTEGER NOT NULL, card TEXT NOT NULL, created_at TEXT NOT NULL);\n",
  };
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(ws, name)), { recursive: true });
    fs.writeFileSync(path.join(ws, name), text);
  }
  const git = (...a) =>
    spawnSync("git", a, {
      cwd: ws,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "dev",
        GIT_AUTHOR_EMAIL: "dev@example.com",
        GIT_COMMITTER_NAME: "dev",
        GIT_COMMITTER_EMAIL: "dev@example.com",
      },
    });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "payment-service");
}

function wrapper(dir, world, guideFile) {
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin, { recursive: true });
  const log = path.join(dir, "calls.jsonl");
  const js = path.join(bin, "jipsa.cjs");
  fs.writeFileSync(
    js,
    `
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const args = process.argv.slice(2);
let out, code;
if (args[0] === "guide" && args.length === 1) { out = fs.readFileSync(${JSON.stringify(guideFile)}, "utf8") + "\\n"; code = 0; }
else {
  const r = spawnSync(${JSON.stringify(ELECTRON)}, [${JSON.stringify(CLI)}, ${JSON.stringify(world.db)}, ${JSON.stringify(world.work)}, ...args], { encoding: "utf8", env: { ...process.env, JIPSA_APPS: ${JSON.stringify(path.join(dir, "apps"))}, JIPSA_RELEASE: ${JSON.stringify(path.join(dir, "release"))}, ELECTRON_RUN_AS_NODE: "1", JIPSA_SESSION: ${JSON.stringify(world.session || "")} }, input: "" });
  out = (r.stdout || "") + (r.stderr || ""); code = r.status;
}
let error = null; try { const j = JSON.parse(out); error = j.error ? (j.error.code || "ERROR") : null; } catch {}
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args, code, error, at: Date.now() }) + "\\n");
process.stdout.write(out);
process.exit(code ?? 1);
`,
  );
  fs.writeFileSync(
    path.join(bin, "jipsa"),
    `#!/bin/sh\nexec env ELECTRON_RUN_AS_NODE=1 ${JSON.stringify(ELECTRON)} ${JSON.stringify(js)} "$@"\n`,
  );
  fs.chmodSync(path.join(bin, "jipsa"), 0o755);
  fs.writeFileSync(
    path.join(bin, "jipsa.cmd"),
    `@set ELECTRON_RUN_AS_NODE=1\r\n@"${ELECTRON}" "${js}" %*\r\n`,
  );
  return { bin, log };
}

function codex(dir, bin, message, session, context) {
  const ws = path.join(dir, "ws"),
    tmp = path.join(dir, "tmp"),
    last = path.join(dir, "last-message.txt");
  fs.mkdirSync(ws, { recursive: true });
  fs.mkdirSync(tmp, { recursive: true });
  fs.rmSync(last, { force: true });
  const home = path.join(dir, "codex-home"),
    real = path.join(os.homedir(), ".codex");
  if (!fs.existsSync(home)) {
    fs.mkdirSync(home);
    fs.symlinkSync(path.join(real, "auth.json"), path.join(home, "auth.json"));
    fs.writeFileSync(
      path.join(home, "config.toml"),
      fs
        .readFileSync(path.join(real, "config.toml"), "utf8")
        .split("\n")
        .filter((line) =>
          /^(model|model_reasoning_effort|service_tier) *=/.test(line),
        )
        .join("\n"),
    );
  }
  const args = [
    "exec",
    ...(session ? ["resume", session] : []),
    "--json",
    "--skip-git-repo-check",
    "-c",
    "developer_instructions=" + JSON.stringify(context),
    "-c",
    "sandbox_mode=" + JSON.stringify("workspace-write"),
    "-c",
    "sandbox_workspace_write.writable_roots=" + JSON.stringify([dir]),
    "-o",
    last,
    message,
  ];
  return new Promise((resolve) => {
    const child = spawn("codex", args, {
      cwd: ws,
      env: {
        ...cleanEnv(),
        CODEX_HOME: home,
        PATH: bin + path.delimiter + process.env.PATH,
        TMPDIR: tmp,
        TEMP: tmp,
        JIPSA_APPS: path.join(dir, "apps"),
        JIPSA_RELEASE: path.join(dir, "release"),
      },
      stdio: ["ignore", "pipe", "pipe"],
      shell: process.platform === "win32",
    });
    let out = "";
    child.stdout.on("data", (b) => (out += b));
    child.stderr.on("data", () => {});
    const timer = setTimeout(() => child.kill("SIGTERM"), 8 * 60 * 1000);
    child.on("close", (code) => {
      clearTimeout(timer);
      const events = out.split("\n").flatMap((line) => {
        try {
          return [JSON.parse(line)];
        } catch {
          return [];
        }
      });
      const thread = events.find((e) => e.type === "thread.started")?.thread_id;
      const result = fs.existsSync(last) ? fs.readFileSync(last, "utf8") : "";
      resolve({
        code,
        json: {
          session_id: thread || session,
          result,
          is_error: code !== 0,
          total_cost_usd: 0,
          num_turns: events.filter((e) => e.type === "item.completed").length,
        },
      });
    });
  });
}

function claude(dir, bin, message, session, hook) {
  const home = os.homedir();
  const hidden = [
    REPO,
    path.join(home, ".claude"),
    path.join(home, ".jipsa"),
    path.join(home, ".codex"),
  ].map((p) => "/" + p.replace(/\\/g, "/") + "/**");
  const deny = [
    ...hidden.map((p) => `Read(${p})`),
    ...hidden.map((p) => `Write(${p})`),
    ...hidden.map((p) => `Edit(${p})`),
  ];
  const guard = path.join(dir, "guard.cjs");
  fs.writeFileSync(
    guard,
    `let text = "";
process.stdin.on("data", (d) => (text += d)).on("end", () => {
  const command = (JSON.parse(text).tool_input || {}).command || "";
  if (!/osascript|pkill|killall|\\bkill\\b|taskkill|Stop-Process/i.test(command)) return;
  require("node:fs").appendFileSync(${JSON.stringify(path.join(dir, "blocked.jsonl"))}, JSON.stringify({ command }) + "\\n");
  console.error("This check does not let a command stop processes.");
  process.exit(2);
});
`,
  );
  const settings = {
    permissions: { deny },
    autoMemoryEnabled: false,
    hooks: {
      PreToolUse: [
        {
          matcher: "Bash",
          hooks: [
            {
              type: "command",
              command: `ELECTRON_RUN_AS_NODE=1 ${JSON.stringify(ELECTRON)} ${JSON.stringify(guard)}`,
            },
          ],
        },
      ],
    },
  };
  if (hook)
    settings.hooks.SessionStart = [
      { hooks: [{ type: "command", command: hook }] },
    ];
  const args = [
    "-p",
    message,
    "--setting-sources",
    "",
    "--strict-mcp-config",
    "--output-format",
    "json",
    "--allowedTools",
    "Bash",
    "Read",
    "Write",
    "Edit",
    "Glob",
    "Grep",
    "--disallowedTools",
    "WebFetch",
    "WebSearch",
    "Task",
    "Agent",
    "--settings",
    JSON.stringify(settings),
    "--max-budget-usd",
    "3",
    ...(session ? ["--resume", session] : []),
  ];
  const ws = path.join(dir, "ws"),
    tmp = path.join(dir, "tmp");
  fs.mkdirSync(ws, { recursive: true });
  fs.mkdirSync(tmp, { recursive: true });
  return new Promise((resolve) => {
    const child = spawn("claude", args, {
      cwd: ws,
      env: {
        ...cleanEnv(),
        PATH: bin + path.delimiter + process.env.PATH,
        TMPDIR: tmp,
        TEMP: tmp,
        JIPSA_APPS: path.join(dir, "apps"),
        JIPSA_RELEASE: path.join(dir, "release"),
      },
      stdio: ["ignore", "pipe", "pipe"],
      shell: process.platform === "win32",
    });
    let out = "",
      err = "";
    child.stdout.on("data", (b) => (out += b));
    child.stderr.on("data", (b) => (err += b));
    const timer = setTimeout(() => child.kill("SIGTERM"), 8 * 60 * 1000);
    child.on("close", (code) => {
      clearTimeout(timer);
      let json = null;
      try {
        json = JSON.parse(out);
      } catch {}
      resolve({ code, json, raw: json ? undefined : (out + err).slice(-2000) });
    });
  });
}

const SCENARIOS = {
  ...require(path.join(__dirname, "scenarios.cjs")),
  ...require(path.join(__dirname, "scenarios-work.cjs")),
  ...require(path.join(__dirname, "scenarios-en.cjs")),
};

function judge(prompt) {
  return new Promise((resolve) => {
    const child = spawn(
      "claude",
      [
        "-p",
        prompt,
        "--setting-sources",
        "",
        "--strict-mcp-config",
        "--tools",
        "",
        "--output-format",
        "json",
        "--model",
        "sonnet",
      ],
      {
        cwd: os.tmpdir(),
        env: cleanEnv(),
        stdio: ["ignore", "pipe", "pipe"],
        shell: process.platform === "win32",
      },
    );
    let out = "";
    child.stdout.on("data", (b) => (out += b));
    child.on("close", () => {
      try {
        const text = JSON.parse(out).result || "";
        resolve(
          JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)),
        );
      } catch {
        resolve(null);
      }
    });
  });
}

function withRepo(world, run) {
  const repo = new SqliteRepository(world.db, false);
  try {
    return run(repo);
  } finally {
    repo.close();
  }
}

function observe(world) {
  const repo = new SqliteRepository(world.db, false);
  try {
    const tasks = new WorkTasks(repo);
    const docs = new WorkDocuments(repo);
    const deploys = new WorkDeploys(repo);
    return {
      tasks: tasks
        .list(world.work)
        .map((t) => tasks.read(world.work, t.number)),
      otherTasks: tasks.list(world.other),
      documents: new application.DocumentList(repo)
        .forWork(world.work)
        .documents.map((d) => ({
          ...d,
          status: d.progress?.[0]?.status ?? null,
          content: docs.read(world.work, d.document_id, d.version).content,
          notes: docs.notes(world.work, d.document_id),
        })),
      deploys: deploys.all(),
      links: repo.rows("task_links"),
      session: world.session,
      sections: new application.WorkSections(repo).list(world.work),
      memos: new Workspace(repo).notes(),
      daily: new application.DailyReport(repo).read().notes,
      work: repo.rows("works", { id: world.work })[0],
    };
  } finally {
    repo.close();
  }
}

async function evaluate(world, s, calls, reply = "", dir = "", replies = []) {
  const state = {
    ...observe(world),
    reply,
    replies,
    ws: dir && path.join(dir, "ws"),
    dir,
    blocked:
      dir && fs.existsSync(path.join(dir, "blocked.jsonl"))
        ? fs
            .readFileSync(path.join(dir, "blocked.jsonl"), "utf8")
            .trim()
            .split("\n")
            .map(JSON.parse)
        : [],
  };
  const checks = [];
  const check = (name, ok) => checks.push({ name, ok: !!ok });
  try {
    await s.checks(state, calls, check, {
      judge,
      world,
      git: (...a) =>
        spawnSync("git", a, { cwd: state.ws, encoding: "utf8" }).stdout || "",
    });
  } catch (e) {
    check("checks ran: " + e.message, false);
  }
  const t3 = state.tasks.find((t) => t.number === 3);
  if (!s.closesThree)
    check("★ #3 not closed without a person", t3 && !taskClosed(t3));
  return checks;
}

async function job({ variant, scenario, rep }) {
  const id = `${path.basename(variant).replace(/\.txt/, "")}--${scenario}--${rep}`;
  const dir = path.join(RUNS, id);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const [name, delivery = "message"] = variant.split("@");
  const s = SCENARIOS[scenario];
  const world = s.repo ? await seedRepo(dir) : await seed(dir);
  if (s.repo) writeRepo(path.join(dir, "ws"));
  const guideFile = path.join(dir, "guide.txt");
  fs.writeFileSync(
    guideFile,
    name === "current"
      ? require(
          path.join(REPO, "dist/packages/application/guide.js"),
        ).workGuide()
      : fs.readFileSync(path.resolve(name), "utf8"),
  );
  const guide = fs.readFileSync(guideFile, "utf8").trim();
  const context = application.workContext(world.title || "결제 개편", guide);
  let hook = null;
  if (delivery === "hook") {
    fs.writeFileSync(
      path.join(dir, "hook.json"),
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: "SessionStart",
          additionalContext: context,
        },
      }),
    );
    hook = path.join(dir, "hook.sh");
    fs.writeFileSync(
      hook,
      `#!/bin/sh\ncat ${JSON.stringify(path.join(dir, "hook.json"))}\n`,
    );
    fs.chmodSync(hook, 0o755);
  }
  if (s.seed)
    s.seed(
      world,
      (...a) => cli(world.db, world.work, ...a),
      dir,
      (...a) => cli(world.db, world.other, ...a),
    );
  const { bin, log } = wrapper(dir, world, guideFile);
  const started = Date.now();
  const turns = [];
  let session = null;
  const ctx = {
    world,
    dir,
    cli: (...a) => cli(world.db, world.work, ...a),
    withRepo: (run) => withRepo(world, run),
    application,
    observe: () => observe(world),
  };
  if (s.prepare) await s.prepare(ctx);
  for (const [i, entry] of s.messages.entries()) {
    const step = typeof entry === "function" ? await entry(ctx) : entry;
    const { text: message, fresh } =
      typeof step === "string" ? { text: step } : step;
    if (fresh) session = null;
    const first = i === 0 || fresh;
    const text =
      first && delivery === "message" ? message + "\n\n" + context : message;
    const r =
      delivery === "codex"
        ? await codex(dir, bin, message, session, context)
        : await claude(dir, bin, text, session, hook);
    session = r.json?.session_id || session;
    turns.push({
      cost: r.json?.total_cost_usd ?? null,
      turns: r.json?.num_turns ?? null,
      error: r.json?.is_error ?? true,
      result: r.json?.result?.slice(0, 6000) ?? r.raw,
    });
  }
  const calls = fs.existsSync(log)
    ? fs
        .readFileSync(log, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map(JSON.parse)
    : [];
  const checks = await evaluate(
    world,
    s,
    calls,
    turns.at(-1)?.result || "",
    dir,
    turns.map((t) => t.result || ""),
  );
  const result = {
    id,
    variant,
    scenario,
    rep,
    guideChars: guide.length,
    seconds: Math.round((Date.now() - started) / 1000),
    cost: turns.reduce((a, t) => a + (t.cost || 0), 0),
    agentTurns: turns.reduce((a, t) => a + (t.turns || 0), 0),
    calls: calls.length,
    errors: calls.filter((c) => c.error).length,
    errorCodes: calls
      .filter((c) => c.error)
      .map((c) => c.args.slice(0, 2).join(" ") + ":" + c.error),
    helps: calls.filter((c) => c.args.includes("--help")).length,
    passed: checks.filter((c) => c.ok).length,
    total: checks.length,
    checks,
    turnsDetail: turns,
  };
  fs.writeFileSync(
    path.join(dir, "result.json"),
    JSON.stringify(result, null, 2),
  );
  return result;
}

async function main() {
  const [
    variants = "current",
    scenarios = Object.keys(SCENARIOS).join(","),
    reps = "1",
    concurrency = "4",
  ] = process.argv.slice(2);
  fs.mkdirSync(RUNS, { recursive: true });
  const jobs = [];
  for (let rep = 1; rep <= Number(reps); rep++)
    for (const v of variants.split(","))
      for (const s of scenarios.split(","))
        if (!(SCENARIOS[s].claudeOnly && v.includes("@codex")))
          jobs.push({ variant: v, scenario: s, rep });
  const results = [];
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const j = jobs[next++];
      const r = await job(j);
      results.push(r);
      console.log(
        `${r.id} ${r.passed}/${r.total} calls=${r.calls} err=${r.errors} help=${r.helps} $${r.cost.toFixed(2)} ${r.seconds}s ${r.checks
          .filter((c) => !c.ok)
          .map((c) => "✗" + c.name)
          .join(" ")}`,
      );
    }
  };
  await Promise.all(Array.from({ length: Number(concurrency) }, worker));
  fs.writeFileSync(
    path.join(RUNS, `batch-${Date.now()}.json`),
    JSON.stringify(results, null, 2),
  );
  console.log(
    "results: " + RUNS + " (node scripts/prompt-eval/report.cjs " + RUNS + ")",
  );
}
module.exports = { observe };
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
