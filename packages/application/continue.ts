import { Data, fail } from "../contracts";
import type { DocumentSendMode } from "../documents";
import { sendDocument } from "./document-send";
import { validatePromptText } from "./prompt-text";
import { DocumentRepository, Repository } from "./ports";
import { WorkTasks } from "./work-tasks";
import { namedWork, pickableWork } from "./works";
import { sentWithParent, taskLink } from "../tasks";
import { Workspace } from "./workspace";

export function continueInWork(
  repo: Repository & DocumentRepository,
  source: Data,
  to: unknown,
  summary: string,
  documents: string[],
  tasks: number[],
  confirmed?: unknown,
) {
  validatePromptText(summary);
  const target = pickableWork(namedWork(repo, to));
  if (target.id === source.work_id) fail("이 업무가 아닌 다른 업무를 고르세요");
  return repo.transaction(() => {
    const board = new WorkTasks(repo),
      selected = [...new Set(tasks)].map((number) =>
        board.read(source.work_id, number),
      ),
      sent = new Map<number, number>();
    for (const task of selected) {
      if (sentWithParent(task, selected)) continue;
      const moved = board.send(
        source.work_id,
        task.number,
        target.id,
        confirmed,
      );
      sent.set(task.number, moved.sent.number);
      for (const child of moved.children) sent.set(child.number, child.sent);
    }
    const links = [
        ...documents.map(
          (document) =>
            sendDocument(
              repo,
              source.work_id,
              document,
              target.id,
              "copy" satisfies DocumentSendMode,
            ).link,
        ),
        ...selected.map((task) => taskLink(sent.get(task.number)!)),
      ],
      space = new Workspace(repo),
      now = Date.now() / 1000,
      { id } = space.newSession(now, {
        agent: source.agent,
        cwd: source.cwd,
        work_id: target.id,
        initial_prompt: [summary.trim(), links.join("\n")]
          .filter(Boolean)
          .join("\n\n"),
      });
    space.recordMove(source.id, source.work_id, target.id, now, id);
    return { work: target.title, session: id, links };
  });
}
