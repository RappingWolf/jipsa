import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import * as ts from "typescript";

export function loadRendererModule(
  file: string,
  imports: Record<string, object>,
  globals: object = {},
) {
  const { outputText } = ts.transpileModule(
    readFileSync(join(__dirname, "../../apps/desktop/renderer", file), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  );
  const module = { exports: {} as any };
  runInNewContext(outputText, {
    ...globals,
    module,
    exports: module.exports,
    require: (specifier: string) => {
      if (!(specifier in imports))
        throw Error(file + " imports " + specifier + " without a stub");
      return imports[specifier];
    },
  });
  return module.exports;
}
