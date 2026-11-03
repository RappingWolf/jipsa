const { rmSync } = require("node:fs");
process.chdir(require("node:path").join(__dirname, ".."));
rmSync("dist", { recursive: true, force: true });
