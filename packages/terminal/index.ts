import * as pty from "node-pty";
import { Data, fail } from "../contracts";
import { groupAlive, stopGroup, windows } from "../platform";
import { defaultTerminalSize, terminalSizeLimits } from "./shared";
export class TerminalSession {
  readonly process: pty.IPty;
  private chunks: Buffer[] = [];
  private start = 0;
  private length = 0;
  private sizes: { at: number; cols: number; rows: number }[];
  private waiters = new Set<() => void>();
  private colorQuery = "";
  exited = false;
  exitCode: number | null = null;
  get written() {
    return this.start + this.length;
  }
  constructor(
    binary: string,
    args: string[],
    cwd: string,
    env: Record<string, string>,
    cols = defaultTerminalSize.cols,
    rows = defaultTerminalSize.rows,
    private colors: Data = {},
  ) {
    this.checkSize(cols, rows);
    this.sizes = [{ at: 0, cols, rows }];
    const options = { name: "xterm-256color", cols, rows, cwd, env };
    try {
      this.process = pty.spawn(binary, args, {
        ...options,
        useConptyDll: windows,
      });
    } catch {
      this.process = pty.spawn(binary, args, options);
    }
    this.process.onData((raw) => {
      const joined = this.colorQuery + raw;
      this.colorQuery =
        /\x1b(\](1([01](;(\?\x1b?)?)?)?)?)?$/.exec(joined)?.[0] ?? "";
      const text = this.answerColors(
        joined.slice(0, joined.length - this.colorQuery.length),
      );
      if (!text) return;
      const bytes = Buffer.from(text);
      this.chunks.push(bytes);
      this.length += bytes.length;
      while (this.length > 8 * 1024 * 1024) {
        const first = this.chunks[0],
          remove = Math.min(first.length, this.length - 8 * 1024 * 1024);
        if (remove === first.length) this.chunks.shift();
        else this.chunks[0] = first.subarray(remove);
        this.length -= remove;
        this.start += remove;
      }
      while (this.sizes.length > 1 && this.sizes[1].at <= this.start)
        this.sizes.shift();
      this.wake();
    });
    this.process.onExit(({ exitCode }) => {
      this.exited = true;
      this.exitCode = exitCode;
      if (windows)
        (
          this.process as unknown as {
            _agent?: { _conoutSocketWorker?: { dispose(): void } };
          }
        )._agent?._conoutSocketWorker?.dispose();
      this.wake();
    });
  }
  private answerColors(text: string) {
    return text.replace(/\x1b\](1[01]);\?(?:\x07|\x1b\\)/g, (query, code) => {
      const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(
        String(this.colors[code === "10" ? "foreground" : "background"]),
      );
      if (!hex) return query;
      this.process.write(
        `\x1b]${code};rgb:${hex
          .slice(1)
          .map((part) => part + part)
          .join("/")}\x1b\\`,
      );
      return "";
    });
  }
  private wake() {
    for (const cb of this.waiters) cb();
    this.waiters.clear();
  }
  private checkSize(cols: number, rows: number) {
    if (
      !Number.isInteger(cols) ||
      !Number.isInteger(rows) ||
      cols < terminalSizeLimits.min.cols ||
      cols > terminalSizeLimits.max.cols ||
      rows < terminalSizeLimits.min.rows ||
      rows > terminalSizeLimits.max.rows
    )
      fail("잘못된 터미널 크기");
  }
  input(text: string) {
    if (this.exited) fail("종료된 세션입니다. 기존 세션을 재개하세요");
    this.process.write(text);
  }
  resize(cols: number, rows: number) {
    this.checkSize(cols, rows);
    const now = this.sizes.at(-1)!;
    if (now.cols === cols && now.rows === rows) return;
    this.sizes.push({ at: this.start + this.length, cols, rows });
    if (!this.exited) this.process.resize(cols, rows);
  }
  async output(cursor: number): Promise<Data> {
    if (!Number.isSafeInteger(cursor) || cursor < 0) fail("잘못된 출력 위치");
    if (cursor === this.start + this.length && !this.exited)
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          this.waiters.delete(done);
          resolve();
        };
        const timer = setTimeout(done, 20000);
        this.waiters.add(done);
      });
    const end = this.start + this.length,
      truncated = cursor < this.start || cursor > end,
      position = truncated ? this.start : cursor;
    const next = this.sizes.findIndex((size) => size.at > position),
      size = this.sizes[(next < 0 ? this.sizes.length : next) - 1];
    const parts: Buffer[] = [];
    let skip = position - this.start,
      left =
        next < 0 ? 131072 : Math.min(131072, this.sizes[next].at - position);
    for (const chunk of this.chunks) {
      if (skip >= chunk.length) {
        skip -= chunk.length;
        continue;
      }
      const part = chunk.subarray(skip, skip + left);
      parts.push(part);
      left -= part.length;
      skip = 0;
      if (!left) break;
    }
    const data = Buffer.concat(parts);
    return {
      data: data.toString("base64"),
      cursor: position + data.length,
      end,
      truncated,
      exited: this.exited,
      exit_code: this.exitCode,
      cols: size.cols,
      rows: size.rows,
    };
  }
  private signalGroup(signal: NodeJS.Signals) {
    stopGroup(this.process.pid, signal, () => {
      if (!this.exited) this.process.kill();
    });
  }
  private groupAlive() {
    return groupAlive(this.process.pid, this.exited);
  }

  async stop() {
    if (this.exited && !this.groupAlive()) return;
    this.signalGroup("SIGTERM");
    const until = Date.now() + 2000;
    while ((!this.exited || this.groupAlive()) && Date.now() < until)
      await new Promise((resolve) => setTimeout(resolve, 25));
    if (this.groupAlive()) this.signalGroup("SIGKILL");
    const deadline = Date.now() + 2000;
    while ((!this.exited || this.groupAlive()) && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 25));
    if (!this.exited || this.groupAlive())
      fail("CLI 프로세스 종료를 확인하지 못했습니다");
  }
}

export { interactiveEnvironment } from "./environment";
export { fileLocation } from "./shared";
