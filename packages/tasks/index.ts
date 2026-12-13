import {
  Data,
  calendarDate,
  commandExample,
  commandOption,
  commitHash,
  confirmedValue,
  fail,
  imageMimeTypes,
  isOneLine,
  isPlainText,
  resultOptions,
  serviceName,
  ticketKey,
} from "../contracts";
import {
  PrLinkState,
  ResultState,
  TaskActor,
  TaskKind,
  TaskReplyKind,
  TaskStatus,
  TaskType,
  criteriaLines,
  needsConfirmation,
  prLinkStateNames,
  taskClosed,
  taskImageTitleMaxLength,
  taskPlanHeadingMaxLength,
  taskClosesOnPersonWord,
  taskReviewsPr,
  taskResultMet,
  taskStatusNames,
  taskStatusRules,
  taskStatuses,
  taskTextMaxLength,
  taskTitleMaxLength,
  taskTypes,
} from "./shared";
export * from "./shared";

export interface TaskRecord {
  why: string;
  did: string;
  results: { line: number; state: ResultState; text: string }[];
  see: string[];
  plan: { heading: string; text: string }[];
  note: string;
  prs: string[];
  pr_states: Record<string, PrLinkState>;
  refs: { kind: "doc" | "link"; value: string; title: string }[];
  related: number[];
  replies: {
    kind: TaskReplyKind;
    text: string;
    at: number;
    question?: string;
    session?: string | null;
    answer?: string;
    answered_at?: number;
    answered_session?: string | null;
  }[];
  history: {
    at: number;
    by: TaskActor;
    kind: "status" | "question";
    from?: TaskStatus;
    to?: TaskStatus;
    text: string;
    session: string | null;
  }[];
  subtasks: { title: string; done: boolean }[];
  type: TaskType;
  target: number | null;
  criteria_confirmed: string;
  from: number | null;
  tags: string[];
  due: string;
  ticket: string;
  deploy_note: string;
  merged: { service: string; commit: string }[];
  images: { file: string; title: string }[];
  sent?: { work_id: string; number: number };
  received?: { work_id: string; number: number };
}
export function emptyRecord(): TaskRecord {
  return {
    why: "",
    did: "",
    results: [],
    see: [],
    plan: [],
    note: "",
    prs: [],
    pr_states: {},
    refs: [],
    related: [],
    replies: [],
    history: [],
    subtasks: [],
    type: "general",
    target: null,
    criteria_confirmed: "",
    from: null,
    tags: [],
    due: "",
    ticket: "",
    deploy_note: "",
    merged: [],
    images: [],
  };
}
export function taskPlan(value: unknown) {
  if (!Array.isArray(value)) fail("작업 내용은 목록으로 보내세요");
  return value
    .map((item) => {
      const heading =
        typeof item?.heading === "string" ? item.heading.trim() : "";
      if (
        !heading ||
        heading.length > taskPlanHeadingMaxLength ||
        !isOneLine(heading)
      )
        fail(
          `작업 내용의 작은 제목은 ${taskPlanHeadingMaxLength}자 이내 한 줄로 쓰세요`,
        );
      return { heading, text: taskText(item?.text ?? "", "작업 내용") };
    })
    .filter((item) => item.text);
}
export function taskRecord(stored: Record<string, any>): TaskRecord {
  const { judgment, after, warn, docs, ...kept } = stored;
  return {
    ...emptyRecord(),
    ...kept,
    note:
      kept.note ??
      [warn, after, judgment].filter((text) => text?.trim()).join("\n"),
    refs:
      kept.refs ??
      (docs ?? []).map((value: string) => ({
        kind: "doc" as const,
        value,
        title: "",
      })),
  };
}
export interface WorkTask {
  work_id: string;
  number: number;
  kind: TaskKind;
  story: number | null;
  title: string;
  criteria: string;
  status: TaskStatus;
  important: boolean;
  blocked: string | null;
  evidence: string;
  record: TaskRecord;
  done_by: TaskActor | null;
  done_at: number | null;
  version: number;
  created: number;
  updated: number;
  position: number | null;
  parent: number | null;
}

