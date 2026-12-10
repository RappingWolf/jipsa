const { spawnSync } = require("node:child_process");
const { readdirSync } = require("node:fs");
const { join } = require("node:path");
function tests(dir, suffix) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = join(dir, entry.name);
    return entry.isDirectory()
      ? tests(file, suffix)
      : file.endsWith(suffix)
        ? [file]
        : [];
  });
}
const files = [
  ...tests("dist/tests/electron", ".test.js"),
  ...tests("dist/packages", ".test.js"),
  ...tests("apps/desktop/renderer", ".test.mjs"),
];
const result = spawnSync(
  require("electron"),
  [
    "--test",
    "--test-timeout=120000",
    "--test-force-exit",
    ...process.argv.slice(2),
    ...files,
  ],
  {
    stdio: "inherit",
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
  },
);
process.exit(result.status ?? 1);
