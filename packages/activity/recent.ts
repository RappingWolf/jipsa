import {
  closeSync,
  existsSync,
  openSync,
  readdirSync,
  readSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { conversationId } from "../agents/shared";
import { claudeSaid, codexSaid } from "./find";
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

export function* codexRollouts(
  dir = transcriptRoots().codex,
  depth = 0,
): Generator<string> {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir).sort().reverse())
    if (depth < 3) yield* codexRollouts(join(dir, name), depth + 1);
    else if (name.startsWith("rollout-")) yield join(dir, name);
}

export function claudeFolder(root: string, cwd: string) {
  return join(root, cwd.replace(/[^a-zA-Z0-9]/g, "-"));
}

function head(file: string, bytes = 256 * 1024, from = 0) {
  const fd = openSync(file, "r");
  try {
    const buffer = Buffer.alloc(bytes);
    return buffer
      .subarray(0, readSync(fd, buffer, 0, buffer.length, from))
      .toString("utf8")
      .split("\n");
  } finally {
    closeSync(fd);
  }
}

function claudeTitle(file: string) {
  const bytes = 256 * 1024,
    lines = head(file, bytes, Math.max(0, statSync(file).size - bytes));
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes("Title")) continue;
    try {
      const entry = JSON.parse(lines[i]);
      const title = entry.customTitle ?? entry.aiTitle;
      if (typeof title === "string" && title.trim()) return title.trim();
    } catch {
      continue;
    }
  }
  return "";
}

function firstUserText(lines: string[], agent: string) {
  const said = agent === "claude" ? claudeSaid : codexSaid;
  for (const line of lines) {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    const text = said(entry)[0]?.trim();
    if (text) return text.slice(0, 80);
  }
  return "";
}

function claudeCwd(lines: string[]) {
  for (const line of lines)
    try {
      const cwd = JSON.parse(line).cwd;
      if (typeof cwd === "string" && cwd) return cwd;
    } catch {
      continue;
    }
  return "";
}

type Found = {
  agent: "claude" | "codex";
  id: string;
  at: number;
  cwd: string;
  first: string;
  title: string;
};

export function latestConversations(limit = 15): Found[] {
  const roots = transcriptRoots(),
    files: { agent: "claude" | "codex"; file: string; at: number }[] = [];
  if (existsSync(roots.claude))
    for (const dir of readdirSync(roots.claude)) {
      const folder = join(roots.claude, dir);
      if (!statSync(folder).isDirectory()) continue;
      for (const name of readdirSync(folder).filter((n) =>
        n.endsWith(".jsonl"),
      ))
        files.push({
          agent: "claude",
          file: join(folder, name),
          at: statSync(join(folder, name)).mtimeMs / 1000,
        });
    }
  for (const file of [...codexRollouts(roots.codex)].slice(0, 200))
    files.push({ agent: "codex", file, at: statSync(file).mtimeMs / 1000 });
  return files
    .sort((a, b) => b.at - a.at)
    .slice(0, limit)
    .flatMap(({ agent, file, at }): Found[] => {
      const lines = head(file);
      if (agent === "claude")
        return [
          {
            agent,
            id: basename(file, ".jsonl"),
            at,
            cwd: claudeCwd(lines),
            first: firstUserText(lines, agent),
            title: claudeTitle(file),
          },
        ];
      let meta;
      try {
        meta = JSON.parse(lines[0]).payload;
      } catch {
        return [];
      }
      return meta?.id
        ? [
            {
              agent,
              id: String(meta.id),
              at,
              cwd: String(meta.cwd ?? ""),
              first: firstUserText(lines, agent),
              title: "",
            },
          ]
        : [];
    });
}

export function findConversation(id: string) {
  if (!conversationId.test(id)) return null;
  const roots = transcriptRoots();
  if (existsSync(roots.claude))
    for (const dir of readdirSync(roots.claude)) {
      const file = join(roots.claude, dir, id + ".jsonl");
      if (existsSync(file)) {
        const lines = head(file);
        return {
          agent: "claude",
          cwd: claudeCwd(lines),
          title: claudeTitle(file),
          first: firstUserText(lines, "claude"),
        };
      }
    }
  for (const file of codexRollouts(roots.codex))
    if (basename(file).endsWith(id + ".jsonl")) {
      const lines = head(file, 64 * 1024);
      let cwd = "";
      try {
        cwd = String(JSON.parse(lines[0]).payload?.cwd ?? "");
      } catch {
        cwd = "";
      }
      return {
        agent: "codex",
        cwd,
        title: "",
        first: firstUserText(lines, "codex"),
      };
    }
  return null;
}