export type RecentTask = Pick<
  WorkTask,
  | "work_id"
  | "number"
  | "kind"
  | "story"
  | "title"
  | "status"
  | "important"
  | "blocked"
  | "created"
  | "updated"
> &
  Pick<TaskRecord, "why" | "note" | "type" | "prs" | "merged"> & {
    memo: boolean;
    story_title: string | null;
    cards?: Pick<WorkTask, "number" | "title" | "status" | "updated">[];
  };

export function taskTitle(value: unknown, label = "요약"): string {
  if (typeof value === "string" && !value.trim()) fail(`${label}을 적으세요`);
  if (
    typeof value !== "string" ||
    value.trim().length > taskTitleMaxLength ||
    !isOneLine(value)
  )
    fail(`${label}은 ${taskTitleMaxLength}자 이내 한 줄로 입력하세요`);
  return value.trim();
}

export function taskTicket(value: unknown): string {
  if (value === "none" || value === "") return "";
  if (typeof value !== "string" || !ticketKey.test(value.trim()))
    fail("티켓은 PROJ-1234처럼 적고, 지우려면 none을 쓰세요");
  return value.trim();
}

export function taskDue(value: unknown): string {
  if (value === "none" || value === "") return "";
  if (!calendarDate(value))
    fail("마감일은 2026-11-04처럼 적고, 지우려면 none을 쓰세요");
  return value;
}

export function taskText(value: unknown, label: string): string {
  if (
    typeof value !== "string" ||
    value.length > taskTextMaxLength ||
    !isPlainText(value)
  )
    fail(
      `${label}: 제어문자 없이 ${taskTextMaxLength.toLocaleString("en-US")}자까지 입력하세요`,
    );
  return value.trim();
}

const finishedTaskStatuses = taskStatuses
  .filter((status) => taskStatusRules[status].finished)
  .map((status) => `${taskStatusNames[status][0]}(${status})`)
  .join("·");
export function moveTask(
  task: Pick<
    WorkTask,
    | "number"
    | "kind"
    | "status"
    | "important"
    | "evidence"
    | "done_by"
    | "done_at"
  > & { record?: Pick<WorkTask["record"], "type" | "sent"> },
  status: unknown,
  evidence: unknown,
  actor: TaskActor,
  now: number,
  confirmed?: unknown,
) {
  if (!taskStatuses.includes(status as TaskStatus))
    fail("상태: " + taskStatuses.join(", "));
  const next = status as TaskStatus,
    asked = confirmed === undefined ? "" : taskText(confirmed, "사람 확인"),
    text =
      evidence === undefined
        ? task.evidence
        : taskText(evidence, "근거") + (asked ? " · 사람 확인: " + asked : ""),
    again = commandExample("taskMove", `${task.number} ${next}`, "--evidence"),
    withAnswer = `${again} ${commandOption("taskMove", "--confirmed")} ${confirmedValue}`;
  if (actor === "cli" && taskClosed(task))
    fail(
      `닫힌 Task는 사람만 다시 엽니다. 남은 일이 있으면 이 Task에 이어 새로 올리세요: ${commandExample("taskAdd", '"요약"', "--from", String(task.number))}`,
      "TASK_CLOSED",
    );
  if (task.record?.sent)
    fail(
      "넘긴 Task는 다시 열지 않습니다. 받은 업무의 Task에서 이어 가세요",
      "TASK_CLOSED",
    );
  if (actor === "cli" && next === "review" && !task.important)
    fail(
      `review는 ★ Task만 받습니다. 묻지 말고 닫으세요: ${commandExample("taskMove", `${task.number} done`, "--evidence")}. 사람의 확인이 필요하다고 판단하면 ${commandExample("taskNote", task.number, "--important", "yes")}로 표시한 뒤 올리세요`,
      "NOT_IMPORTANT",
    );
  if (
    actor === "cli" &&
    taskStatusRules[next].finished &&
    (evidence === undefined || !text)
  )
    fail(
      `${finishedTaskStatuses}에는 실제로 확인한 근거가 필요합니다: ${again}`,
    );
  if (actor === "cli" && next === "done" && needsConfirmation(task) && !asked)
    fail(
      `★ 카드는 대화에서 사람에게 닫아도 되는지 묻고, 받은 답을 넣어 다시 옮기세요: ${withAnswer}. 답을 기다리는 동안은 review로 올리세요: ${commandExample("taskMove", `${task.number} review`, "--evidence")}`,
      "IMPORTANT_TASK",
    );
  if (
    actor === "cli" &&
    taskStatusRules[next].closed &&
    taskClosesOnPersonWord(task.record) &&
    !asked
  ) {
    if (!taskReviewsPr(task.record))
      fail(
        `이 카드는 사람이 닫으라고 할 때만 닫습니다. 닫으라는 말을 들었으면 그 말을 넣어 다시 옮기세요: ${withAnswer}`,
        "CONFIRM_TASK",
      );
    fail(
      `리뷰 카드는 사람이 닫으라고 할 때만 닫습니다. approve를 줬으면 ${commandExample("taskNote", task.number, "--pr-state")} approved만 적어 두고, 닫으라는 말을 들었으면 그 말을 넣어 다시 옮기세요: ${withAnswer}`,
      "REVIEW_TASK",
    );
  }
  if (
    next === "cancelled" &&
    (!text || (actor === "cli" && evidence === undefined))
  )
    fail(`취소에는 하지 않기로 한 이유가 필요합니다: ${again}`);
  if (
    actor === "cli" &&
    next === "cancelled" &&
    needsConfirmation(task) &&
    !asked
  )
    fail(
      `★ 카드는 대화에서 사람에게 취소해도 되는지 묻고, 받은 답을 넣어 다시 옮기세요: ${withAnswer}`,
      "IMPORTANT_TASK",
    );
  const kept = next === task.status,
    closed = taskStatusRules[next].closed;
  return {
    status: next,
    evidence: text,
    done_by: closed ? (kept ? task.done_by : actor) : null,
    done_at: closed ? (kept ? task.done_at : now) : null,
  };
}

