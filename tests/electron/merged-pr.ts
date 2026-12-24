import { WorkDeploys, WorkTasks } from "../../packages/application";
import { SqliteRepository } from "../../packages/persistence";

export class MergedDeploys extends WorkDeploys {
  constructor(private database: SqliteRepository) {
    super(database);
  }
  add(...[work, number, input]: Parameters<WorkDeploys["add"]>) {
    const tasks = new WorkTasks(this.database);
    if (
      work &&
      tasks.list(work).some((t) => t.number === number && t.kind !== "story")
    )
      linkMergedPr(tasks, work, Number(number));
    return super.add(work, number, input);
  }
}
export function linkMergedPr(tasks: WorkTasks, work: string, number: number) {
  const { prs, pr_states } = tasks.read(work, number).record,
    url = prs[0] ?? `https://github.com/acme/api/pull/${number}`;
  if (!Object.values(pr_states).includes("merged"))
    tasks.note(work, number, {
      prs: prs.length ? undefined : [url],
      pr_states: [[url, "merged"]],
    });
}
