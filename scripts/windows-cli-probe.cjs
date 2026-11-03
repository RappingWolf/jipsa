const { execFileSync } = require("node:child_process");
const { executable, launchCommand } = require("../dist/packages/agents");
let failed = false;
for (const name of process.argv.slice(2))
  try {
    const file = executable(name),
      [run, args] = launchCommand(file, ["--version"]),
      printed = execFileSync(run, args, {
        encoding: "utf8",
        timeout: 60000,
      }).trim();
    console.log(
      `${name}: found ${file}, ran ${run} ${args.join(" ")}, printed ${printed}`,
    );
  } catch (error) {
    failed = true;
    console.log(`${name}: FAILED ${error.message}`);
  }
process.exit(failed ? 1 : 0);