export function checkReport(
  task: Pick<WorkTask, "number" | "kind" | "criteria" | "record">,
  next: TaskStatus,
) {
  const { did, results, see } = task.record;
  if (
    taskStatusRules[next].finished &&
    !(next === "done" && task.kind === "story")
  ) {
    if (!did)
      fail(
        `한 일을 적으세요: ${commandExample("taskNote", task.number, "--did")}`,
        "NO_REPORT",
      );
    criteriaLines(task.criteria).forEach((_, i) => {
      if (!results.some((r) => r.line === i + 1))
        fail(
          `완료 조건 ${i + 1}번의 답이 없습니다. ${commandExample("taskNote", task.number)} ${resultOptions.join("·")} ${i + 1} "…" 중 하나로 적으세요`,
          "NO_REPORT",
        );
    });
    if (!see.length)
      fail(
        `어딜 보면 알 수 있는지 적으세요: ${commandExample("taskNote", task.number, "--see")}`,
        "NO_REPORT",
      );
  }
  const open = results
    .filter((r) => r.state !== taskResultMet)
    .map((r) => r.line);
  if (next === "done" && open.length)
    fail(
      `완료 조건 ${open.join(", ")}번의 답이 --met이 아니라 완료할 수 없습니다. 확인했으면 ${commandExample("taskNote", task.number, "--met", `${open[0]} "확인한 방식과 결과"`)}로 고치고, 조건이 바뀌었으면 ${commandExample("taskNote", task.number, "--criteria")}로 고친 뒤 다시 답하세요. 사람 판단이 필요하면 ${commandOption("taskNote", "--important")} yes로 표시하고 review로 올리세요`,
      "OPEN_RESULTS",
    );
}

export function taskType(value: unknown, kind: WorkTask["kind"]): TaskType {
  if (!taskTypes.includes(value as TaskType))
    fail("종류: " + taskTypes.join(", "));
  if (kind === "story" && value !== "general")
    fail("스토리에는 종류를 두지 않습니다");
  return value as TaskType;
}

export function subtaskList(value: unknown) {
  if (!Array.isArray(value)) fail("체크리스트는 목록으로 보내세요");
  return value.map((item) => ({
    title: taskTitle(item?.title, "체크리스트 항목"),
    done: item?.done === true,
  }));
}

