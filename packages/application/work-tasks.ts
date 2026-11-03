import {
  calendarDate,
  commandOption,
  confirmedValue,
  fail,
} from "../contracts";
import {
  moveTask,
  taskClosed,
  TaskFound,
  taskFoundKinds,
  taskLink,
  WorkTask,
} from "../tasks";
import { documentLink } from "../documents";
import { Repository } from "./ports";
import { TaskNotes } from "./task-notes";

export function namedWork(repo: Repository, value: unknown) {
  const name = typeof value === "string" ? value.trim() : "",
    works = repo.rows("works"),
    found = works.filter((w) => w.id === name || w.title === name);
  if (found.length !== 1)
    fail(
      found.length
        ? "이름이 같은 업무가 여럿입니다. 업무 ID로 적으세요: " +
            found.map((w) => w.id).join(", ")
        : `업무를 찾을 수 없습니다: ${name}. 진행 중인 업무: ` +
            works
              .filter((w) => w.status !== "done")
              .map((w) => w.title)
              .join(", "),
      "WORK_NOT_FOUND",
    );
  return found[0];
}
export class WorkTasks extends TaskNotes {
  linked(work: string, number: number) {
    return [
      ...this.repo
        .rows("task_links", { work_id: work, number })
        .map((r) => [r.other_work_id, r.other_number]),
      ...this.repo
        .rows("task_links", { other_work_id: work, other_number: number })
        .map((r) => [r.work_id, r.number]),
    ].flatMap(([id, n]) => {
      const task = this.repo.rows("work_tasks", { work_id: id, number: n })[0];
      return task
        ? [
            {
              work_id: id,
              work: this.repo.rows("works", { id })[0]?.title ?? id,
              number: n,
              title: task.title,
              status: task.status,
            },
          ]
        : [];
    });
  }
  find(text: unknown, changed?: unknown) {
    const words =
      typeof text === "string"
        ? text.toLowerCase().split(/\s+/).filter(Boolean)
        : [];
    if (changed !== undefined && !calendarDate(changed))
      fail("바뀐 날은 2026-11-04처럼 적으세요");
    if (!words.length && changed === undefined) fail("찾을 말을 적으세요");
    const works = new Map(this.repo.rows("works").map((w) => [w.id, w]));
    const texts = (value: unknown): string[] =>
      typeof value === "string"
        ? [value]
        : value && typeof value === "object"
          ? Object.values(value).flatMap(texts)
          : [];
    const rows = this.repo.rows("work_tasks"),
      stories = new Map(
        rows
          .filter((row) => row.kind === "story")
          .map((row) => [row.work_id + ":" + row.number, row.title]),
      ),
      numbers = words.every((w) => /^#?\d+$/.test(w))
        ? words.map((w) => Number(w.replace("#", "")))
        : [],
      has = (value: string) => {
        const all = value.toLowerCase();
        return words.every((w) => all.includes(w));
      };
    return {
      tasks: rows.flatMap((row) => {
        if (
          !works.has(row.work_id) ||
          (changed !== undefined &&
            new Date(row.updated * 1000).toLocaleDateString("sv-SE") !==
              changed)
        )
          return [];
        const record = JSON.parse(row.record_json),
          where: Record<TaskFound, () => boolean> = {
            number: () => numbers.includes(row.number),
            title: () => has(row.title),
            why: () => has(String(record.why ?? "")),
            criteria: () => has(row.criteria),
            record: () =>
              has(
                row.title +
                  "\n" +
                  row.criteria +
                  "\n" +
                  texts(record).join("\n"),
              ),
          },
          found = taskFoundKinds.find((kind) => where[kind]());
        return found
          ? [
              {
                work: works.get(row.work_id)!.title,
                work_id: row.work_id,
                number: row.number,
                kind: row.kind,
                title: row.title,
                status: row.status,
                story: row.story ?? null,
                story_title:
                  row.story == null
                    ? null
                    : (stories.get(row.work_id + ":" + row.story) ?? null),
                found,
                link: taskLink(row.number, row.work_id),
                updated: row.updated,
              },
            ]
          : [];
      }),
    };
  }
  copy(work: string, from: unknown, number: unknown) {
    return this.repo.transaction(() => {
      const source = namedWork(this.repo, from);
      if (source.id === work) fail("같은 업무의 카드는 복사하지 않습니다");
      const there = this.read(source.id, number),
        added = this.add(work, {
          title: there.title,
          criteria: there.criteria,
          why: there.record.why,
          kind: there.kind,
          type: there.record.type,
          ticket: there.record.ticket,
          due: there.record.due,
        });
      const copied = this.note(work, added.number, {
        plan: there.record.plan,
        prs: there.record.prs,
        append: [
          `${source.title} #${there.number}에서 복사함. 그때까지 한 일: ${there.record.did || "없음"}`,
        ],
      });
      this.link(work, added.number, source.id, there.number);
      return {
        number: added.number,
        link: taskLink(added.number),
        from: {
          work: source.title,
          number: there.number,
          status: there.status,
        },
        title: copied.title,
      };
    });
  }
  link(work: string, number: unknown, to: unknown, other: unknown, add = true) {
    return this.repo.transaction(() => {
      const here = this.read(work, number),
        target = namedWork(this.repo, to);
      if (target.id === work)
        fail("같은 업무의 카드는 task note N --related M으로 붙이세요");
      const there = this.read(target.id, other);
      for (const [a, n, b, m] of [
        [work, here.number, target.id, there.number],
        [target.id, there.number, work, here.number],
      ] as const)
        this.repo.delete("task_links", {
          work_id: a,
          number: n,
          other_work_id: b,
          other_number: m,
        });
      if (add)
        this.repo.insert("task_links", {
          work_id: work,
          number: here.number,
          other_work_id: target.id,
          other_number: there.number,
          created: Date.now() / 1000,
        });
      return { number: here.number, linked: this.linked(work, here.number) };
    });
  }
  send(
    work: string,
    number: unknown,
    to: unknown,
    confirmed?: unknown,
    story?: unknown,
  ) {
    return this.repo.transaction(() => {
      const t = this.read(work, number);
      if (t.kind === "story")
        fail("스토리는 넘기지 않습니다. 밑의 Task를 하나씩 넘기세요");
      if (taskClosed(t)) fail("닫힌 Task는 넘기지 않습니다", "TASK_CLOSED");
      const target = namedWork(this.repo, to);
      if (target.id === work) fail("같은 업무로는 넘기지 않습니다");
      if (
        Number.isSafeInteger(story) &&
        !this.repo.rows("work_tasks", { work_id: target.id, number: story })
          .length
      )
        fail(
          `--story에는 받는 업무(${target.title})의 스토리 번호를 적으세요. 그 업무에 #${story}이 없습니다. jipsa board --work "${target.title}"로 확인하세요`,
          "TASK_NOT_FOUND",
        );
      const children = this.list(work).filter(
        (c) => c.parent === t.number && !taskClosed(c),
      );
      if (
        (t.important || children.some((c) => c.important)) &&
        confirmed === undefined
      )
        fail(
          `★ Task는 대화에서 사람에게 넘겨도 되는지 묻고, 받은 답을 넣어 다시 넘기세요: jipsa task send ${t.number} "${target.title}" ${commandOption("taskSend", "--confirmed")} ${confirmedValue}`,
          "IMPORTANT_TASK",
        );
      const source = this.repo.rows("works", { id: work })[0]?.title ?? work,
        here = this.list(work),
        named = (n: number) =>
          `#${n} ${here.find((item) => item.number === n)?.title ?? ""}`.trim();
      const move = (task: WorkTask, parent: number | null) => {
        const created = this.add(target.id, {
          ...(parent === null && story !== undefined ? { story } : {}),
          title: task.title,
          criteria: task.criteria,
          why: task.record.why,
          status: task.status === "backlog" ? "backlog" : "todo",
          important: task.important,
          type: task.record.type,
          parent,
        });
        const moved = [
          task.record.related.length &&
            `관련 Task(${source}): ${task.record.related.map(named).join(", ")}`,
          task.record.target &&
            `확인 대상(${source}): ${named(task.record.target)}`,
          task.record.from &&
            `이어 받은 Task(${source}): ${named(task.record.from)}`,
        ];
        this.change(target.id, created.number, (c) => ({
          record: {
            ...task.record,
            history: c.record.history,
            refs: task.record.refs.map((ref) =>
              ref.kind === "doc"
                ? {
                    kind: "link" as const,
                    value: documentLink(ref.value),
                    title: [
                      source,
                      this.repo.readDocument(work, ref.value)?.name ??
                        ref.value,
                      ref.title,
                    ]
                      .filter(Boolean)
                      .join(" · "),
                  }
                : ref,
            ),
            note: [task.record.note, ...moved].filter(Boolean).join("\n"),
            related: [],
            target: null,
            from: null,
            received: { work_id: work, number: task.number },
          },
        }));
        this.change(
          work,
          task.number,
          (current, now) => ({
            ...moveTask(
              current,
              "cancelled",
              `넘김 → ${target.title} · #${created.number}`,
              "cli",
              now,
              confirmed,
            ),
            record: {
              ...current.record,
              sent: { work_id: target.id, number: created.number },
            },
          }),
          { by: "cli" },
        );
        return created.number;
      };
      const received = move(t, null);
      return {
        number: t.number,
        sent: {
          work: target.title,
          work_id: target.id,
          number: received,
        },
        children: children.map((c) => ({
          number: c.number,
          sent: move(c, received),
        })),
      };
    });
  }
}
