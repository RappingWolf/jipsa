import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { Data, fail } from "../contracts";
import { ActivityFound, ActivitySaid } from "../application/ports";
import { commandLine, personSaid, queuedPrompt, texts } from "./claude";
import { withoutGuide } from "../application";
import { codexInjectedTurn } from "./codex";

const chunkSize = 4 << 20,
  textLimit = 6000,
  nearLimit = 2000,
  nearLines = 3000;
const seconds = (time: unknown) =>
  typeof time === "string" ? Date.parse(time) / 1000 : 0;

function claudeTexts(entry: Data): [ActivityFound["who"], string][] {
  const content = entry.message?.content;
  if (entry.isSidechain || entry.isMeta || entry.isCompactSummary) return [];
  if (entry.type === "attachment") {
    const said = queuedPrompt(entry);
    return said ? [["user", said]] : [];
  }
  if (entry.type === "user") {
    const text =
      Array.isArray(content) && content.some((c) => c?.type === "tool_result")
        ? ""
        : texts(content);
    return text && !commandLine.test(text) && personSaid(entry, text)
      ? [["user", withoutGuide(text)]]
      : [];
  }
  if (entry.type !== "assistant" || !Array.isArray(content)) return [];
  return content.flatMap((c): [ActivityFound["who"], string][] =>
    c?.type === "text" ? [["ai", c.text]] : [],
  );
}
function codexTexts(entry: Data): [ActivityFound["who"], string][] {
  const payload = entry.payload ?? {};
  if (entry.type !== "event_msg") return [];
  if (payload.type === "user_message")
    return [["user", String(payload.message ?? "")]];
  if (payload.type === "agent_message")
    return [["ai", String(payload.message ?? "")]];
  if (payload.type !== "item_completed") return [];
  const item = payload.item ?? {},
    text = (item.content ?? [])
      .flatMap((c: Data) => (typeof c.text === "string" ? [c.text] : []))
      .join("\n");
  if (item.type === "UserMessage")
    return codexInjectedTurn.test(text) ? [] : [["user", text]];
  return item.type === "AgentMessage" ? [["ai", text]] : [];
}

export const claudeSaid = (entry: Data) =>
  claudeTexts(entry).flatMap(([who, text]) => (who === "user" ? [text] : []));
export const codexSaid = (entry: Data) =>
  codexTexts(entry).flatMap(([who, text]) => (who === "user" ? [text] : []));

function lastLines(file: string, chunks: number) {
  const fd = openSync(file, "r");
  try {
    const end = fstatSync(fd).size,
      start = Math.max(0, end - chunks * chunkSize),
      data = Buffer.alloc(end - start);
    readSync(fd, data, 0, data.length, start);
    return data
      .subarray(start ? data.indexOf(10) + 1 : 0)
      .toString("utf8")
      .split("\n");
  } finally {
    closeSync(fd);
  }
}
export function saidInTranscript(file: string, agent: string, limit = 20) {
  const said: { at: number; text: string }[] = [],
    texts = agent === "claude" ? claudeSaid : codexSaid;
  for (const line of lastLines(file, 2).reverse()) {
    if (said.length >= limit) break;
    let entry: Data | null = null;
    try {
      entry = JSON.parse(line);
    } catch {}
    for (const raw of entry ? texts(entry).reverse() : []) {
      const text = raw
        .replace(/<\/?pasted_content[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (text)
        said.push({ at: seconds(entry!.timestamp), text: text.slice(0, 300) });
    }
  }
  return said.slice(0, limit);
}

export function findInTranscript(
  file: string,
  agent: string,
  query: unknown,
  before: unknown = null,
  limit = 20,
  budget = 8,
): { hits: ActivityFound[]; next: number | null } {
  if (typeof query !== "string" || !query.trim() || query.length > 200)
    fail("찾을 말을 200자 안으로 적으세요");
  if (before !== null && !(Number.isSafeInteger(before) && Number(before) >= 0))
    fail("찾기를 이어 갈 자리가 올바르지 않습니다");
  const needle = query.trim().toLowerCase(),
    raw = JSON.stringify(needle).slice(1, -1),
    texts = agent === "claude" ? claudeTexts : codexTexts,
    hits: ActivityFound[] = [],
    fd = openSync(file, "r");
  try {
    let end = Math.min(Number(before ?? Infinity), fstatSync(fd).size);
    for (
      let read = 0;
      end > 0 && read < budget && hits.length < limit;
      read++
    ) {
      const start = Math.max(0, end - chunkSize),
        data = Buffer.alloc(end - start);
      readSync(fd, data, 0, data.length, start);
      const first = start ? data.indexOf(10) + 1 : 0,
        lines = data.subarray(first).toString("utf8").split("\n"),
        offsets: number[] = [];
      let offset = start + first;
      for (const line of lines) {
        offsets.push(offset);
        offset += Buffer.byteLength(line) + 1;
      }
      end = start + first;
      for (let i = lines.length - 1; i >= 0; i--) {
        if (!lines[i].toLowerCase().includes(raw)) continue;
        let entry: Data | null = null;
        try {
          entry = JSON.parse(lines[i]);
        } catch {}
        const near = (step: number, who: string): ActivitySaid | null => {
          for (
            let j = i + step, seen = 0;
            j >= 0 && j < lines.length && seen < nearLines;
            j += step, seen++
          ) {
            let other: Data | null = null;
            try {
              other = JSON.parse(lines[j]);
            } catch {}
            const said = other ? texts(other).filter(([w]) => w !== who) : [];
            const [w, t] = (step < 0 ? said.at(-1) : said[0]) ?? [];
            if (w)
              return {
                who: w,
                at: seconds(other!.timestamp),
                text: t!.slice(0, nearLimit),
              };
          }
          return null;
        };
        for (const [who, text] of entry ? texts(entry).reverse() : []) {
          const lower = text.toLowerCase(),
            count = lower.split(needle).length - 1,
            from = Math.max(
              0,
              Math.min(lower.indexOf(needle) - 200, text.length - textLimit),
            );
          if (count)
            hits.push({
              who,
              at: seconds(entry!.timestamp),
              text: (from ? "…" : "") + text.slice(from, from + textLimit),
              count,
              before: near(-1, who),
              after: near(1, who),
            });
        }
        if (hits.length >= limit) {
          end = offsets[i];
          break;
        }
      }
    }
    return { hits, next: end > 0 ? end : null };
  } finally {
    closeSync(fd);
  }
}
