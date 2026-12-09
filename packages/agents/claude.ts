import { createServer } from "node:http";
import { AddressInfo } from "node:net";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Data } from "../contracts";
import { ProviderIdentity, IdentityBridge, conversationId } from "./identity";
import { windows } from "../platform";

export const claudeRecordedEvents = [
  "UserPromptSubmit",
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure",
  "Stop",
  "SubagentStart",
  "SubagentStop",
];

export const hookBodyLimit = 32 * 1024 * 1024;

export function claudeIdle(idle: () => void) {
  let working = false,
    timer: NodeJS.Timeout | undefined;
  return (output: string) => {
    for (const [, mark] of output.matchAll(/\x1b\][02];([^\x07\x1b])/gu)) {
      if ((mark !== "✳") === working) continue;
      working = !working;
      clearTimeout(timer);
      if (!working) timer = setTimeout(idle, 1000).unref();
    }
  };
}

export function claudeJob(id: string) {
  return id.slice(0, 8);
}

export function claudeHeldJob(screen: string) {
  return /That session is running in the background \((\w+)\)/.exec(
    screen,
  )?.[1];
}

export function claudeStop(job: string) {
  return ["stop", job];
}

export async function claudeBridge(
  initialId: string,
  changed: (identity: ProviderIdentity) => string | undefined,
  failed: (error: Error) => void,
  record?: (event: Data) => void,
  idleCompaction = true,
): Promise<IdentityBridge> {
  const secret = "/" + randomBytes(16).toString("hex");
  let activeId = initialId,
    endedId = "",
    closing = false;
  const identity = (event: Data) => {
    const id = String(event.session_id ?? "");
    if (!conversationId.test(id)) return;
    if (event.hook_event_name === "SessionEnd" && id === activeId)
      endedId = activeId;
    if (event.hook_event_name !== "SessionStart") return;
    if (event.source === "startup" && id !== initialId) return;
    const foreground = event.source !== "fork" || endedId === activeId;
    const context = changed({
      id,
      cwd: event.cwd,
      title: event.session_title,
      source: event.source,
      foreground,
    });
    if (foreground) {
      activeId = id;
      endedId = "";
    }
    return context;
  };
  const server = createServer((request, response) => {
    let body = "",
      context: string | undefined;
    if (request.method !== "POST" || request.url !== secret) {
      response.end();
      request.resume();
      return;
    }
    request.setEncoding("utf8");
    request.on("error", () => {});
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > hookBodyLimit) request.destroy();
    });
    request.on("end", () => {
      try {
        const event = JSON.parse(body);
        if (/^Session(Start|End)$/.test(event.hook_event_name))
          context = identity(event);
        else
          try {
            record?.(event);
          } catch {}
      } catch (error) {
        if (!closing) failed(error as Error);
      }
      response.end(
        context &&
          JSON.stringify({
            hookSpecificOutput: {
              hookEventName: "SessionStart",
              additionalContext: context,
            },
          }),
      );
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  server.on("error", (error) => {
    if (!closing) failed(error);
  });
  server.on("clientError", (_, socket) => socket.destroy());
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${secret}`;
  const script = join(__dirname, "claude-hook.js"),
    dir = windows ? mkdtempSync(join(tmpdir(), "jipsa-claude-")) : null;
  let command: string, args: string[] | undefined;
  if (dir) {
    const launcher = join(dir, "hook.cmd");
    writeFileSync(
      launcher,
      `@echo off\r\nchcp 65001 >nul\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${process.execPath}" "${script}" "${url}"\r\n`,
    );
    command = "cmd.exe";
    args = ["/d", "/c", launcher];
  } else {
    const quote = (value: string) =>
      "'" + value.replaceAll("'", "'\"'\"'") + "'";
    command =
      "exec /usr/bin/env ELECTRON_RUN_AS_NODE=1 " +
      [process.execPath, script, url].map(quote).join(" ");
  }
  const session = [{ hooks: [{ type: "command", command, args, timeout: 5 }] }],
    http = [{ hooks: [{ type: "http", url, timeout: 2 }] }];
  return {
    args: [
      "--settings",
      JSON.stringify({
        hooks: {
          ...Object.fromEntries(
            (record ? claudeRecordedEvents : []).map((event) => [event, http]),
          ),
          SessionStart: session,
          SessionEnd: session,
        },
        ...(idleCompaction ? {} : { idleCompaction: false }),
      }),
    ],
    close: async () => {
      closing = true;
      server.close();
      if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 10 });
    },
  };
}
