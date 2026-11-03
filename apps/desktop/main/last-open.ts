import { existsSync, readFileSync, writeFileSync } from "node:fs";

export class LastOpen {
  readonly atStart: string[] = [];
  private open = new Set<string>();
  private removals = new Map<string, NodeJS.Timeout>();
  private closed = false;
  constructor(
    private path: string,
    private running: () => string[],
    private delay: number,
  ) {
    if (existsSync(path)) {
      try {
        const saved = JSON.parse(readFileSync(path, "utf8"));
        if (Array.isArray(saved)) this.atStart = saved;
      } catch {}
    }
  }
  sync() {
    if (this.closed) return;
    const running = new Set(this.running()),
      before = this.open.size;
    for (const id of running) {
      clearTimeout(this.removals.get(id));
      this.removals.delete(id);
      this.open.add(id);
    }
    if (this.open.size > before) this.write();
    for (const id of this.open)
      if (!running.has(id) && !this.removals.has(id))
        this.removals.set(
          id,
          setTimeout(() => {
            this.removals.delete(id);
            this.open.delete(id);
            this.write();
          }, this.delay),
        );
  }
  forget() {
    this.atStart.length = 0;
    this.write();
  }
  close() {
    this.closed = true;
    for (const timer of this.removals.values()) clearTimeout(timer);
    this.removals.clear();
  }
  private write() {
    writeFileSync(this.path, JSON.stringify([...this.open]), { mode: 0o600 });
  }
}
