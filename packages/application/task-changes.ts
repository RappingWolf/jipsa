import { isDeepStrictEqual } from "node:util";
import { Data, fail } from "../contracts";
import { tagList, tagName } from "./tags";
import {
  TaskReplyKind,
  TaskStatus,
  WorkTask,
  checkReport,
  checkSubtasks,
  moveTask,
  taskDue,
  taskTicket,
  taskReplyKinds,
  taskClosed,
  taskStartStatuses,
  taskStatusRules,
  taskText,
  taskTitle,
  taskType,
} from "../tasks";
import { TaskBoard } from "./task-board";
import { documentLink } from "../documents";

export class TaskChanges extends TaskBoard {
  add(
    work: string,
    input: {
      title: unknown;
      criteria?: unknown;
      why?: unknown;
      status?: unknown;
      important?: boolean;
      kind?: unknown;
      story?: unknown;
      type?: unknown;
      target?: unknown;
      from?: unknown;
      parent?: unknown;
      due?: unknown;
      ticket?: unknown;
    },
  ) {
    const title = taskTitle(input.title),
      criteria = taskText(input.criteria ?? "", "완료 조건"),
      due = taskDue(input.due ?? ""),
      ticket = taskTicket(input.ticket ?? ""),
      why = taskText(input.why ?? "", "왜 하는지"),
      status = input.status ?? "todo",
      kind = input.kind === "story" ? "story" : "task",
      type = taskType(input.type ?? "general", kind);
    if (!taskStartStatuses.includes(status as TaskStatus))
      fail("새 Task의 상태: " + taskStartStatuses.join(", "));
    if (!this.repo.rows("works", { id: work }).length)
      fail("업무를 찾을 수 없습니다");
    const now = Date.now() / 1000;
    return this.repo.transaction(() => {
      const parent = this.parentOf(work, kind, input.parent);
      const story = parent
        ? parent.story
        : input.story === undefined || input.story === null
          ? null
          : this.storyOf(work, kind, input.story);
      const target = this.targetOf(work, type, input.target);
      const from = this.fromOf(work, input.from);
      const number = Math.max(0, ...this.list(work).map((t) => t.number)) + 1;
      this.repo.insert("work_tasks", {
        work_id: work,
        number,
        kind,
        story,
        parent: parent?.number ?? null,
        title,
        criteria,
        status,
        important: Number(kind === "story" || !!input.important),
        record_json: JSON.stringify({ why, type, target, from, due, ticket }),
        created: now,
        updated: now,
      });
      return { number, status };
    });
  }
  move(
    work: string,
    number: unknown,
    status: unknown,
    evidence: unknown,
    actor: "user" | "cli",
    confirmed?: unknown,
    session?: string,
  ) {
    const t = this.change(
      work,
      number,
      (current, now) => {
        const moved = moveTask(
          current,
          status,
          evidence,
          actor,
          now,
          confirmed,
        );
        if (actor === "cli") checkReport(current, moved.status);
        return moved;
      },
      { by: actor, session },
    );
    return { number: t.number, status: t.status };
  }
  place(work: string, number: unknown, input: Data) {
    const current = this.read(work, number),
      story =
        current.kind === "story" || input.story === undefined
          ? current.story
          : this.storyOf(work, current.kind, input.story),
      status =
        current.kind === "story" || input.status === undefined
          ? current.status
          : input.status,
      key = (t: WorkTask) => t.position ?? t.number,
      group = this.list(work)
        .filter(
          (t) =>
            t.number !== current.number &&
            t.kind === current.kind &&
            (t.kind === "story" || (t.story === story && t.status === status)),
        )
        .sort((a, b) => key(a) - key(b)),
      at = group.findIndex((t) => t.number === input.before),
      last = group.at(-1),
      neighbor = (n: unknown) => (n == null ? null : key(this.read(work, n))),
      lower = neighbor(input.after),
      upper = neighbor(input.before),
      position =
        "after" in input
          ? lower !== null && upper !== null
            ? (lower + upper) / 2
            : upper !== null
              ? upper - 1
              : lower !== null
                ? lower + 1
                : current.position
          : at < 0
            ? last
              ? key(last) + 1
              : current.position
            : (key(group[at]) +
                (at ? key(group[at - 1]) : key(group[at]) - 1)) /
              2;
    return this.change(work, number, (task, now) => ({
      ...(status === task.status
        ? {}
        : moveTask(task, status, undefined, "user", now)),
      story,
      position,
    }));
  }
  order(
    work: string,
    number: unknown,
    input: { before?: number; after?: number },
  ) {
    const current = this.read(work, number),
      key = (t: WorkTask) => t.position ?? t.number,
      column = () =>
        this.list(work)
          .filter(
            (t) =>
              t.kind === current.kind &&
              (t.kind === "story" ||
                (t.story === current.story && t.status === current.status)),
          )
          .sort((a, b) => key(a) - key(b)),
      other = this.read(work, input.before ?? input.after),
      rest = column().filter((t) => t.number !== current.number),
      at = rest.findIndex((t) => t.number === other.number);
    if (at < 0)
      fail(
        `#${other.number}은 #${current.number}과 같은 칸(스토리·상태)에 있지 않습니다`,
      );
    this.place(
      work,
      current.number,
      input.before === undefined
        ? { after: other.number, before: rest[at + 1]?.number }
        : { before: other.number },
    );
    return { number: current.number, order: column().map((t) => t.number) };
  }
  flag(work: string, number: unknown, question: unknown, session?: string) {
    const blocked = taskText(question, "막힘 질문") || null;
    const t = this.change(work, number, (current, now) => ({
      blocked,
      ...(blocked ? { updated: now } : {}),
      record:
        blocked && blocked !== current.blocked
          ? {
              ...current.record,
              history: [
                ...current.record.history,
                {
                  at: now,
                  by: "cli" as const,
                  kind: "question" as const,
                  text: blocked,
                  session: session || null,
                },
              ],
            }
          : current.record,
    }));
    return { number: t.number, blocked: t.blocked };
  }
  reply(
    work: string,
    number: unknown,
    kind: unknown,
    text: unknown,
    session?: unknown,
  ) {
    const body = taskText(text, "보낸 글");
    if (!taskReplyKinds.includes(kind as TaskReplyKind))
      fail("보낸 글 종류: " + taskReplyKinds.join(", "));
    const where = typeof session === "string" && session ? session : null;
    return this.change(
      work,
      number,
      (current, now) => ({
        ...(kind === "return"
          ? moveTask(current, "doing", undefined, "user", now)
          : kind === "done"
            ? moveTask(current, "done", undefined, "user", now)
            : kind === "cancel"
              ? moveTask(current, "cancelled", body, "user", now)
              : {}),
        record: {
          ...current.record,
          replies: body
            ? [
                ...current.record.replies,
                {
                  kind: kind as TaskReplyKind,
                  text: body,
                  at: now,
                  session: where,
                  ...(kind === "answer" && current.blocked
                    ? { question: current.blocked }
                    : {}),
                },
              ]
            : current.record.replies,
        },
      }),
      { by: "user", text: body, session: where },
    );
  }
  protected storyOf(work: string, kind: string, number: unknown) {
    if (number === null) return null;
    if (kind === "story") fail("스토리 안에 스토리를 둘 수 없습니다");
    const story = this.read(work, number);
    if (story.kind !== "story") fail(`#${story.number}은 스토리가 아닙니다`);
    if (taskClosed(story)) fail("닫힌 스토리에는 Task를 넣을 수 없습니다");
    return story.number;
  }
  protected targetOf(work: string, type: string, number: unknown, self = 0) {
    if (number === undefined || number === null) return null;
    if (type !== "qa") fail("확인할 범위는 QA Task에만 지정합니다");
    const target = this.read(work, number);
    if (target.number === self)
      fail("QA Task 자신은 확인할 범위가 될 수 없습니다");
    return target.number;
  }
  private fromOf(work: string, number: unknown) {
    if (number === undefined || number === null) return null;
    const from = this.read(work, number);
    if (!taskClosed(from))
      fail(
        `#${from.number} Task는 아직 열려 있습니다. 남은 일은 그 Task에서 하세요`,
      );
    return from.number;
  }
  private parentOf(work: string, kind: string, number: unknown) {
    if (number === undefined || number === null) return null;
    if (kind === "story") fail("스토리는 하위 Task가 될 수 없습니다");
    const parent = this.read(work, number);
    if (parent.kind !== "task") fail(`#${parent.number}은 Task가 아닙니다`);
    if (parent.parent !== null)
      fail("하위 Task 밑에는 하위 Task를 두지 않습니다");
    if (taskClosed(parent)) fail("닫힌 Task에는 하위 Task를 넣을 수 없습니다");
    return parent;
  }
  linkMovedDocument(work: string, document: string, title: string[]) {
    for (const task of this.list(work))
      if (
        task.record.refs.some(
          (ref) => ref.kind === "doc" && ref.value === document,
        )
      )
        this.change(work, task.number, (current) => ({
          record: {
            ...current.record,
            refs: current.record.refs.map((ref) =>
              ref.kind === "doc" && ref.value === document
                ? {
                    kind: "link" as const,
                    value: documentLink(document),
                    title: [...title, ref.title].filter(Boolean).join(" · "),
                  }
                : ref,
            ),
          },
        }));
  }
  tag(work: string, number: unknown, name: unknown, add: boolean) {
    const tag = tagName(name);
    return this.change(work, number, (current) => ({
      record: {
        ...current.record,
        tags: add
          ? tagList([...current.record.tags, tag])
          : current.record.tags.filter((item) => item !== tag),
      },
    })).record.tags;
  }
  protected change(
    work: string,
    number: unknown,
    patch: (task: WorkTask, now: number) => Partial<WorkTask>,
    meta: { by?: "user" | "cli"; text?: string; session?: string | null } = {},
  ) {
    return this.repo.transaction(() => {
      const current = this.read(work, number),
        now = Date.now() / 1000,
        changed = { ...current, ...patch(current, now) },
        next =
          changed.status === current.status
            ? changed
            : {
                ...changed,
                record: {
                  ...changed.record,
                  history: [
                    ...changed.record.history,
                    {
                      at: now,
                      by: meta.by ?? ("user" as const),
                      kind: "status" as const,
                      from: current.status,
                      to: changed.status,
                      text:
                        meta.text ??
                        (changed.evidence !== current.evidence
                          ? changed.evidence
                          : ""),
                      session: meta.session || null,
                    },
                  ],
                },
              };
      if (isDeepStrictEqual(next, current)) return current;
      const { work_id, record, important, ...fields } = next,
        children = this.list(work).filter((t) => t.parent === current.number);
      checkSubtasks(next);
      if (next.status === "done" && current.status !== "done" && !next.criteria)
        fail("완료 조건을 적어야 완료할 수 있습니다");
      const open = children.filter((t) => !taskClosed(t));
      if (
        next.status !== current.status &&
        taskStatusRules[next.status].finished &&
        open.length
      )
        fail(
          "하위 Task가 남아 있으면 검토(review)·완료(done)로 둘 수 없습니다: " +
            open.map((t) => "#" + t.number).join(", "),
          "OPEN_CHILDREN",
        );
      if (next.story !== current.story && current.parent !== null)
        fail(
          "하위 Task는 부모 Task와 같은 스토리에 둡니다. 부모 Task를 옮기세요",
        );
      for (const child of children)
        if (child.story !== next.story)
          this.repo.update(
            "work_tasks",
            { work_id, number: child.number },
            { story: next.story },
          );
      this.repo.update(
        "work_tasks",
        { work_id, number: current.number },
        {
          ...fields,
          important: Number(important),
          record_json: JSON.stringify(record),
          version: current.version + 1,
          updated: now,
        },
      );
      return this.read(work, number);
    });
  }
}
