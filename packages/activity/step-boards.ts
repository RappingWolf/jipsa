import { ActivityBoard, ActivityStep, ActivitySummary } from "./shared";

export interface Located {
  offset: number;
  length: number;
}

function settle(board: ActivityBoard) {
  if (board.answered === null) return;
  for (const step of board.steps)
    if (step.ended === null) {
      step.ended = board.answered;
      step.ok = false;
    }
}

export class BoardLog {
  boards: ActivityBoard[] = [];
  sources = new Map<string, Located>();
  busy = false;
  effort: string | null = null;
  agents = new Map<string, string>();
  returned = new Map<string, number>();
  stopped = new Map<string, number>();
  subagent: string | null = null;
  continued: string | null = null;
  changed = new Set<number>();
  private steps = new Map<string, ActivityStep>();
  private boardOf = new Map<string, number>();
  private last = 0;

  ask(question: string, at: number) {
    this.boards.push({
      question,
      asked: at,
      answered: null,
      answer: null,
      steps: [],
    });
    this.touch();
    this.last = Math.max(this.last, at);
  }

  say(text: string, at: number) {
    const board = this.boards.at(-1);
    if (!board) return;
    (board.said ??= []).push({ text, at });
    this.touch();
    this.last = Math.max(this.last, at);
  }

  start(step: Omit<ActivityStep, "ended" | "ok">) {
    if (!this.boards.length) this.ask("", step.started);
    const started: ActivityStep = { ...step, ended: null, ok: null };
    this.boards.at(-1)!.steps.push(started);
    this.steps.set(step.id, started);
    this.boardOf.set(step.id, this.boards.length - 1);
    this.touch();
    this.last = Math.max(this.last, step.started);
  }

  retitle(question: string) {
    this.boards.at(-1)!.question = question;
    this.touch();
  }

  has(id: string) {
    return this.steps.has(id);
  }

  finish(id: string, at: number, ok: boolean, source?: Located) {
    const step = this.steps.get(id);
    if (!step) return;
    step.ended = at;
    step.ok = ok;
    this.changed.add(this.boardOf.get(id)!);
    if (source) this.sources.set(id, source);
    this.last = Math.max(this.last, at);
  }

  private touch() {
    this.changed.add(this.boards.length - 1);
  }

  snapshot() {
    return { boards: this.boards, ...this.state() };
  }

  changes() {
    return {
      ...this.state(),
      changed: [...this.changed].map((at) => [at, this.boards[at]] as const),
    };
  }

  private state() {
    const { effort, subagent, busy } = this;
    return {
      effort,
      subagent,
      busy,
      agents: [...this.agents],
      returned: [...this.returned],
      stopped: [...this.stopped],
    };
  }

  restore(saved: ReturnType<BoardLog["snapshot"]>) {
    Object.assign(this, {
      ...saved,
      agents: new Map(saved.agents),
      returned: new Map(saved.returned ?? []),
      stopped: new Map(saved.stopped ?? []),
    });
    for (const [at, board] of this.boards.entries()) {
      settle(board);
      this.last = Math.max(this.last, board.asked, board.answered ?? 0);
      for (const step of board.steps) {
        this.steps.set(step.id, step);
        this.boardOf.set(step.id, at);
        this.last = Math.max(this.last, step.started, step.ended ?? 0);
      }
    }
  }

  answer(at: number, text: string | null) {
    const board = this.boards.at(-1);
    if (!board) return;
    board.answered = at;
    board.answer = text ?? board.answer;
    this.busy = false;
    this.touch();
    this.last = Math.max(this.last, at);
    settle(board);
  }

  reconcile(written: BoardLog) {
    const mine = this.boards.at(-1),
      theirs = written.boards.at(-1);
    if (!mine || !theirs) return;
    for (const step of mine.steps) {
      const seen = written.steps.get(step.id);
      if (step.ended === null && seen && seen.ended !== null)
        this.finish(step.id, seen.ended, seen.ok ?? false);
    }
    if (
      mine.answered === null &&
      theirs.answered !== null &&
      theirs.answered >= mine.asked
    )
      this.answer(theirs.answered, theirs.answer);
  }

  summary(alive: number | null = null): ActivitySummary | null {
    const board = this.boards.at(-1);
    if (!board) return null;
    if (alive !== null && this.last < alive)
      return {
        state: "waiting",
        step: null,
        since: board.answered ?? this.last,
      };
    for (let i = board.steps.length - 1; i >= 0; i--)
      if (board.steps[i].ended === null)
        return {
          state: "working",
          step: board.steps[i],
          since: board.steps[i].started,
        };
    if (board.answered !== null && !this.busy)
      return { state: "waiting", step: null, since: board.answered };
    return {
      state: "working",
      step: board.steps.at(-1) ?? null,
      since: this.last,
    };
  }
}
