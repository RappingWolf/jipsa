const ts = require("typescript"),
  fs = require("node:fs"),
  path = require("node:path");
const root = "apps/desktop/renderer";
const unchecked = new Set(
  fs
    .readdirSync(root, { recursive: true })
    .filter((file) => /\.[cm]?js$/.test(file) && !/\.test\.[cm]?js$/.test(file))
    .map((file) => path.resolve(root, file)),
);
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
  for (const source of program.getSourceFiles())
    unchecked.delete(path.resolve(source.fileName));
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
for (const file of unchecked) {
  failed = true;
  console.error(path.relative(".", file) + " is not checked by any window");
}
if (failed) process.exit(1);
console.log("Screen scripts: pass");
