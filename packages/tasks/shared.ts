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
export const taskReplyKinds = [
  "answer",
  "question",
  "return",
  "done",
  "cancel",
] as const;
export type TaskReplyKind = (typeof taskReplyKinds)[number];
export const taskTypes = ["general", "dev", "qa", "review"] as const;
export type TaskType = (typeof taskTypes)[number];
export const resultStates = ["met", "unchecked", "differs", "decide"] as const;
export type ResultState = (typeof resultStates)[number];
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
  { closed: boolean; finished: boolean }
> = {
  backlog: { closed: false, finished: false },
  todo: { closed: false, finished: false },
  doing: { closed: false, finished: false },
  review: { closed: false, finished: true },
  done: { closed: true, finished: true },
  cancelled: { closed: true, finished: false },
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
export function sendNeedsConfirmation(
  task: { number: number; important: boolean },
  tasks: { parent: number | null; important: boolean; status: TaskStatus }[],
) {
  return (
    task.important ||
    tasks.some(
      (child) =>
        child.parent === task.number && !taskClosed(child) && child.important,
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
export const taskFoundKinds = [
  "number",
  "title",
  "why",
  "criteria",
  "record",
] as const;
export type TaskFound = (typeof taskFoundKinds)[number];
export const prLinkStateNames = {
  open: "Open",
  approved: "Approved",
  closed: "Closed",
  merged: "Merged",
  reverted: "Reverted",
};
export type PrLinkState = keyof typeof prLinkStateNames;
export function taskReviewsPr(record?: { type: string }) {
  return record?.type === "review";
}
export function taskChangesCode(record: {
  type: string;
  prs: string[];
  merged: unknown[];
}) {
  return (
    !taskReviewsPr(record) &&
    (record.type === "dev" || record.prs.length > 0 || record.merged.length > 0)
  );
}
