const ts = require("typescript"),
  fs = require("node:fs"),
  path = require("node:path");
const root = "apps/desktop/renderer";
let failed = false;
for (const page of ["index.html", "step-board.html"]) {
  const scripts = [
    ...fs
      .readFileSync(path.join(root, page), "utf8")
      .matchAll(/<script (?:type="module" )?src="([^"]+)"/g),
  ]
    .map((match) => match[1])
    .filter((src) => !src.startsWith("vendor/") && src !== "build.js")
    .map((src) => path.join(root, src));
  const program = ts.createProgram(
    [path.join(root, "environment.d.ts"), ...scripts],
    {
      allowJs: true,
      checkJs: true,
      noEmit: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Node10,
      lib: ["lib.es2023.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
      types: [],
      rootDirs: [path.resolve(root), path.resolve(".")],
      skipLibCheck: true,
    },
  );
  for (const diagnostic of ts.getPreEmitDiagnostics(program)) {
    failed = true;
    console.error(
      ts
        .formatDiagnostic(diagnostic, {
          getCanonicalFileName: (name) => name,
          getCurrentDirectory: () => process.cwd(),
          getNewLine: () => "\n",
        })
        .trim(),
    );
  }
}
if (failed) process.exit(1);
console.log("Screen scripts: pass");
