import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import ts from "typescript";

test("renderer rename payload mistakes fail type checking against the feature contract", () => {
  const config = ts.readConfigFile("tsconfig.renderer.json", ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(
    config.config,
    ts.sys,
    process.cwd(),
  );
  const target = resolve(
    "apps/desktop/renderer/conversations/rename/index.mjs",
  );
  const original = ts.sys.readFile(target)!;
  assert.ok(original.includes("title: view.title.value"));
  const host = ts.createCompilerHost(parsed.options);
  const read = host.readFile.bind(host);
  host.readFile = (file) =>
    resolve(file) === target
      ? original.replace("title: view.title.value", "title: 123")
      : read(file);
  const program = ts.createProgram(parsed.fileNames, parsed.options, host);
  const diagnostics = ts.getPreEmitDiagnostics(program);
  assert.ok(
    diagnostics.some(
      (d) => d.file && resolve(d.file.fileName) === target && d.code === 2322,
    ),
    "a numeric title must fail at the caller, before reaching IPC",
  );
});

test("every screen that renames a conversation sends it through saveConversationName", () => {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? files(join(dir, entry.name))
        : /\.m?js$/.test(entry.name)
          ? [join(dir, entry.name)]
          : [],
    );
  assert.deepEqual(
    files(resolve("apps/desktop/renderer")).filter((file) =>
      readFileSync(file, "utf8").includes('"rename_session",'),
    ),
    [],
  );
});
