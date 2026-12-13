const ts = require("typescript"),
  fs = require("node:fs"),
  path = require("node:path");
const edges = new Map(),
  failures = [];
const allowed = {
  contracts: [],
  application: [
    "activity",
    "contracts",
    "conversations",
    "works",
    "memos",
    "tasks",
    "deploys",
    "agents",
    "documents",
    "platform",
  ],
  documents: [],
  tasks: ["contracts"],
  deploys: ["contracts"],
  memos: ["contracts"],
  works: ["contracts"],
  conversations: ["contracts"],
  persistence: ["application", "contracts"],
  platform: ["contracts"],
  terminal: ["contracts", "platform"],
  agents: ["contracts", "platform"],
  activity: ["agents", "contracts"],
  main: [
    "activity",
    "agents",
    "application",
    "contracts",
    "documents",
    "persistence",
    "platform",
    "terminal",
  ],
};
function scan(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) {
      scan(file);
      continue;
    }
    if (!/\.[cm]?[tj]s$/.test(file) || /\.test\.[cm]?[tj]s$/.test(file))
      continue;
    const text = fs.readFileSync(file, "utf8"),
      ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const owner = file.startsWith("packages/") ? file.split("/")[1] : null;
    const imports = [];
    function visit(node) {
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      )
        imports.push(node.moduleSpecifier.text);
      if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) &&
            node.expression.text === "require"))
      ) {
        const argument = node.arguments[0];
        if (argument && ts.isStringLiteral(argument))
          imports.push(argument.text);
        else failures.push(file + ": dependency must use a literal path");
      }
      ts.forEachChild(node, visit);
    }
    visit(ast);
    if (owner !== "platform" && /\bprocess\.platform\b/.test(text))
      failures.push(file + ": OS check outside packages/platform");
    const sharedEntry = /^packages\/[^/]+\/shared\.ts$/.test(file);
    if (
      (file.includes("/renderer/") || sharedEntry) &&
      /\b(require\s*\(|ipcRenderer|process\.|node:)/.test(text)
    )
      failures.push(file + ": renderer privilege");
    if (sharedEntry && imports.length)
      failures.push(file + ": shared entry imports " + imports[0]);
    for (const imp of imports) {
      if (
        owner &&
        ["contracts", "conversations"].includes(owner) &&
        !imp.startsWith(".")
      )
        failures.push(file + ": core external dependency " + imp);
      if (imp.startsWith(".")) {
        const target = path.posix.normalize(
          path.posix.join(path.posix.dirname(file), imp),
        );
        if (
          file.startsWith("apps/cli/") &&
          !target.startsWith("apps/cli/") &&
          ![
            "packages/contracts",
            "packages/application",
            "packages/persistence",
          ].includes(target)
        )
          failures.push(file + ": CLI dependency " + imp);
        const shared = target.match(
          /^apps\/desktop\/renderer\/(packages\/[^/]+)\/shared\.js$/,
        );
        if (
          file.includes("/renderer/") &&
          (shared
            ? !fs.existsSync(shared[1] + "/shared.ts")
            : !target.startsWith("apps/desktop/renderer/") ||
              target.startsWith("apps/desktop/renderer/packages/"))
        )
          failures.push(file + ": renderer dependency " + imp);
        if (
          target.startsWith("packages/") &&
          target.split("/")[1] !== owner &&
          !/^packages\/[^/]+(?:\/(?:index|shared)(?:\.[cm]?[tj]s)?)?$/.test(
            target,
          ) &&
          target !== "packages/application/ports"
        )
          failures.push(file + ": private package entry " + imp);
        const module =
          owner ?? (file.startsWith("apps/desktop/main/") ? "main" : null);
        if (module && target.startsWith("packages/")) {
          const other = target.split("/")[1];
          if (other !== module && !allowed[module]?.includes(other))
            failures.push(file + ": forbidden dependency " + other);
          if (other !== module) {
            if (!edges.has(module)) edges.set(module, new Set());
            edges.get(module).add(other);
          }
        } else if (owner && target.startsWith("apps/"))
          failures.push(file + ": package imports app");
      }
    }
  }
}
scan("apps");
scan("packages");
function cycle(name, stack = []) {
  if (stack.includes(name)) {
    failures.push("Dependency cycle: " + [...stack, name].join(" -> "));
    return;
  }
  for (const next of edges.get(name) || []) cycle(next, [...stack, name]);
}
for (const name of edges.keys()) cycle(name);
function markdown(dir, deep) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (deep) markdown(file, true);
    } else if (
      file.endsWith(".md") &&
      !["README.md", "AGENTS.md"].includes(file)
    )
      failures.push(
        file +
          ": no Markdown documents; let names, checks, tests and Jipsa Tasks say it",
      );
  }
}
markdown(".", false);
for (const dir of ["apps", "packages", "scripts", "tests", "web", "docs"])
  markdown(dir, true);
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("Package boundaries: pass");
