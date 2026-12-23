import { randomUUID } from "node:crypto";
import {
  Data,
  fail,
  isOneLine,
  required,
  sectionAboutMax,
  sectionMinutesDefault,
  sectionMinutesMax,
  sectionMinutesMin,
  sectionNameMax,
  sectionResult,
} from "../contracts";
import type { CommandRun } from "../platform";
import { Repository } from "./ports";
import { workStatusRules, type WorkStatus } from "../works";

const table = "work_sections";
function checked(run: CommandRun) {
  if (run.failed) fail(run.failed);
  return sectionResult(run.out);
}
export class WorkSections {
  private queue: Promise<unknown> = Promise.resolve();
  private busy = false;
  constructor(
    private repo: Repository,
    private run: (section: Data) => CommandRun | Promise<CommandRun>,
  ) {}

  private find(id: unknown, work?: string) {
    const found = this.repo.rows(table, { id })[0];
    return found && !found.deleted && (!work || found.work_id === work)
      ? found
      : fail("칸을 찾을 수 없습니다", "NOT_FOUND");
  }
  list(work?: string): Data[] {
    return this.repo
      .rows(table, work ? { work_id: work } : {})
      .filter((s) => !s.deleted)
      .sort((a, b) => a.created - b.created)
      .map(({ result_json, deleted: _, approved, ...section }) => ({
        ...section,
        approved: !!approved,
        result: JSON.parse(result_json),
      }));
  }
  save(work: string, data: Data, run: CommandRun | null) {
    const before = data.id ? this.find(data.id, work) : null,
      name = required(data, "name", "칸 이름").trim(),
      about = required(data, "about", "칸이 하는 일").trim(),
      minutes = data.minutes ?? sectionMinutesDefault;
    if (name.length > sectionNameMax || !isOneLine(name))
      fail(`칸 이름은 ${sectionNameMax}자 이내 한 줄로 쓰세요`);
    if (about.length > sectionAboutMax || !isOneLine(about))
      fail(`칸이 하는 일은 ${sectionAboutMax}자 이내 한 줄로 쓰세요`);
    if (
      !Number.isInteger(minutes) ||
      minutes < sectionMinutesMin ||
      minutes > sectionMinutesMax
    )
      fail(
        `간격은 ${sectionMinutesMin}~${sectionMinutesMax} 사이의 분으로 쓰세요`,
      );
    if (this.list(work).some((s) => s.name === name && s.id !== before?.id))
      fail("이 업무에 같은 이름의 칸이 있습니다");
    const ran = run && {
        command: required(data, "command", "명령"),
        cwd: required(data, "cwd"),
        result_json: checked(run),
        ran: Date.now() / 1000,
        failed: null,
        approved: 0,
      },
      id = before?.id ?? randomUUID();
    if (before)
      this.repo.update(table, { id }, { name, about, minutes, ...ran });
    else
      this.repo.insert(table, {
        id,
        work_id: work,
        name,
        about,
        minutes,
        ...ran,
        created: Date.now() / 1000,
      });
    return this.list(work).find((s) => s.id === id)!;
  }
  approve(data: Data) {
    const section = this.find(data.id);
    if (section.command !== data.command)
      fail("명령이 바뀌었습니다. 새 결과와 명령을 다시 확인하세요", "CONFLICT");
    this.repo.update(table, { id: section.id }, { approved: 1 });
    return {};
  }
  delete(id: unknown, work?: string) {
    this.repo.update(
      table,
      { id: this.find(id, work).id },
      { deleted: Date.now() / 1000 },
    );
    return {};
  }
  restore(id: unknown) {
    this.repo.update(table, { id }, { deleted: null });
    return {};
  }
  purge() {
    for (const section of this.repo.rows(table))
      if (section.deleted) this.repo.delete(table, { id: section.id });
  }
  refresh(id: unknown) {
    const turn = this.queue.then(() => this.fetch(id));
    this.queue = turn.catch(() => {});
    return turn;
  }
  async next(now = Date.now() / 1000) {
    if (this.busy) return;
    const due = this.repo
      .rows(table, { approved: 1 })
      .filter(
        (s) =>
          !s.deleted &&
          now - s.ran >= s.minutes * 60 &&
          !workStatusRules[
            this.repo.rows("works", { id: s.work_id })[0].status as WorkStatus
          ].away,
      )
      .sort((a, b) => a.ran - b.ran)[0];
    if (!due) return;
    this.busy = true;
    try {
      await this.refresh(due.id);
    } finally {
      this.busy = false;
    }
  }
  private async fetch(id: unknown) {
    const section = this.find(id);
    if (!section.approved) fail("아직 켜지 않은 칸입니다");
    const run = await this.run(section);
    let patch: Data;
    try {
      patch = { result_json: checked(run), failed: null };
    } catch (e) {
      patch = { failed: (e as Error).message };
    }
    this.repo.update(
      table,
      { id: section.id, command: section.command },
      { ...patch, ran: Date.now() / 1000 },
    );
    return {};
  }
}
