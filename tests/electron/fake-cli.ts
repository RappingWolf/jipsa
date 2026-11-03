import { writeFileSync } from "node:fs";
import { join } from "node:path";

export function fakeCli(dir: string, source: string, name = "fixture") {
  if (process.platform !== "win32") {
    const file = join(dir, name);
    writeFileSync(
      file,
      "#!" + join(process.cwd(), "node_modules/node/bin/node") + "\n" + source,
      { mode: 0o700 },
    );
    return file;
  }
  writeFileSync(join(dir, name + ".js"), source);
  writeFileSync(
    join(dir, name + ".cmd"),
    `@echo off\r\nnode "%~dp0\\${name}.js" %*\r\n`,
  );
  return join(dir, name + ".cmd");
}

export const shell =
  process.platform === "win32"
    ? "C:\\Program Files\\Git\\bin\\bash.exe"
    : "/bin/sh";
