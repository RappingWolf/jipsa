import { randomUUID } from "node:crypto";
import {
  Data,
  commandExample,
  expectVersion,
  fail,
  required,
} from "../contracts";
import {
  Reference,
  workBrief,
  workInput,
  workPrompt,
  workReferences,
  workTickets,
  workTitle,
  workStatuses,
  workStatusNames,
  workStatusRules,
  type WorkStatus,
} from "../works";
import { WorkTask, taskClosed, taskCount } from "../tasks";
import { ActivitySource, Repository, Runtime } from "./ports";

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
              .filter((w) => workStatusRules[w.status as WorkStatus].pickable)
              .map((w) => w.title)
              .join(", "),
      "WORK_NOT_FOUND",
    );
  return found[0];
}
export class Works {
  constructor(
    protected repo: Repository,
    protected runtime?: Runtime,
    protected activity?: ActivitySource,
  ) {}
  work(id: string): Data {
    return (
      this.repo.rows("works", { id })[0] ?? fail("업무를 찾을 수 없습니다")
    );
  }
  setWorkStatus(
    id: string,
    status: unknown,
    version?: unknown,
    actor: "user" | "cli" = "user",
  ) {
    if (!workStatuses.includes(status as WorkStatus))
      fail(
        "업무 상태: " +
          workStatuses.map((s) => `${s}(${workStatusNames[s]})`).join(", "),
      );
    return this.repo.transaction(() => {
      const work = this.work(id);
      if (version !== undefined) expectVersion(work.version, version, "업무");
      const open = this.repo
        .rows("work_tasks", { work_id: id })
        .filter((t) => !taskClosed(t as WorkTask));
      if (actor === "cli" && status === "done" && open.length)
        fail(
          `The Work cannot be set to done while Tasks are open: ${open.map((t) => "#" + t.number).join(", ")}. Close finished ones with evidence (${commandExample("taskMove", `${open[0].number} done`, "--evidence")}), and close ones no longer needed as cancelled with the reason`,
          "OPEN_TASKS",
        );
      this.repo.update("works", { id }, { status, version: work.version + 1 });
      return { status };
    });
  }
  setWorkBrief(id: string, brief: unknown) {
    const text = workBrief({ brief });
    return this.repo.transaction(() => {
      const work = this.work(id);
      this.repo.update(
        "works",
        { id },
        { brief: text, version: work.version + 1 },
      );
      return { brief: text };
    });
  }
  linkTicket(id: string, key: unknown) {
    return {
      tickets: workTickets(
        this.addReference(id, { kind: "ticket", value: key }).references,
      ),
    };
  }
  addReference(id: string, input: unknown) {
    return this.repo.transaction(() => {
      const work = this.work(id),
        references: Reference[] = JSON.parse(work.references_json),
        [reference] = workReferences([input]);
      if (
        !references.some(
          (r) => r.kind === reference.kind && r.value === reference.value,
        )
      ) {
        references.push(reference);
        this.repo.update(
          "works",
          { id },
          {
            references_json: JSON.stringify(workReferences(references)),
            version: work.version + 1,
          },
        );
      }
      return { references };
    });
  }
  removeReference(id: string, input: Data) {
    return this.repo.transaction(() => {
      const work = this.work(id),
        references: Reference[] = JSON.parse(work.references_json),
        kept = references.filter(
          (r) => r.kind !== input?.kind || r.value !== input?.value,
        );
      if (kept.length < references.length)
        this.repo.update(
          "works",
          { id },
          { references_json: JSON.stringify(kept), version: work.version + 1 },
        );
      return { references: kept };
    });
  }
  protected prompt(
    id: string,
    language: unknown,
    continuation = false,
  ): string {
    const work = this.work(id);
    return workPrompt(
      { ...work, references: work.references_json },
      language,
      continuation,
      this.repo.rows("work_tasks", { work_id: id }).length > 0,
    );
  }
  createWork(data: Data): Data {
    const input = workInput(data);
    const work = {
      id: randomUUID(),
      title: input.title,
      brief: input.brief,
      status: "active",
      version: 1,
      references_json: JSON.stringify(input.references),
      created: Date.now() / 1000,
    };
    this.repo.insert("works", work);
    return work;
  }
  renameWork(data: Data) {
    const id = required(data, "work_id"),
      title = workTitle(data);
    return this.repo.transaction(() => {
      const work = this.work(id);
      expectVersion(work.version, data.version, "업무");
      this.repo.update("works", { id }, { title, version: work.version + 1 });
      return { work: this.work(id) };
    });
  }
  protected works(): Data[] {
    return this.repo
      .rows("works")
      .sort((a, b) => b.created - a.created)
      .map((w) => ({
        ...w,
        tickets: workTickets(JSON.parse(w.references_json)),
        tasks: taskCount(
          this.repo.rows("work_tasks", { work_id: w.id }) as Pick<
            WorkTask,
            "status" | "kind"
          >[],
        ),
      }));
  }
}
