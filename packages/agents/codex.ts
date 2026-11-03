import { createServer, IncomingMessage } from "node:http";
import { AddressInfo } from "node:net";
import { randomBytes } from "node:crypto";
import { spawn, ChildProcessWithoutNullStreams } from "node:child_process";
import { WebSocketServer, WebSocket } from "ws";
import { Data } from "../contracts";
import { permissions } from "./shared";
import { ProviderIdentity, IdentityBridge, conversationId } from "./identity";
import { launchCommand, stopGroup } from "../platform";

export const codexNotices = [
  "turn/started",
  "turn/completed",
  "item/started",
  "item/completed",
];

export function codexHistory(
  binary: string,
  thread: string,
  env: Record<string, string | undefined>,
): Promise<Data[]> {
  if (!conversationId.test(thread)) return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    const [file, args] = launchCommand(binary, [
      "app-server",
      "--listen",
      "stdio://",
    ]);
    const child = spawn(file, args, {
      env,
      stdio: ["pipe", "pipe", "ignore"],
      windowsHide: true,
    });
    const turns: Data[] = [];
    let buffer = "";
    const done = (error?: Error) => {
      clearTimeout(timer);
      child.kill();
      if (error) reject(error);
      else resolve(turns);
    };
    const timer = setTimeout(
      () => done(Error("Codex 기록을 읽지 못했습니다")),
      60000,
    );
    const send = (message: Data) =>
      child.stdin.write(JSON.stringify(message) + "\n");
    const page = (cursor?: string) =>
      send({
        id: 2,
        method: "thread/turns/list",
        params: {
          threadId: thread,
          itemsView: "full",
          sortDirection: "asc",
          limit: 100,
          cursor,
        },
      });
    child.on("error", done);
    child.on("exit", () => done(Error("Codex 기록을 읽지 못했습니다")));
    child.stdin.on("error", done);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (data: string) => {
      buffer += data;
      let end;
      while ((end = buffer.indexOf("\n")) >= 0) {
        let message: Data = {};
        try {
          message = JSON.parse(buffer.slice(0, end));
        } catch {}
        buffer = buffer.slice(end + 1);
        if (message.id === 1) {
          send({ method: "initialized" });
          page();
        }
        if (message.id !== 2) continue;
        if (message.error) return done(Error(message.error.message));
        turns.push(...(message.result?.data ?? []));
        if (!message.result?.nextCursor) return done();
        page(message.result.nextCursor);
      }
    });
    send({
      id: 1,
      method: "initialize",
      params: { clientInfo: { name: "jipsa", version: "1" } },
    });
  });
}

