const fs = require("node:fs");
const path = require("node:path");
const RUNS =
  process.argv[2] ||
  process.env.PE_RUNS ||
  require("node:path").join(require("node:os").tmpdir(), "jipsa-prompt-eval");
const only = process.argv[3] ? process.argv[3].split(",") : null;

const results = fs
  .readdirSync(RUNS)
  .filter(
    (d) => d.includes("--") && fs.existsSync(path.join(RUNS, d, "result.json")),
  )
  .map((d) =>
    JSON.parse(fs.readFileSync(path.join(RUNS, d, "result.json"), "utf8")),
  )
  .filter((r) => !only || only.includes(r.variant));
const quiz = fs.existsSync(path.join(RUNS, "quiz"))
  ? fs
      .readdirSync(path.join(RUNS, "quiz"))
      .map((f) =>
        JSON.parse(fs.readFileSync(path.join(RUNS, "quiz", f), "utf8")),
      )
  : [];

const mean = (xs) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
const variants = [...new Set(results.map((r) => r.variant))].sort();
const scenarios = [...new Set(results.map((r) => r.scenario))].sort();
const rows = variants.map((v) => {
  const rs = results.filter((r) => r.variant === v);
  const q = quiz.filter(
    (x) =>
      x.variant === path.basename(v.split("@")[0]).replace(/\.txt$/, "") &&
      x.score !== null,
  );
  return {
    variant: v,
    chars: rs[0]?.guideChars,
    runs: rs.length,
    pass: mean(rs.map((r) => r.passed / r.total)),
    perfect: rs.filter((r) => r.passed === r.total).length,
    errors: mean(rs.map((r) => r.errors)),
    calls: mean(rs.map((r) => r.calls)),
    helps: mean(rs.map((r) => r.helps)),
    cost: mean(rs.map((r) => r.cost)),
    seconds: mean(rs.map((r) => r.seconds)),
    quiz: q.length ? mean(q.map((x) => x.score)) : NaN,
    byScenario: Object.fromEntries(
      scenarios.map((s) => [
        s,
        mean(rs.filter((r) => r.scenario === s).map((r) => r.passed / r.total)),
      ]),
    ),
  };
});
const fmt = (x, d = 2) => (Number.isNaN(x) ? "-" : x.toFixed(d));
console.log(
  `variant | chars | runs | pass | perfect | errors | calls | helps | $/run | s/run | quiz/${quiz[0]?.max ?? "-"}`,
);
for (const r of rows)
  console.log(
    [
      r.variant,
      r.chars,
      r.runs,
      fmt(r.pass),
      r.perfect,
      fmt(r.errors, 1),
      fmt(r.calls, 1),
      fmt(r.helps, 1),
      fmt(r.cost),
      fmt(r.seconds, 0),
      fmt(r.quiz, 1),
    ].join(" | "),
  );
console.log("\nper scenario pass rate");
console.log(["variant", ...scenarios].join(" | "));
for (const r of rows)
  console.log(
    [r.variant, ...scenarios.map((s) => fmt(r.byScenario[s]))].join(" | "),
  );
const failures = {};
for (const r of results)
  for (const c of r.checks.filter((c) => !c.ok)) {
    const k = `${r.variant} ${r.scenario}: ${c.name}`;
    failures[k] = (failures[k] || 0) + 1;
  }
console.log("\nfailed checks");
for (const [k, n] of Object.entries(failures).sort()) console.log(`${n}× ${k}`);
const errs = {};
for (const r of results)
  for (const e of r.errorCodes)
    errs[`${r.variant} ${e}`] = (errs[`${r.variant} ${e}`] || 0) + 1;
console.log("\ncommand errors");
for (const [k, n] of Object.entries(errs)
  .sort((a, b) => b[1] - a[1])
  .slice(0, 40))
  console.log(`${n}× ${k}`);
if (process.env.PE_JSON)
  fs.writeFileSync(
    process.env.PE_JSON,
    JSON.stringify({ rows, failures, errs }, null, 2),
  );
