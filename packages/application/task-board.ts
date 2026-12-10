import { Data, fail } from "../contracts";
import {
  WorkTask,
  boardOrder,
  needsPerson,
  taskChangesCode,
  taskClosed,
  taskRecord,
  taskReviewsPr,
} from "../tasks";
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
      .filter((w) => w.status === "done" || w.status === "paused")
      .map((w) => w.id),
  );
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
  private activeTasks() {
    const away = awayWorks(this.repo);
    return this.repo
      .rows("work_tasks")
      .map(task)
      .filter((t) => !away.has(t.work_id));
  }
  attention() {
    return this.activeTasks()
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
  due() {
    return this.activeTasks()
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
  backlog() {
    return this.activeTasks()
      .filter((t) => t.status === "backlog" && t.kind !== "story")
      .sort((a, b) => b.updated - a.updated)
      .map(({ work_id, number, kind, title, updated }) => ({
        work_id,
        number,
        kind,
        title,
        updated,
      }));
  }
  recent(since: unknown, until?: unknown) {
    if (typeof since !== "number" || !Number.isFinite(since))
      fail("기간의 시작 시각이 필요합니다");
    if (until !== undefined && typeof until !== "number")
      fail("기간의 끝 시각이 올바르지 않습니다");
    const all = this.activeTasks().filter((t) => t.status !== "cancelled"),
      stories = new Map(
        all
          .filter((t) => t.kind === "story")
          .map((t) => [t.work_id + ":" + t.number, t.title]),
      ),
      noted = new Set(
        this.repo
          .rows("memos")
          .filter((m) => m.task !== null && m.status === "open" && !m.archived)
          .map((m) => m.work_id + ":" + m.task),
      );
    return all
      .filter((t) => t.updated >= since && t.updated <= (until ?? Infinity))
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
          created,
          updated,
          why: record.why,
          code: taskChangesCode(record),
          review: taskReviewsPr(record),
          memo: noted.has(work_id + ":" + number),
          story: story ?? null,
          story_title:
            story == null ? null : (stories.get(work_id + ":" + story) ?? null),
          ...(kind === "story"
            ? {
                cards: all
                  .filter((c) => c.work_id === work_id && c.story === number)
                  .sort((a, b) => a.number - b.number)
                  .map((c) => ({
                    number: c.number,
                    title: c.title,
                    status: c.status,
                    updated: c.updated,
                  })),
              }
            : {}),
        }),
      );
  }
  favorites() {
    return this.repo.rows("works").flatMap((work) => {
      const all = this.repo.listDocuments(work.id);
      return all
        .filter(
          (d) =>
            d.favorite &&
            !all.some(
              (o) => o.document_id === d.document_id && o.version > d.version,
            ),
        )
        .map(({ work_id, document_id, version, name, folder, created }) => ({
          work_id,
          document_id,
          version,
          name,
          folder: folder ?? null,
          created,
        }));
    });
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
