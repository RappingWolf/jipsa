import type { ActivitySource } from "../activity";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { forgetUnusedDeployParts } from "./deploys";
import { dataPaths } from "./data-paths";
import { taskImageFiles } from "./task-image-files";
import { memoImages } from "./memo-images";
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
import { DocumentRepository, Repository, Runtime } from "./ports";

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
export function pickableWork(work: Data) {
  if (!workStatusRules[work.status as WorkStatus].pickable)
    fail("완료된 업무는 고를 수 없습니다. 다른 업무를 고르세요", "WORK_DONE");
  return work;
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
  session(id: string): Data {
    return (
      this.repo.rows("sessions", { id })[0] ?? fail("대화를 찾을 수 없습니다")
    );
  }
  protected linkSession(id: string, version: unknown, workId: string) {
    if (this.session(id).work_id)
      fail(
        "이미 업무에 연결된 대화입니다. 다른 업무로 옮기려면 대화를 종료한 뒤 그 업무의 기존 대화 연결을 쓰세요",
      );
    this.moveSession(id, version, workId);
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
  recordMove(
    session_id: string,
    from_work_id: string,
    to_work_id: string | null,
    moved_at: number,
    continued_as: string | null = null,
  ) {
    this.repo.insert("session_moves", {
      session_id,
      from_work_id,
      to_work_id,
      moved_at,
      continued_as,
    });
  }
  moveSession(id: string, version: unknown, workId: string | null) {
    return this.repo.transaction(() => {
      const latest = this.session(id),
        now = Date.now() / 1000;
      expectVersion(latest.version, version);
      const work = workId === null ? null : pickableWork(this.work(workId));
      if ((latest.work_id || null) === (work?.id ?? null))
        fail(work ? "이미 이 업무의 대화입니다" : "업무가 없는 대화입니다");
      this.repo.update(
        "sessions",
        { id },
        {
          work_id: work?.id ?? null,
          version: latest.version + 1,
          updated_at: now,
        },
      );
      if (latest.work_id)
        this.recordMove(id, latest.work_id, work?.id ?? null, now);
      this.runtime?.linkWork?.(id, work?.id ?? null);
      return this.session(id);
    });
  }
  movesFrom(work: string) {
    return this.repo
      .rows("session_moves", { from_work_id: work })
      .sort((a, b) => a.moved_at - b.moved_at)
      .map((move) => ({
        conversation: this.session(move.session_id).title || move.session_id,
        to: move.to_work_id ? this.work(move.to_work_id).title : null,
        moved_at: move.moved_at,
        ...(move.continued_as ? { continued: true } : {}),
      }));
  }
  newWork(title: unknown, brief: unknown, session: string) {
    return this.repo.transaction(() => {
      const work = this.createWork({ title, brief, references: [] }),
        current = session
          ? this.repo.rows("sessions", { id: session })[0]
          : undefined,
        linked = !!current && !current.work_id;
      if (linked) this.linkSession(session, current.version, work.id);
      return { work_id: work.id, title: work.title, linked };
    });
  }
  protected forgetConversationFiles(
    sessions: Data[],
    memos: Data[],
    dataDir: string,
  ) {
    for (const memo of memos) memoImages(dataDir).clear(memo.id);
    for (const s of sessions) {
      rmSync(join(dataPaths(dataDir).attachments, s.id), {
        recursive: true,
        force: true,
      });
      if (s.provider_session_id) this.activity?.forget(s.provider_session_id);
    }
  }
  deleteWork(
    id: string,
    sure: unknown,
    dataDir: string,
    documents: Pick<DocumentRepository, "listDocuments">,
  ) {
    this.work(id);
    const sessions = this.repo.rows("sessions", { work_id: id }),
      tasks = this.repo.rows("work_tasks", { work_id: id }),
      memos = [
        ...this.repo.rows("memos", { work_id: id }),
        ...sessions.flatMap((s) =>
          this.repo.rows("memos", { session_id: s.id }),
        ),
      ],
      counts = {
        sessions: sessions.length,
        tasks: tasks.length,
        documents: new Set(
          documents.listDocuments(id).map((d) => d.document_id),
        ).size,
        memos: new Set(memos.map((m) => m.id)).size,
      };
    if (sure !== true) return { counts };
    if (sessions.some((s) => this.runtime?.status(s.id) === "running"))
      fail("이 업무의 대화를 모두 종료한 뒤 지울 수 있습니다");
    this.repo.transaction(() => {
      const deploys = new Set<string>(
        this.repo.rows("deploy_items", { work_id: id }).map((i) => i.deploy_id),
      );
      for (const s of sessions)
        this.repo.forget(["session_id", "session"], s.id);
      this.repo.forget(
        ["work_id", "from_work_id", "to_work_id", "other_work_id"],
        id,
      );
      this.repo.delete("works", { id });
      for (const deploy of deploys) forgetUnusedDeployParts(this.repo, deploy);
    });
    this.forgetConversationFiles(sessions, memos, dataDir);
    rmSync(join(dataPaths(dataDir).workingCopies, id), {
      recursive: true,
      force: true,
    });
    const kept = new Set(
      this.repo
        .rows("work_tasks")
        .flatMap((t) => JSON.parse(t.record_json).images ?? [])
        .map((image: Data) => image.file),
    );
    for (const task of tasks)
      for (const image of JSON.parse(task.record_json).images ?? [])
        if (!kept.has(image.file)) taskImageFiles(dataDir).remove(image.file);
    return { id, deleted: true, counts };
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
