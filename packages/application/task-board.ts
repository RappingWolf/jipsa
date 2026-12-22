import { Data, fail } from "../contracts";
import {
  RecentTask,
  WorkTask,
  boardOrder,
  needsPerson,
  storiesOf,
  taskClosed,
  taskRecord,
} from "../tasks";
import { openMemo } from "../memos";
import { workStatusRules, type WorkStatus } from "../works";
import { DocumentRepository, Repository } from "./ports";

function task(row: Data): WorkTask {
  const { record_json, important, ...fields } = row;
  return {
    ...fields,
    important: !!important,
    record: taskRecord(JSON.parse(record_json)),
  } as WorkTask;
}

export function awayWorks(repo: Repository) {
  return new Set(
    repo
      .rows("works")
      .filter((w) => workStatusRules[w.status as WorkStatus].away)
      .map((w) => w.id),
  );
}
export function openDueTasks(repo: Repository) {
  const away = awayWorks(repo);
  return repo
    .rows("work_tasks")
    .map(task)
    .filter((t) => t.record.due && !taskClosed(t) && !away.has(t.work_id));
}
export class TaskBoard {
  constructor(protected repo: Repository & DocumentRepository) {}
  list(work: string) {
    return this.repo
      .rows("work_tasks", { work_id: work })
      .map(task)
      .map((t) =>
        t.record.sent
          ? {
              ...t,
              sent_status:
                this.repo.rows("work_tasks", t.record.sent)[0]?.status ?? null,
            }
          : t,
      )
      .sort(boardOrder);
  }
  allTasks() {
    return this.repo.rows("work_tasks").map(task);
  }
  activeTasks(tasks = this.allTasks()) {
    const away = awayWorks(this.repo);
    return tasks.filter((t) => !away.has(t.work_id));
  }
  attention(active = this.activeTasks()) {
    return active
      .filter(needsPerson)
      .sort((a, b) => a.updated - b.updated)
      .map(
        ({
          work_id,
          number,
          kind,
          title,
          status,
          blocked,
          criteria,
          updated,
          record,
        }) => ({
          work_id,
          number,
          kind,
          title,
          status,
          blocked,
          criteria,
          updated,
          answered:
            !!blocked &&
            record.replies.at(-1)?.kind === "answer" &&
            record.replies.at(-1)!.at >= updated,
        }),
      );
  }
  due(active = this.activeTasks()) {
    return active
      .filter((t) => t.record.due && !taskClosed(t))
      .sort((a, b) => a.record.due.localeCompare(b.record.due))
      .map(({ work_id, number, kind, title, record }) => ({
        work_id,
        number,
        kind,
        title,
        due: record.due,
      }));
  }
  backlog(active = this.activeTasks()) {
    return this.cardsIn(active, ["backlog"]);
  }
  inProgress(active = this.activeTasks()) {
    return this.cardsIn(active, ["doing", "review"]);
  }
  private cardsIn(active: WorkTask[], statuses: string[]) {
    const storyOf = storiesOf(active);
    return active
      .filter((t) => statuses.includes(t.status) && t.kind !== "story")
      .sort((a, b) => b.updated - a.updated)
      .map(({ work_id, number, kind, story, title, status, updated }) => ({
        work_id,
        number,
        kind,
        title,
        status,
        updated,
        ...storyOf({ work_id, story }),
      }));
  }
  recent(since: unknown, until?: unknown, wide?: unknown): RecentTask[] {
    if (typeof since !== "number" || !Number.isFinite(since))
      fail("기간의 시작 시각이 필요합니다");
    if (until !== undefined && typeof until !== "number")
      fail("기간의 끝 시각이 올바르지 않습니다");
    const all = this.activeTasks(),
      storyOf = storiesOf(all.filter((t) => t.status !== "cancelled")),
      inPeriod = (t: WorkTask) =>
        t.updated >= since && t.updated <= (until ?? Infinity),
      touched = new Set(all.filter(inPeriod).map((t) => t.work_id)),
      noted = new Set(
        this.repo
          .rows("memos")
          .filter((m) => m.task !== null && openMemo(m))
          .map((m) => m.work_id + ":" + m.task),
      );
    return all
      .filter(
        (t) =>
          t.kind !== "story" &&
          (inPeriod(t) ||
            (wide === true && touched.has(t.work_id) && !taskClosed(t))),
      )
      .sort((a, b) => b.updated - a.updated)
      .map(
        ({
          work_id,
          number,
          kind,
          story,
          title,
          status,
          important,
          blocked,
          created,
          updated,
          record,
        }) => ({
          work_id,
          number,
          kind,
          title,
          status,
          important,
          blocked,
          created,
          updated,
          why: record.why,
          note: record.note,
          type: record.type,
          prs: record.prs,
          merged: record.merged,
          memo: noted.has(work_id + ":" + number),
          ...storyOf({ work_id, story }),
        }),
      );
  }
  read(work: string, number: unknown) {
    if (!Number.isSafeInteger(number) || (number as number) < 1)
      fail("Task 번호는 양의 정수입니다");
    return task(
      this.repo.rows("work_tasks", { work_id: work, number })[0] ??
        fail("Task를 찾을 수 없습니다: " + number, "TASK_NOT_FOUND"),
    );
  }
  board(work: string) {
    const tasks = this.list(work),
      open = tasks.filter((t) => !taskClosed(t));
    return {
      stories: open
        .filter((t) => t.kind === "story")
        .map(
          ({
            number,
            title,
            status,
            important,
            blocked,
            criteria,
            record,
          }) => ({
            number,
            title,
            status,
            important,
            blocked,
            criteria,
            ...(record.tags.length ? { tags: record.tags } : {}),
          }),
        ),
      tasks: open
        .filter((t) => t.kind === "task")
        .map(
          ({
            number,
            title,
            status,
            important,
            blocked,
            criteria,
            story,
            record,
          }) => ({
            number,
            title,
            status,
            important,
            blocked,
            criteria,
            story,
            type: record.type,
            ...(record.tags.length ? { tags: record.tags } : {}),
          }),
        ),
      done: tasks
        .filter((t) => t.status === "done")
        .sort((a, b) => a.number - b.number)
        .map(({ number, title }) => ({ number, title })),
      cancelled: tasks
        .filter((t) => t.status === "cancelled")
        .sort((a, b) => a.number - b.number)
        .map(({ number, title, evidence }) => ({ number, title, evidence })),
    };
  }
  checks(work: string, qa: WorkTask) {
    const tasks = this.list(work),
      target = tasks.find((t) => t.number === qa.record.target),
      story = target ? target.number : qa.story;
    return tasks
      .filter((t) =>
        target?.kind === "task"
          ? t.number === target.number
          : t.number !== qa.number &&
            t.record.type !== "qa" &&
            t.status !== "cancelled" &&
            (story === null || t.number === story || t.story === story),
      )
      .sort((a, b) => a.number - b.number)
      .map(({ number, kind, title, status, criteria, evidence, record }) => ({
        number,
        kind,
        title,
        status,
        criteria,
        evidence,
        subtasks: record.subtasks,
        prs: record.prs,
        note: record.note,
        refs: record.refs,
      }));
  }
}
