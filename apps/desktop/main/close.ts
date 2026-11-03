export class CloseCoordinator {
  private pending: Promise<boolean> | null = null;
  constructor(
    private count: () => number,
    private confirm: (count: number) => Promise<boolean>,
    private stop: () => Promise<void>,
  ) {}
  request(): Promise<boolean> {
    if (this.pending) return this.pending;
    this.pending = (async () => {
      try {
        const n = this.count();
        if (n && !(await this.confirm(n))) return false;
        await this.stop();
        return true;
      } finally {
        this.pending = null;
      }
    })();
    return this.pending;
  }
}
