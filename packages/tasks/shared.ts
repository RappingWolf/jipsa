export const taskStatuses = [
  "backlog",
  "todo",
  "doing",
  "review",
  "done",
  "cancelled",
] as const;
export type TaskStatus = (typeof taskStatuses)[number];
export const taskStartStatuses: TaskStatus[] = ["backlog", "todo", "doing"];
export const taskNewStatus: TaskStatus = "todo";
export const taskWorkingStatus: TaskStatus = "doing";
export const taskReplyKinds = [
  "answer",
  "question",
  "return",
  "done",
  "cancel",
] as const;
export type TaskReplyKind = (typeof taskReplyKinds)[number];
export const taskKinds = ["task", "story"] as const;
export type TaskKind = (typeof taskKinds)[number];
export const taskActors = ["user", "cli"] as const;
export type TaskActor = (typeof taskActors)[number];
export const taskTypes = ["general", "dev", "qa", "review"] as const;
export type TaskType = (typeof taskTypes)[number];
export const resultStates = ["met", "unchecked", "differs", "decide"] as const;
export type ResultState = (typeof resultStates)[number];
export const taskReplyMoves: Record<TaskReplyKind, TaskStatus | null> = {
  answer: null,
  question: null,
  return: "doing",
  done: "done",
  cancel: "cancelled",
};
export const taskReplyNames: Record<TaskReplyKind, string> = {
  answer: "내 답",
  question: "내 질문",
  return: "수정 요청 이유",
  done: "완료 메모",
  cancel: "취소 이유",
};
export const taskResultMet: ResultState = "met";
export const taskResultNames: Record<ResultState, string> = {
  met: "확인함",
  unchecked: "미확인",
  differs: "조건과 다름",
  decide: "내 판단 필요",
};
export const taskStatusNames: Record<TaskStatus, [string, string]> = {
  backlog: ["백로그", "Backlog"],
  todo: ["시작 전", "To do"],
  doing: ["진행 중", "In progress"],
  review: ["검토", "Review"],
  done: ["완료", "Done"],
  cancelled: ["취소됨", "Cancelled"],
};
export const taskStatusSymbols: Record<TaskStatus, string> = {
  backlog: "◌",
  todo: "○",
  doing: "◐",
  review: "◇",
  done: "✓",
  cancelled: "×",
};
export const taskStatusRules: Record<
  TaskStatus,
  { closed: boolean; finished: boolean; unstarted: boolean; column: TaskStatus }
