import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { jipsaCommands } from "../../../packages/platform";
import { dataPaths } from "../../../packages/application";
export function workCommandDirectory(
  runtime: string,
  work: string | null,
  database: string,
  cli: string,
  executable: string,
  contextChanged = false,
  session = "",
) {
  const dir = join(dataPaths(dirname(database)).terminalCommands, runtime);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const [name, source] of jipsaCommands(
    [executable, cli, database, work ?? ""],
    session,
    contextChanged,
  )) {
    writeFileSync(join(dir, name + ".pending"), source, { mode: 0o700 });
    renameSync(join(dir, name + ".pending"), join(dir, name));
  }
  return dir;
}
