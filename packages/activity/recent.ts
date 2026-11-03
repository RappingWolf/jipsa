import {
  closeSync,
  existsSync,
  openSync,
  readdirSync,
  readSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { texts } from "./claude";
import { basename, join } from "node:path";

export function transcriptRoots() {
  return {
    claude: join(
      process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"),
      "projects",
    ),
    codex: join(
      process.env.CODEX_HOME ?? join(homedir(), ".codex"),
      "sessions",
    ),
  };
}

export function claudeFolder(root: string, cwd: string) {
  return join(root, cwd.replace(/[^a-zA-Z0-9]/g, "-"));
}

function head(file: string, bytes = 256 * 1024) {
  const fd = openSync(file, "r");
  try {
    const buffer = Buffer.alloc(bytes);
    return buffer
      .subarray(0, readSync(fd, buffer, 0, buffer.length, 0))
      .toString("utf8")
      .split("\n");
  } finally {
    closeSync(fd);
  }
}

function firstUserText(lines: string[]) {
  for (const line of lines) {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    const text = (
      entry.type === "user"
        ? entry.isMeta || entry.isSidechain || entry.isCompactSummary
          ? ""
          : texts(entry.message?.content)
        : entry.type === "response_item" &&
            entry.payload?.type === "message" &&
            entry.payload.role === "user"
          ? entry.payload.content
              .map((part: { text?: string }) => part.text ?? "")
              .join(" ")
          : ""
    ).trim();
    if (text && !text.startsWith("<")) return text.slice(0, 80);
  }
  return "";
}

export function recentConversations(agent: string, cwd: string, limit = 10) {
  const roots = transcriptRoots();
  const files: { id: string; file: string }[] = [];
  if (agent === "claude") {
    const dir = claudeFolder(roots.claude, cwd);
    if (existsSync(dir))
      for (const name of readdirSync(dir).filter((n) => n.endsWith(".jsonl")))
        files.push({ id: basename(name, ".jsonl"), file: join(dir, name) });
  } else {
    const days = (dir: string, depth: number): string[] =>
      !existsSync(dir)
        ? []
        : readdirSync(dir)
            .sort()
            .reverse()
            .flatMap((name) =>
              depth === 3
                ? [join(dir, name)]
                : days(join(dir, name), depth + 1),
            );
    for (const file of days(roots.codex, 0)
      .filter((f) => basename(f).startsWith("rollout-"))
      .slice(0, 200)) {
      let meta;
      try {
        meta = JSON.parse(head(file, 64 * 1024)[0]).payload;
      } catch {
        continue;
      }
      if (meta?.cwd === cwd && meta.id) files.push({ id: meta.id, file });
    }
  }
  return files
    .map((f) => ({ ...f, at: statSync(f.file).mtimeMs / 1000 }))
    .sort((a, b) => b.at - a.at)
    .slice(0, limit)
    .map((f) => ({ id: f.id, at: f.at, first: firstUserText(head(f.file)) }));
}
