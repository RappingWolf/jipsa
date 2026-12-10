const { spawnSync } = require("node:child_process");
const {
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
} = require("node:fs");
const { join } = require("node:path");
const electron = require("electron");
const realCli = [
  "verify-activity-capture.cjs",
  "verify-document-command.cjs",
  "verify-session-identity.cjs",
];
if (spawnSync("pgrep", ["-f", electron + " \\.$"]).status === 0) {
  console.error("이 폴더에서 npm start로 켠 Jipsa를 먼저 끄세요.");
  process.exit(1);
}
const tmp = realpathSync(mkdtempSync("/tmp/jipsa-verify-"));
const failed = [];
for (const name of readdirSync("scripts")
  .filter((name) => /^verify-.+\.cjs$/.test(name))
  .filter(
    (name) => process.argv.includes("--real-cli") || !realCli.includes(name),
  )) {
  const file = join("scripts", name),
    app = /require\("electron"\)|hidden-windows/.test(
      readFileSync(file, "utf8"),
    );
  const run = () =>
    spawnSync(electron, [file], {
      stdio: "inherit",
      timeout: 180000,
      killSignal: "SIGKILL",
      env: {
        ...process.env,
        TMPDIR: tmp,
        ...(app ? {} : { ELECTRON_RUN_AS_NODE: "1" }),
      },
    });
  console.log("▶ " + name);
  let result = run();
  if (result.status !== 0 && process.env.CI) {
    console.log("↻ " + name + " failed once on CI; running it again");
    result = run();
  }
  if (result.status !== 0) {
    if (result.error) console.error(result.error.message);
    failed.push(name);
  }
}
if (failed.length) console.log("실패: " + failed.join(", ") + "\n로그: " + tmp);
else {
  rmSync(tmp, { recursive: true, force: true });
  console.log("모두 통과");
}
process.exit(failed.length ? 1 : 0);
