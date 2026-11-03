const { chmodSync, readdirSync } = require("node:fs");
const { join } = require("node:path");
const prebuilds = join("node_modules", "node-pty", "prebuilds");
for (const name of readdirSync(prebuilds))
  if (name.startsWith("darwin-"))
    chmodSync(join(prebuilds, name, "spawn-helper"), 0o755);
