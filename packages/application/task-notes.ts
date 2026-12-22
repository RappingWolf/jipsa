import {
  Data,
  commandExample,
  commandOption,
  confirmedValue,
  expectVersion,
  fail,
  resultOptions,
} from "../contracts";
import { workReferences } from "../works";
import { documentLinkPattern } from "../documents";
import { tagList } from "./tags";
import {
  criteriaLines,
  moveTask,
  needsConfirmation,
  ResultState,
  resultStates,
  subtaskList,
  taskClosed,
  taskDue,
  taskImages,
  taskMerged,
  taskPlan,
  taskPrStates,
  TaskRecord,
  taskStatusRules,
  taskText,
  taskTicket,
  taskTitle,
  taskType,
  WorkTask,
} from "../tasks";
import { WorkDocuments } from "./documents";
import { TaskChanges } from "./task-changes";

export class TaskNotes extends TaskChanges {
  note(
    work: string,
    number: unknown,
    input: {
      title?: unknown;
      why?: unknown;
      criteria?: unknown;
      confirmed?: unknown;
      prs?: string[];
      note?: unknown;
      append?: unknown[];
      plan?: { heading: unknown; text: unknown }[];
      docs?: string[];
      links?: { url: unknown; title: unknown }[];
      related?: unknown[];
      prs_remove?: unknown[];
      refs_remove?: unknown[];
      related_remove?: unknown[];
      important?: boolean;
      story?: unknown;
      subtasks?: string[];
      subtasksDone?: unknown[];
      subtasksRemoved?: unknown[];
      type?: unknown;
      target?: unknown;
      did?: unknown;
      results?: { line: unknown; state: unknown; text: unknown }[];
      see?: unknown[];
      answer?: unknown;
      question?: unknown;
      due?: unknown;
      ticket?: unknown;
      deploy_note?: unknown[];
      merged?: unknown[];
      pr_states?: (readonly unknown[])[];
      images?: unknown;
    },
    session?: string,
  ) {
    const due = input.due === undefined ? undefined : taskDue(input.due),
      ticket =
        input.ticket === undefined ? undefined : taskTicket(input.ticket),
      images = taskImages(input.images ?? []),
      deploy_note = input.deploy_note
        ?.map((line) => taskText(line, "배포 노트"))
        .filter(Boolean)
        .join("\n"),
      did = input.did === undefined ? undefined : taskText(input.did, "한 일"),
      see = input.see?.map((item) => taskText(item, "어딜 보면 알 수 있는지")),
      answer =
        input.answer === undefined ? undefined : taskText(input.answer, "답"),
      results = (input.results ?? []).map(({ line, state, text }) => {
        if (!resultStates.includes(state as ResultState))
          fail("완료 조건의 답: " + resultOptions.join(", "));
        if (!/^[0-9]+$/.test(String(line)))
          fail(
            `--${state} 뒤에는 완료 조건 번호(1부터)와 그 답을 적으세요: ${line}`,
          );
        const body = taskText(text, "완료 조건의 답");
        if (!body) fail(`완료 조건 ${line}번: 확인한 방식과 결과를 적으세요`);
        return { line: Number(line), state: state as ResultState, text: body };
      });
    if (see?.some((item) => !item)) fail("어딜 보면 알 수 있는지를 적으세요");
    if (answer === "") fail("답을 적으세요");
    const title =
        input.title === undefined ? undefined : taskTitle(input.title),
      added = (input.subtasks ?? []).map((title) => ({
        title: taskTitle(title, "체크리스트 항목"),
        done: false,
      })),
      why =
        input.why === undefined ? undefined : taskText(input.why, "왜 하는지"),
      criteria =
        input.criteria === undefined
          ? undefined
          : taskText(input.criteria, "완료 조건");
    const note =
        input.note === undefined ? undefined : taskText(input.note, "메모"),
      added_notes = (input.append ?? []).map((line) => taskText(line, "메모")),
      plan = input.plan === undefined ? [] : taskPlan(input.plan),
      confirmed =
        input.confirmed === undefined
          ? undefined
          : taskText(input.confirmed, "사람 확인"),
      { prs, docs } = this.links(work, input.prs, input.docs),
      links = this.refsOf(
        work,
        (input.links ?? []).map(({ url, title }) => ({
          kind: "link",
          value: url,
          title,
        })),
      );
    const prsGone = (input.prs_remove ?? []).map((url) =>
        this.linkOf(String(url)),
      ),
      refsGone = (input.refs_remove ?? []).map((value) =>
        /^[0-9a-f-]{36}$/.test(String(value))
          ? String(value)
          : this.linkOf(String(value)),
      ),
      relatedGone = (input.related_remove ?? []).map(Number);
    return this.change(work, number, (t, now) => {
      if (
        t.kind === "story" &&
        (deploy_note || (input.merged && !input.merged.includes("none")))
      )
        fail(
          `스토리 #${t.number}에는 머지 커밋(${commandOption("taskNote", "--merged")})과 배포 노트(${commandOption("taskNote", "--deploy-note")})를 적지 않습니다. 배포에는 카드만 들어가니 그 변경을 머지한 카드에 적으세요. 카드를 배포에 넣으면 스토리도 그 배포에 함께 보입니다`,
          "STORY_ITEM",
        );
      for (const url of prsGone)
        if (!t.record.prs.includes(url)) fail(`카드에 없는 PR입니다: ${url}`);
      for (const value of refsGone)
        if (!t.record.refs.some((r) => r.value === value))
          fail(`카드에 없는 참고자료입니다: ${value}`);
      for (const [i, n] of relatedGone.entries())
        if (!t.record.related.includes(n))
          fail(`관련 Task에 없는 번호입니다: ${input.related_remove![i]}`);
      if (
        criteria !== undefined &&
        criteria !== t.criteria &&
        needsConfirmation(t) &&
        !confirmed &&
        (t.record.results.length > 0 ||
          taskStatusRules[t.status].finished ||
          taskClosed(t))
      )
        fail(
          `★ 카드의 완료 조건은 대화에서 사람에게 바꿔도 되는지 묻고, 받은 답을 넣어 다시 고치세요: ${commandExample("taskNote", t.number, "--criteria")} ${commandOption("taskNote", "--confirmed")} ${confirmedValue}`,
          "IMPORTANT_TASK",
        );
      const listed = [...t.record.subtasks, ...added];
      const place = (k: unknown) => {
        const i = listed.findIndex((_, at) => String(at + 1) === String(k));
        if (i < 0)
          fail(
            `체크리스트 ${k}번이 없습니다. task ${t.number}로 목록을 확인하세요`,
          );
        return i;
      };
      for (const k of input.subtasksDone ?? []) {
        const i = place(k);
        listed[i] = { ...listed[i], done: true };
      }
      const removed = (input.subtasksRemoved ?? []).map(place);
      const subtasks = listed.filter((_, i) => !removed.includes(i));
      const type = taskType(input.type ?? t.record.type, t.kind);
      const lines = criteriaLines(criteria ?? t.criteria).length;
      for (const [i, r] of results.entries()) {
        if (!Number.isSafeInteger(r.line) || r.line < 1 || r.line > lines)
          fail(`완료 조건은 ${lines}개입니다. ${r.line}번 조건은 없습니다`);
        if (results.findIndex((other) => other.line === r.line) !== i)
          fail(
            `완료 조건 ${r.line}번의 답이 겹칩니다. 상태 하나와 설명 하나만 적으세요`,
          );
      }
      const replies = t.record.replies.map((reply) => ({ ...reply }));
      if (answer !== undefined) {
        const questions = replies.filter((reply) => reply.kind === "question"),
          open = questions.filter((reply) => reply.answer === undefined),
          chosen =
            input.question === undefined
              ? open.length === 1
                ? open[0]
                : fail(
                    open.length
                      ? `답이 없는 질문이 ${open.length}개입니다. ${commandOption("taskNote", "--question")} K로 답할 질문을 고르세요(K는 질문 순서, 1부터)`
                      : `답할 질문이 없습니다. task ${t.number}의 replies를 확인하세요`,
                  )
              : (questions[Number(input.question) - 1] ??
                fail(`질문 ${input.question}번이 없습니다`));
        chosen.answer = answer;
        chosen.answered_at = now;
        chosen.answered_session = session || null;
      }
      const notes = note ?? t.record.note;
      return {
        title: title ?? t.title,
        criteria: criteria ?? t.criteria,
        important: t.important || !!input.important,
        story:
          input.story === undefined
            ? t.story
            : this.storyOf(work, t.kind, input.story),
        record: this.record(work, t, criteria ?? t.criteria, {
          why,
          did,
          results,
          see,
          prs: [...new Set([...t.record.prs, ...prs])].filter(
            (url) => !prsGone.includes(url),
          ),
          pr_states: Object.fromEntries(
            Object.entries(
              taskPrStates(
                t.record.pr_states,
                [...t.record.prs, ...prs],
                (input.pr_states ?? []).map(([url, state]) => [
                  this.linkOf(String(url)),
                  state,
                ]),
              ),
            ).filter(([url]) => !prsGone.includes(url)),
          ),
          note: [notes, ...added_notes].filter(Boolean).join("\n"),
          plan: [
            ...t.record.plan.filter(
              (item) => !plan.some((n) => n.heading === item.heading),
            ),
            ...plan,
          ],
          refs: [
            ...t.record.refs.filter((r) => !refsGone.includes(r.value)),
            ...docs
              .filter(
                (id) =>
                  !t.record.refs.some(
                    (r) => r.kind === "doc" && r.value === id,
                  ),
              )
              .map((value) => ({ kind: "doc" as const, value, title: "" })),
            ...links.filter(
              (link) =>
                !t.record.refs.some(
                  (r) => r.kind === "link" && r.value === link.value,
                ),
            ),
          ],
          related: [
            ...new Set([
              ...t.record.related,
              ...this.relatedOf(work, t.number, input.related ?? []),
            ]),
          ].filter((number) => !relatedGone.includes(number)),
          replies,
          subtasks,
          type,
          target: input.target,
          criteria_confirmed: confirmed,
          due,
          ticket,
          deploy_note,
          merged:
            input.merged === undefined
              ? undefined
              : taskMerged(t.record.merged ?? [], input.merged),
          images: [...t.record.images, ...images],
        }),
      };
    });
  }
  edit(work: string, number: unknown, version: unknown, input: Data) {
    const has = (key: string) => input[key] !== undefined;
    return this.change(
      work,
      number,
      (current, now) => {
        expectVersion(current.version, version, "Task");
        const criteria = has("criteria")
          ? taskText(input.criteria, "완료 조건")
          : current.criteria;
        return {
          ...(has("status")
            ? moveTask(current, input.status, input.evidence, "user", now)
            : {}),
          title: has("title") ? taskTitle(input.title) : current.title,
          criteria,
          blocked: has("blocked")
            ? taskText(input.blocked, "막힘 질문") || null
            : current.blocked,
          important: has("important")
            ? input.important === true
            : current.important,
          story:
            !has("story") || input.story === current.story
              ? current.story
              : input.story === null
                ? null
                : this.storyOf(work, current.kind, input.story),
          record: this.record(work, current, criteria, {
            why: has("why") ? taskText(input.why, "왜 하는지") : undefined,
            did: has("did") ? taskText(input.did, "한 일") : undefined,
            plan: has("plan") ? taskPlan(input.plan) : undefined,
            note: has("note") ? taskText(input.note, "메모") : undefined,
            prs: has("prs")
              ? [...new Set(this.links(work, input.prs).prs)]
              : undefined,
            refs: has("refs") ? this.refsOf(work, input.refs) : undefined,
            related: has("related")
              ? this.relatedOf(work, current.number, input.related)
              : undefined,
            subtasks: has("subtasks") ? subtaskList(input.subtasks) : undefined,
            tags: has("tags") ? tagList(input.tags) : undefined,
            due: has("due") ? taskDue(input.due) : undefined,
            ticket: has("ticket") ? taskTicket(input.ticket) : undefined,
            deploy_note: has("deploy_note")
              ? taskText(input.deploy_note, "배포 노트")
              : undefined,
            type: has("type")
              ? taskType(input.type, current.kind)
              : current.record.type,
            target: input.target,
          }),
        };
      },
      { by: "user" },
    );
  }
  private record(
    work: string,
    task: WorkTask,
    criteria: string,
    change: Partial<Omit<TaskRecord, "target">> & { target: unknown },
  ): TaskRecord {
    const added = change.results ?? [],
      kept = criteria === task.criteria ? task.record.results : [],
      type = change.type ?? task.record.type;
    const record = {
      ...task.record,
      ...Object.fromEntries(
        Object.entries(change).filter(([, value]) => value !== undefined),
      ),
      results: [
        ...kept.filter((r) => !added.some((n) => n.line === r.line)),
        ...added,
      ].sort((a, b) => a.line - b.line),
      criteria_confirmed:
        criteria === task.criteria
          ? task.record.criteria_confirmed
          : (change.criteria_confirmed ?? ""),
      type,
      target: this.targetOf(
        work,
        type,
        change.target === undefined && type === "qa"
          ? task.record.target
          : change.target,
        task.number,
      ),
    };
    return {
      ...record,
      refs: record.refs.filter(
        (ref, at) =>
          record.refs.findIndex(
            (r) => r.kind === ref.kind && r.value === ref.value,
          ) === at,
      ),
      pr_states: Object.fromEntries(
        Object.entries(record.pr_states).filter(([url]) =>
          record.prs.includes(url),
        ),
      ),
    };
  }
  private links(work: string, prs: string[] = [], docs: string[] = []) {
    const documents = new WorkDocuments(this.repo);
    return {
      prs: prs.map((value) => this.linkOf(value)),
      docs: docs.map((id) =>
        documents.read(work, id).document_id === id
          ? id
          : fail("정확한 문서 ID를 지정하세요"),
      ),
    };
  }
  private refsOf(work: string, value: unknown) {
    if (!Array.isArray(value)) fail("참고자료는 목록으로 보내세요");
    const documents = new WorkDocuments(this.repo);
    return value.map((item) => {
      const title = taskText(item?.title ?? "", "참고자료 설명");
      if (item?.kind === "doc")
        return {
          kind: "doc" as const,
          value:
            documents.read(work, item.value).document_id === item.value
              ? (item.value as string)
              : fail("정확한 문서 ID를 지정하세요"),
          title,
        };
      return {
        kind: "link" as const,
        value: documentLinkPattern.test(item?.value)
          ? (item.value as string)
          : this.linkOf(item?.value),
        title,
      };
    });
  }
  private linkOf(value: unknown) {
    const [reference] = workReferences([{ kind: "link", value }]);
    return reference.kind === "link"
      ? reference.value
      : fail("HTTP(S) 참고 링크를 사용하세요");
  }
  private relatedOf(work: string, self: number, value: unknown) {
    if (!Array.isArray(value)) fail("관련 Task는 번호 목록으로 보내세요");
    return [
      ...new Set(
        value.map((n) => {
          const t = this.read(work, n);
          if (t.number === self) fail("자기 자신은 관련 Task가 될 수 없습니다");
          return t.number;
        }),
      ),
    ];
  }
}
