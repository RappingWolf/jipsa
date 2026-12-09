import {
  ActivityBoard,
  ActivityStep,
  ActivitySummary,
} from "../application/ports";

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
  private steps = new Map<string, ActivityStep>();
  private last = 0;

  ask(question: string, at: number) {
    this.boards.push({
      question,
      asked: at,
      answered: null,
      answer: null,
      steps: [],
    });
    this.last = Math.max(this.last, at);
  }

  say(text: string, at: number) {
    const board = this.boards.at(-1);
    if (!board) return;
    (board.said ??= []).push({ text, at });
    this.last = Math.max(this.last, at);
  }

  start(step: Omit<ActivityStep, "ended" | "ok">) {
    if (!this.boards.length) this.ask("", step.started);
    const started: ActivityStep = { ...step, ended: null, ok: null };
    this.boards.at(-1)!.steps.push(started);
    this.steps.set(step.id, started);
    this.last = Math.max(this.last, step.started);
  }

  has(id: string) {
    return this.steps.has(id);
  }

  finish(id: string, at: number, ok: boolean, source?: Located) {
    const step = this.steps.get(id);
    if (!step) return;
    step.ended = at;
    step.ok = ok;
    if (source) this.sources.set(id, source);
    this.last = Math.max(this.last, at);
  }

  snapshot() {
    const { boards, effort, subagent, busy } = this;
    return {
      boards,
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
    for (const board of this.boards) {
      settle(board);
      this.last = Math.max(this.last, board.asked, board.answered ?? 0);
      for (const step of board.steps) {
        this.steps.set(step.id, step);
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
