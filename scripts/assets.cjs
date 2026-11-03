const {
  cpSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
} = require("node:fs");
const { join } = require("node:path");
const { createHash } = require("node:crypto");
process.chdir(join(__dirname, ".."));
for (const [source, target] of [
  ["apps/desktop/renderer", "dist/apps/desktop/renderer"],
  ["web/vendor", "dist/apps/desktop/renderer/vendor"],
  [
    "packages/persistence/baseline.sql",
    "dist/packages/persistence/baseline.sql",
  ],
]) {
  mkdirSync(require("node:path").dirname(target), { recursive: true });
  cpSync(source, target, {
    recursive: true,
    filter: (file) => !/\.test\.[cm]?[tj]s$/.test(file),
  });
}
const hash = createHash("sha256");
function scan(path) {
  for (const item of readdirSync(path, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const file = join(path, item.name);
    if (item.isDirectory()) scan(file);
    else {
      hash.update(file);
      hash.update(readFileSync(file));
    }
  }
}
for (const dir of ["apps", "packages", "web/vendor"]) scan(dir);
const build = hash.digest("hex").slice(0, 16);
writeFileSync("dist/build-id", build);
writeFileSync(
  "dist/apps/desktop/renderer/build.js",
  "window.jipsaBuildId=" + JSON.stringify(build) + ";",
);