export function checkStatus(
  task: Pick<WorkTask, "kind" | "status" | "criteria" | "record">,
  before: TaskStatus,
  children: Pick<WorkTask, "number" | "status">[],
) {
  const open = task.record.subtasks.filter((item) => !item.done);
  if (task.kind === "story" && task.record.subtasks.length)
    fail(
      "스토리에는 체크리스트를 두지 않습니다. Task를 만들어 스토리 밑에 두세요",
    );
  if (taskStatusRules[task.status].finished && open.length)
    fail(
      `체크리스트가 다 끝나지 않으면 ${finishedTaskStatuses}로 둘 수 없습니다: ` +
        open.map((item) => item.title).join(", "),
      "OPEN_SUBTASKS",
    );
  if (task.status === "done" && before !== "done" && !task.criteria)
    fail("완료 조건을 적어야 완료할 수 있습니다");
  const openChildren = children.filter((t) => !taskClosed(t));
  if (
    task.status !== before &&
    taskStatusRules[task.status].finished &&
    openChildren.length
  )
    fail(
      `하위 Task가 남아 있으면 ${finishedTaskStatuses}로 둘 수 없습니다: ` +
        openChildren.map((t) => "#" + t.number).join(", "),
      "OPEN_CHILDREN",
    );
}

export function storiesOf(rows: Data[]) {
  const stories = new Map(
    rows
      .filter((row) => row.kind === "story")
      .map((row) => [row.work_id + ":" + row.number, row]),
  );
  return (card: Data) => {
    const story =
      card.story == null
        ? undefined
        : stories.get(card.work_id + ":" + card.story);
    return {
      story: story ? story.number : null,
      story_title: story ? story.title : null,
    };
  };
}
export function boardOrder(a: WorkTask, b: WorkTask) {
  return (
    taskStatuses.indexOf(a.status) - taskStatuses.indexOf(b.status) ||
    (a.position ?? a.number) - (b.position ?? b.number) ||
    a.number - b.number
  );
}
export const taskImageFile = new RegExp(
  `^[0-9a-f-]{36}\\.(${Object.keys(imageMimeTypes).join("|")})$`,
);
export function taskImages(value: unknown) {
  if (!Array.isArray(value)) fail("사진은 목록으로 보내세요");
  return value.map((item) => {
    const title = typeof item?.title === "string" ? item.title.trim() : "";
    if (
      typeof item?.file !== "string" ||
      !taskImageFile.test(item.file) ||
      !title ||
      title.length > taskImageTitleMaxLength ||
      !isOneLine(title)
    )
      fail(
        `사진마다 파일과 ${taskImageTitleMaxLength}자 이내 한 줄 설명이 필요합니다`,
      );
    return { file: item.file as string, title };
  });
}
export function taskPrStates(
  current: Record<string, PrLinkState>,
  prs: string[],
  values: (readonly unknown[])[],
) {
  const next = { ...current };
  for (const [url, state] of values) {
    if (typeof url !== "string" || !prs.includes(url))
      fail(`카드에 없는 PR입니다. --pr로 먼저 붙이세요: ${url}`);
    if (typeof state !== "string" || !Object.hasOwn(prLinkStateNames, state))
      fail(
        `PR 상태는 ${Object.keys(prLinkStateNames).join(", ")} 가운데 하나로 적으세요`,
      );
    next[url] = state as PrLinkState;
  }
  return next;
}
export function taskMerged(
  current: { service: string; commit: string }[],
  values: unknown[],
) {
  if (values.includes("none")) return [];
  let merged = [...current];
  for (const value of values) {
    const found =
      typeof value === "string" ? /^([^@\s]+)@(.*)$/.exec(value.trim()) : null;
    const service = serviceName(found?.[1]);
    if (!found || !service || !commitHash.test(found[2]))
      fail(
        "머지 커밋은 서비스@커밋해시로 적고(예: payment-api@a91c0e2), 지우려면 none을 쓰세요",
      );
    merged = [
      ...merged.filter((entry) => entry.service !== service),
      { service, commit: found[2] },
    ];
  }
  return merged;
}