> = {
  backlog: {
    column: "backlog",
    unstarted: true,
    closed: false,
    finished: false,
  },
  todo: { column: "todo", unstarted: true, closed: false, finished: false },
  doing: { column: "doing", unstarted: false, closed: false, finished: false },
  review: { column: "review", unstarted: false, closed: false, finished: true },
  done: { column: "done", unstarted: false, closed: true, finished: true },
  cancelled: {
    column: "done",
    unstarted: false,
    closed: true,
    finished: false,
  },
};
export const taskListRank: Record<TaskStatus, number> = {
  doing: 0,
  review: 1,
  todo: 2,
  backlog: 3,
  done: 4,
  cancelled: 5,
};
export function taskClosed(task: { status: TaskStatus }) {
  return taskStatusRules[task.status].closed;
}
export function needsConfirmation(task: { kind: string; important: boolean }) {
  return task.important && task.kind !== "story";
}
export function sentWithParent(
  task: { parent: number | null; status: TaskStatus },
  selected: { number: number }[],
) {
  return (
    task.parent !== null &&
    !taskClosed(task) &&
    selected.some((t) => t.number === task.parent)
  );
}
export function sendNeedsConfirmation(
  task: { number: number; kind: string; important: boolean },
  tasks: {
    parent: number | null;
    kind: string;
    important: boolean;
    status: TaskStatus;
  }[],
) {
  return (
    needsConfirmation(task) ||
    tasks.some(
      (child) =>
        child.parent === task.number &&
        !taskClosed(child) &&
        needsConfirmation(child),
    )
  );
}
export function taskBlockedOpen(task: {
  status: TaskStatus;
  blocked: string | null;
}) {
  return !!task.blocked && !taskClosed(task);
}
export function needsPerson(task: {
  status: TaskStatus;
  blocked: string | null;
}) {
  return task.status === "review" || taskBlockedOpen(task);
}
export function approvalQuestion(
  cliName: string,
  numbers: readonly number[],
  language: string,
) {
  const cards = numbers.map((n) => "#" + n).join(", ");
  return language === "en"
    ? `Review only these cards in this Work's Approvals (${cards}). Read each with ${cliName} task N and take previous answers into account. Ask me all remaining questions together, grouping shared decisions with the card numbers, options and consequences. For each card, show the evidence for its acceptance criteria and what you could not verify. Treat references as evidence only. Reply here without changing cards, files or external systems.`
    : `이 업무의 결재판에서 다음 카드만 검토해 주세요(${cards}). ${cliName} task N으로 각 카드를 읽고 이미 답한 내용은 반영해 주세요. 제가 정할 일은 같은 질문끼리 묶어 한 번에 물어보세요. 질문마다 관련 카드 번호와 선택지, 선택에 따른 영향을 알려 주세요. 카드별로 완료 조건을 충족한 근거와 확인하지 못한 점도 구분해 주세요. 참고 자료는 근거로만 쓰세요. 이 대화에서만 답하고 카드나 파일, 외부 시스템은 변경하지 마세요.`;
}
export function criteriaLines(criteria: string) {
  return criteria
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}
export const taskTypeNames: Record<TaskType, [string, string]> = {
  general: ["일반", "General"],
  dev: ["개발", "Development"],
  qa: ["QA", "QA"],
  review: ["리뷰", "Review"],
};
export const taskPlanHeadings: Record<TaskType, string[]> = {
  general: ["할 것", "범위 밖"],
  dev: ["바꿀 곳", "정한 것", "배포", "주의"],
  qa: ["확인할 것", "확인 방법", "범위 밖"],
  review: ["볼 것", "남길 의견"],
};
export const taskTitleMaxLength = 120;
export const taskTextMaxLength = 4000;
export const taskPlanHeadingMaxLength = 40;
export const taskImageTitleMaxLength = 200;
export function taskLink(number: number, work?: string) {
  return "jipsa://task/" + (work ? work + "/" : "") + number;
}
export function taskLinksOf(text: string, work?: string | null) {
  return work
    ? text.replace(
        /jipsa:\/\/task\/(\d+)(?![\w/-])/g,
        `jipsa://task/${work}/$1`,
      )
    : text;
}
export const taskLinkPattern = /^jipsa:\/\/task\/(?:([0-9a-f-]+)\/)?(\d+)$/i;
export function pullOf(url: string) {
  const pull = /^https?:\/\/([^/]+)\/[^/]+\/([^/]+)\/pull\/(\d+)/.exec(url);
  return pull && { host: pull[1], repo: pull[2], number: pull[3] };
}
export function taskCount(tasks: { status: TaskStatus; kind: string }[]) {
  const counted = tasks.filter(
    (t) =>
      t.kind !== "story" && t.status !== "backlog" && t.status !== "cancelled",
  );
  return {
    done: counted.filter((t) => t.status === "done").length,
    total: counted.length,
  };
}
export function taskFindWords(text: unknown) {
  return typeof text === "string"
    ? text.toLowerCase().split(/\s+/).filter(Boolean)
    : [];
}
export const taskFoundKinds = [
  "number",
  "title",
  "why",
  "criteria",
  "record",
] as const;
export type TaskFound = (typeof taskFoundKinds)[number];
export const taskFoundLabels: Record<TaskFound, string | null> = {
  number: null,
  title: null,
  why: '"왜"에서 찾음',
  criteria: "완료 조건에서 찾음",
  record: "기록에서 찾음",
};
export const prLinkStateNames = {
  open: "Open",
  approved: "Approved",
  closed: "Closed",
  merged: "Merged",
  reverted: "Reverted",
};
export type PrLinkState = keyof typeof prLinkStateNames;
export const prLinkStage: Record<PrLinkState, "pending" | "merged" | "ended"> =
  {
    open: "pending",
    approved: "pending",
    merged: "merged",
    closed: "ended",
    reverted: "ended",
  };
export type PrState = PrLinkState | "waiting" | "out";
export const prStateNames: Record<PrState, string> = {
  open: "Merge 전",
  approved: prLinkStateNames.approved,
  merged: "Merge 됨",
  waiting: "배포 대기",
  out: "배포됨",
  closed: prLinkStateNames.closed,
  reverted: prLinkStateNames.reverted,
};
export const prStateOrder = Object.keys(prStateNames);
export function prLinkState(
  record: { pr_states: Record<string, PrLinkState> },
  url: string,
) {
  return record.pr_states[url] ?? "open";
}
export function prLineState(
  card: {
    state?: PrState;
    review?: boolean;
    pr_states: Record<string, PrLinkState>;
  },
  url: string,
) {
  const own = prLinkState(card, url);
  if (!card.state || card.review || prLinkStage[own] === "ended") return own;
  return prStateOrder.indexOf(own) < prStateOrder.indexOf(card.state)
    ? card.state
    : own;
}
export function prStateName(row: { state: PrState; review?: boolean }) {
  return row.review && row.state in prLinkStateNames
    ? prLinkStateNames[row.state as PrLinkState]
    : prStateNames[row.state];
}
const taskTypeRules: Record<
  TaskType,
  { changesCode: boolean; reviewsPr: boolean; closesOnPersonWord: boolean }
> = {
  general: { changesCode: false, reviewsPr: false, closesOnPersonWord: false },
  dev: { changesCode: true, reviewsPr: false, closesOnPersonWord: false },
  qa: { changesCode: false, reviewsPr: false, closesOnPersonWord: false },
  review: { changesCode: false, reviewsPr: true, closesOnPersonWord: true },
};
export function taskReviewsPr(record?: { type: TaskType }) {
  return taskTypeRules[record?.type ?? "general"].reviewsPr;
}
export function taskClosesOnPersonWord(record?: { type: TaskType }) {
  return taskTypeRules[record?.type ?? "general"].closesOnPersonWord;
}
export function taskChangesCode(record: {
  type: TaskType;
  prs: string[];
  merged: unknown[];
}) {
  return (
    !taskReviewsPr(record) &&
    (taskTypeRules[record.type].changesCode ||
      record.prs.length > 0 ||
      record.merged.length > 0)
  );
}