export async function codexBridge(
  binary: string,
  cwd: string,
  env: Record<string, string>,
  changed: (identity: ProviderIdentity) => void,
  failed: (error: Error) => void,
  notice?: (message: Data) => void,
  instructions?: () => string | undefined,
  dataDirectory?: string,
  permission?: string,
): Promise<IdentityBridge> {
  const [approval, sandbox] =
    permission && permissions.codex.includes(permission)
      ? permission.split(" · ")
      : [];
  const token = randomBytes(24).toString("hex"),
    server = createServer();
  const websocket = new WebSocketServer({
    server,
    maxPayload: 64 * 1024 * 1024,
    verifyClient: (info: { req: IncomingMessage }) =>
      info.req.headers.authorization === "Bearer " + token,
  });
  let child: ChildProcessWithoutNullStreams | undefined,
    client: WebSocket | undefined,
    closing = false;
  let sequence = 0,
    applied = 0;
  const pending = new Map<
    string | number,
    { source: string; sequence: number }
  >();
  const configurations = new Map<
    string,
    { request: Data; timer: ReturnType<typeof setTimeout> }
  >();
  const writableThreads = new Set<string>();
  const roots = (existing: unknown = []) => {
    if (
      !Array.isArray(existing) ||
      existing.some((root) => typeof root !== "string")
    )
      throw Error("Codex 쓰기 허용 폴더 설정이 올바르지 않습니다");
    return [...new Set([...existing, dataDirectory!])];
  };
  const fail = (error: Error) => {
    if (!closing) {
      failed(error);
      void close();
    }
  };
  let closeTask: Promise<void> | undefined;
  const close = () => {
    if (closeTask) return closeTask;
    closing = true;
    closeTask = (async () => {
      for (const { timer } of configurations.values()) clearTimeout(timer);
      configurations.clear();
      client?.terminate();
      websocket.close();
      server.close();
      if (child?.pid) {
        const pid = child.pid;
        const signal = (name: NodeJS.Signals) =>
          stopGroup(pid, name, () => child!.kill(name));
        signal("SIGTERM");
        const deadline = Date.now() + 2000;
        while (
          child.exitCode === null &&
          child.signalCode === null &&
          Date.now() < deadline
        )
          await new Promise((r) => setTimeout(r, 25));
        signal("SIGKILL");
      }
    })();
    return closeTask;
  };
  websocket.on("connection", (connection) => {
    if (client || closing) {
      connection.close(1008);
      return;
    }
    client = connection;
    const [file, args] = launchCommand(binary, [
      "app-server",
      "--listen",
      "stdio://",
    ]);
    child = spawn(file, args, {
      cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"],
      detached: true,
      windowsHide: true,
    });
    child.on("error", fail);
    child.on("exit", () =>
      fail(
        new Error("Codex 연결 프로세스가 종료됐습니다. 대화를 다시 여세요."),
      ),
    );
    child.stderr.resume();
    child.stdin.on("error", fail);
    const send = (text: string) => {
      if (!child!.stdin.write(text + "\n")) {
        connection.pause();
        child!.stdin.once("drain", () => connection.resume());
      }
    };
    connection.on("error", fail);
    connection.on("close", () => {
      void close();
    });
    connection.on("message", (bytes, binaryMessage) => {
      try {
        if (binaryMessage) throw Error("지원하지 않는 Codex 통신 형식입니다");
        let text = bytes.toString();
        const message = JSON.parse(text),
          added =
            message.method === "thread/start" &&
            message.params?.ephemeral !== true &&
            instructions?.();
        if (added) {
          message.params = {
            ...message.params,
            developerInstructions: [
              message.params?.developerInstructions,
              added,
            ]
              .filter(Boolean)
              .join("\n\n"),
          };
          text = JSON.stringify(message);
        }
        if (
          ["thread/start", "thread/resume", "thread/fork"].includes(
            message.method,
          ) &&
          message.params?.ephemeral !== true
        )
          pending.set(message.id, {
            source: message.method.slice(7),
            sequence: ++sequence,
          });
        if (
          dataDirectory &&
          ["thread/start", "thread/resume", "thread/fork"].includes(
            message.method,
          ) &&
          message.params?.ephemeral !== true
        ) {
          const id = `jipsa-config-${token}-${sequence}`;
          configurations.set(id, {
            request: message,
            timer: setTimeout(
              () =>
                fail(Error("Codex 데이터 폴더 권한 설정을 읽지 못했습니다")),
              30000,
            ),
          });
          send(
            JSON.stringify({
              id,
              method: "config/read",
              params: { cwd: message.params?.cwd ?? cwd },
            }),
          );
          return;
        }
        if (
          dataDirectory &&
          message.method === "turn/start" &&
          writableThreads.has(message.params?.threadId) &&
          message.params?.sandboxPolicy?.type === "workspaceWrite"
        ) {
          message.params.sandboxPolicy.writableRoots = roots(
            message.params.sandboxPolicy.writableRoots,
          );
          text = JSON.stringify(message);
        }
        send(text);
      } catch (error) {
        fail(error as Error);
      }
    });
    let buffer = "",
      writes = 0;
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (data: string) => {
      try {
        buffer += data;
        if (Buffer.byteLength(buffer) > 64 * 1024 * 1024)
          throw Error("Codex 통신 응답이 너무 큽니다");
        let end;
        while ((end = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, end);
          buffer = buffer.slice(end + 1);
          if (!line) continue;
          const message = JSON.parse(line);
          const configuration = configurations.get(message.id);
          if (configuration && !message.method) {
            configurations.delete(message.id);
            clearTimeout(configuration.timer);
            if (message.error) throw Error(message.error.message);
            if (!message.result?.config)
              throw Error("Codex 권한 설정 응답이 없습니다");
            const request = configuration.request;
            const config = request.params?.config ?? {};
            const existing =
              config["sandbox_workspace_write.writable_roots"] ??
              config.sandbox_workspace_write?.writable_roots ??
              message.result.config.sandbox_workspace_write?.writable_roots ??
              [];
            request.params = {
              ...request.params,
              config: {
                ...config,
                ...(config.sandbox_workspace_write
                  ? {
                      sandbox_workspace_write: {
                        ...config.sandbox_workspace_write,
                        writable_roots: roots(existing),
                      },
                    }
                  : {}),
                "sandbox_workspace_write.writable_roots": roots(existing),
                ...(approval
                  ? { approval_policy: approval, sandbox_mode: sandbox }
                  : {}),
              },
              ...(approval ? { approvalPolicy: approval, sandbox } : {}),
            };
            send(JSON.stringify(request));
            continue;
          }
          const request =
            !message.method && ("result" in message || "error" in message)
              ? pending.get(message.id)
              : undefined;
          if (notice && codexNotices.includes(message.method))
            try {
              notice(message);
            } catch {}
          if (request) {
            pending.delete(message.id);
            if (
              !message.error &&
              message.result?.thread?.ephemeral !== true &&
              request.sequence > applied
            ) {
              const thread = message.result?.thread;
              if (!conversationId.test(thread?.id ?? ""))
                throw Error("Codex 대화 ID를 확인하지 못했습니다");
              if (dataDirectory) writableThreads.add(thread.id);
              changed({
                id: thread.id,
                cwd: thread.cwd,
                title: thread.name,
                source: request.source,
                foreground: true,
              });
              applied = request.sequence;
            }
          }
          if (connection.readyState === WebSocket.OPEN) {
            child!.stdout.pause();
            ++writes;
            connection.send(line, (error) => {
              --writes;
              if (error) fail(error);
              else if (!writes) child?.stdout.resume();
            });
          }
        }
      } catch (error) {
        fail(error as Error);
      }
    });
  });
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    server.on("error", fail);
  } catch (error) {
    await close();
    throw error;
  }
  return {
    args: [
      "--remote",
      `ws://127.0.0.1:${(server.address() as AddressInfo).port}`,
      "--remote-auth-token-env",
      "JIPSA_CODEX_TOKEN",
    ],
    env: { JIPSA_CODEX_TOKEN: token },
    close,
  };
}
