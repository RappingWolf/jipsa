import { spawnSync } from "node:child_process";
import {
  existsSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import {
  WorkDocuments,
  WorkTasks,
  WorkDeploys,
  DailyReport,
  DocumentList,
  DocumentStatus,
  Workspace,
  WorkingCopies,
  namedWork,
  taskImageFiles,
  dataPaths,
  sendDocument,
  update,
  continueInWork,
  looseDeployKeyPattern,
  serviceSpec,
  afterOutside,
  deployOrderRequest,
  edgesOf,
  OrderedItem,
  workGuide,
  readWorkAgain,
  taskClosed,
  taskWorkingStatus,
  taskStatusRules,
  taskLink,
  taskLinkPattern,
  taskLinksOf,
  taskReviewsPr,
  checkReport,
  needsConfirmation,
  parseList,
  taskClosesOnPersonWord,
  prLinkStage,
  prLinkState,
  type PrLinkState,
  documentLink,
  documentDefaultSendMode,
  documentLinkPattern,
  documentQuoteMaxLength,
  memoLink,
  memoDone,
  memoInReach,
  memoLinkPattern,
  memoReminder,
  openMemo,
  readUserMacro,
  saveUserMacro,
  deleteUserMacro,
  WorkSections,
  runCommandNow,
  workStatusRules,
  type WorkStatus,
  referenceKind,
} from "../../packages/application";
import { SqliteRepository } from "../../packages/persistence";
import {
  cliName,
  launcherArgumentsVariable,
  Data,
  commandExample,
  commands,
  english,
  errorResult,
  fail,
  checkedImage,
  looseDocumentsMax,
  parseCommand,
  resultOptions,
  usage,
} from "../../packages/contracts";
let repo: SqliteRepository | undefined;
function inRepository(file: string) {
  return (
    spawnSync("git", ["rev-parse", "--is-inside-work-tree"], {
      cwd: dirname(file),
      encoding: "utf8",
    }).stdout?.trim() === "true"
  );
}
const resultFlags = resultOptions;
function deployed(open: { services: string[] }) {
  return [
    {
      work_id: "",
      services: open.services.map((service) => ({ service, step: null })),
    },
  ];
}
function orderHint(
  deploy: string,
  open: {
    why?: string;
    services: string[];
    items: { services: OrderedItem["services"] }[];
  },
  work: string,
) {
  const edges = edgesOf(
    open.items.map((item) => ({ work_id: work, services: item.services })),
    deployed(open),
  );
  return (
    edges.length > 0 &&
    deployOrderRequest(cliName, deploy, edges, open.why ?? "", false, english)
  );
}
function memoPlaced(memo: Data) {
  const link = memoLink(memo.id),
    place = memo.session_id
      ? memo.board === null || memo.board === undefined
        ? "on this conversation's screen"
        : "on a step board of this conversation"
      : memo.task !== null && memo.task !== undefined
        ? `on card #${memo.task} (${taskLink(memo.task)})`
        : memo.work_id
          ? "in this Work's memo list, not on any screen"
          : "in the memo panel only, not on any screen";
  return withNext({ ...memoView(memo), link, place }, [
    `In your answer, tell the person where the memo is and give its link: it is ${place}, ${link}.`,
    memoReminder(memo) &&
      `It also shows under 'Note reminders' (in the Korean app '리마인더(메모)') on the left with the days left until ${memo.remind_on}, and stays there until the person checks it off or you run memo done.`,
  ]);
}
function withNext(result: Data, notes: unknown[]) {
  const next = notes.filter(Boolean).join(" ");
  return next ? { ...result, next } : result;
}
const openStatus = (task: Data) => !taskClosed({ status: task.status });
function readyToClose(
  task: Parameters<typeof checkReport>[0] & {
    important: boolean;
    status: unknown;
    blocked: string | null;
    record: { prs: string[]; pr_states: Record<string, PrLinkState> };
  },
  all: { parent: number | null; status: unknown }[],
) {
  if (
    task.kind === "story" ||
    !task.criteria ||
    task.blocked ||
    task.record.prs.some(
      (url) => prLinkStage[prLinkState(task.record, url)] === "pending",
    ) ||
    !openStatus(task) ||
    needsConfirmation(task) ||
    taskClosesOnPersonWord(task.record) ||
    task.record.subtasks.some((item) => !item.done) ||
    all.some((t) => t.parent === task.number && openStatus(t))
  )
    return false;
  try {
    checkReport(task, "done");
    return true;
  } catch {
    return false;
  }
}
function yes(o: Map<string, string[]>, name: string) {
  const value = o.get(name);
  if (value && value[0] !== "yes") fail(`${name} accepts only yes`);
  return !!value;
}
function pairs(value: string[] | undefined) {
  return (value ?? []).flatMap((item, i, all) =>
    i % 2 ? [] : [[item, all[i + 1]] as const],
  );
}
function fromFile<T>(file: string, read: (file: string) => T) {
  try {
    return read(file);
  } catch {
    return fail("File not found: " + file, "FILE_NOT_FOUND");
  }
}
function created(task: { number: number; status: unknown }) {
  return {
    ...task,
    link: taskLink(task.number),
    next: `So another conversation can continue from this card alone, record what this conversation decided, what to change and where to look with ${cliName} task note ${task.number} --plan "title" "content". Do not make up what you do not know; write that you do not know it.`,
  };
}
function reference(value: string) {
  return { kind: referenceKind(value), value };
}
function taskNumber(value: string[] | undefined) {
  return value && (value[0] === "none" ? null : Number(value[0]));
}
function memoTarget(
  target: string | undefined,
  work: string,
  session?: string,
) {
  if (target === undefined) return {};
  if (target === "none") return { work_id: null, task: null };
  if (target === "conversation" && session !== undefined)
    return {
      session_id:
        session ||
        fail(
          "Cannot find this conversation. Use this inside a Jipsa conversation",
        ),
    };
  if (!work)
    fail("A conversation without a Work cannot attach memos to a Work or card");
  if (target === "work") return { work_id: work, task: null };
  if (!/^[0-9]+$/.test(target))
    fail(
      session === undefined
        ? "The place to attach must be work, a card number of this Work, or none"
        : "--to must be work, a card number of this Work, or conversation",
    );
  return { work_id: work, task: Number(target) };
}
function memoTable(o: Map<string, string[]>) {
  return o.has("--column")
    ? {
        list: parseList(
          o.get("--column")!,
          o.get("--row") ?? [],
          undefined,
          null,
        ),
      }
    : {};
}
function memoView({
  id,
  name,
  content,
  work_id,
  task,
  status,
  author,
  session_id,
  remind_on,
  list,
}: Data) {
  return {
    id,
    name,
    content,
    work_id,
    task,
    status,
    author,
    conversation: !!session_id,
    remind_on,
    ...(list ? { list } : {}),
  };
}
try {
  const [database, given, ...typed] = process.argv.slice(2),
    sent = process.env[launcherArgumentsVariable],
    argv: string[] = sent ? JSON.parse(sent) : typed;
  delete process.env[launcherArgumentsVariable];
  if (!database || given === undefined)
    fail("Use the Work CLI that Jipsa provides");
  const parsed = parseCommand(argv);
  if ("error" in parsed) fail(parsed.error);
  const { id, args, options: o } = parsed;
  if (id === "guide") console.log(parsed.help ?? workGuide());
  else {
    repo = new SqliteRepository(database, false);
    const session = process.env.JIPSA_SESSION || "";
    const row = session ? repo.rows("sessions", { id: session })[0] : undefined;
    const reading = (id === "board" || id === "task") && o.has("--work");
    const work: string = reading
      ? namedWork(repo, o.get("--work")![0]).id
      : row
        ? row.work_id || ""
        : given;
    const foreign = id === "read" && !!repo.locateDocument(args[0]);
    if (!work && !foreign && !("workless" in commands[id]))
      fail(
        `This conversation has no Work. Create one with ${cliName} work new "Work name" --brief "what it is about" and this conversation joins it.`,
      );
    const docs = new WorkDocuments(repo);
    const progress = new DocumentStatus(repo);
    const tasks = new WorkTasks(repo);
    const deploys = new WorkDeploys(repo);
    const copies = new WorkingCopies(
      repo,
      dataPaths(dirname(database)).workingCopies,
    );
    let result;
    if (id === "workNew") {
      const created = new Workspace(repo).newWork(
        args[0],
        o.get("--brief")![0],
        session,
      );
      result = {
        ...created,
        next: created.linked
          ? "Added this conversation to the new Work. " + readWorkAgain
          : work
            ? "This conversation is already in another Work, so it was not moved. Do the new Work in a new conversation opened in that Work."
            : "Could not find this conversation, so only the new Work was created.",
      };
    } else if (id === "workRename") {
      const space = new Workspace(repo);
      result = {
        title: space.renameWork({
          work_id: work,
          title: args[0],
          version: space.work(work).version,
        }).work.title,
      };
    } else if (id === "workList")
      result = {
        works: repo
          .rows("works")
          .filter(
            (w) =>
              o.has("--all") || !workStatusRules[w.status as WorkStatus].away,
          )
          .map((w) => ({ title: w.title, id: w.id, status: w.status })),
      };
    else if (id === "workBrief")
      result = new Workspace(repo).setWorkBrief(work, args[0]);
    else if (id === "workStatus")
      result = new Workspace(repo).setWorkStatus(
        work,
        args[0],
        undefined,
        "cli",
      );
    else if (id === "work") {
      const space = new Workspace(repo),
        workData = space.work(work),
        moved = space.movesFrom(work);
      result = {
        title: workData.title,
        brief: workData.brief,
        references: JSON.parse(workData.references_json),
        ...(moved.length ? { moved } : {}),
      };
    } else if (id === "list")
      result = new DocumentList(repo).forWork(work).documents;
    else if (id === "status") {
      const doc = docs.read(
        work,
        args[0],
        args[1] === undefined ? undefined : Number(args[1]),
      );
      if (doc.document_id !== args[0]) fail("Specify the exact document ID");
      const history = progress
        .list(work, doc.document_id)
        .filter((p) => p.version === doc.version);
      result = {
        document_id: doc.document_id,
        version: doc.version,
        state: history[0] || { revision: 0, status: null },
        history,
      };
    } else if (id === "record") {
      const revision = o.get("--revision")![0];
      if (!/^(0|[1-9][0-9]*)$/.test(revision))
        fail("Specify the exact status revision number");
      result = progress.record(
        work,
        args[0],
        Number(args[1]),
        args[2],
        o.get("--reason")![0],
        Number(revision),
        "cli",
        o.get("--confirmed")?.[0],
      );
    } else if (
      id === "read" &&
      ![undefined, work].includes(repo.locateDocument(args[0]))
    ) {
      const home = repo.locateDocument(args[0])!;
      result = {
        ...docs.read(
          home,
          args[0],
          args[1] === undefined ? undefined : Number(args[1]),
        ),
        work: repo.rows("works", { id: home })[0].title,
        read_only:
          "This document belongs to another Work. Only read it, and write what should change as a request for a conversation of that Work.",
      };
    } else if (id === "read") {
      const doc = docs.read(
        work,
        args[0],
        args[1] === undefined ? undefined : Number(args[1]),
      );
      const latest = doc.version === docs.read(work, doc.document_id).version,
        copy = latest ? copies.checkout(doc) : {};
      if (latest && session)
        docs.recordRead(work, doc.document_id, doc.version, session);
      const refs = docs.refs(work, doc.document_id);
      result = {
        ...doc,
        ...copy,
        ...(refs.length ? { refs } : {}),
      };
    } else if (id === "diff") {
      const latest = docs.read(work, args[0]);
      if (latest.document_id !== args[0]) fail("Specify the exact document ID");
      const version = args[2] === undefined ? latest.version : Number(args[2]),
        base = args[1] === undefined ? version - 1 : Number(args[1]);
      if (base < 1) fail("There is no earlier version to compare");
      const { rows, ...change } = docs.compare(work, args[0], base, version);
      result = {
        ...change,
        diff: rows
          .map((row) =>
            row.type === "skip"
              ? `… ${row.omitted} lines unchanged`
              : (row.type === "add"
                  ? "+ "
                  : row.type === "remove"
                    ? "- "
                    : "  ") + row.text,
          )
          .join("\n"),
      };
    } else if (id === "notes") {
      const doc = docs.read(
        work,
        args[0],
        args[1] === undefined ? undefined : Number(args[1]),
      );
      if (doc.document_id !== args[0]) fail("Specify the exact document ID");
      result = docs
        .notes(work, doc.document_id)
        .filter((note) => args[1] === undefined || note.version === doc.version)
        .map(
          ({
            id,
            version,
            line_start,
            line_end,
            quote,
            text,
            sent,
            resolved,
            reply,
          }) => ({
            id,
            version,
            line_start,
            line_end,
            quote,
            text,
            sent,
            resolved,
            reply,
          }),
        );
    } else if (id === "noteReply") {
      const {
        id: note,
        reply,
        replied,
      } = docs.replyNote(work, args[0], args[1]);
      result = { note, reply, replied };
    } else if (id === "noteAdd") {
      const doc = docs.read(work, args[0]),
        line = o.has("--line") ? Number(o.get("--line")![0]) : null;
      if (doc.document_id !== args[0]) fail("Specify the exact document ID");
      const {
        id: note,
        version,
        line_start,
        quote,
        text,
      } = docs.saveNote(
        work,
        doc.document_id,
        doc.version,
        args[1],
        line === null
          ? ""
          : (doc.content.split("\n")[line - 1] ?? "")
              .trim()
              .slice(0, documentQuoteMaxLength),
        "",
        line === null ? null : { start: line, end: line },
      );
      result = { id: note, version, line_start, quote, text };
    } else if (id === "related") {
      const remove = (o.get("--remove") ?? []).map(Number),
        refs = docs.refs(work, args[0]);
      if (docs.read(work, args[0]).document_id !== args[0])
        fail("Specify the exact document ID");
      for (const [i, k] of remove.entries())
        if (!refs[k - 1])
          fail(
            `Related item ${o.get("--remove")![i]} does not exist. For --remove, give the position (from 1) in refs of ${cliName} read ${args[0]}`,
          );
      result = docs.setRefs(work, args[0], [
        ...refs.filter((_, i) => !remove.includes(i + 1)),
        ...(o.get("--doc") ?? []).map((value) => ({
          kind: "doc",
          value,
          title: "",
        })),
        ...pairs(o.get("--link")).map(([value, title]) => ({
          kind: "link",
          value,
          title,
        })),
      ]);
    } else if (id === "folder")
      result = docs.moveToFolder(work, args[0], args[1]);
    else if (id === "favorite") {
      if (args[1] !== "on" && args[1] !== "off")
        fail("Write on or off after the document ID", "INVALID_INPUT");
      result = docs.favorite(work, args[0], args[1] === "on");
    } else if (id === "purpose")
      result = docs.setPurpose(work, args[0], args[1]);
    else if (id === "send")
      result = sendDocument(
        repo,
        work,
        args[0],
        namedWork(repo, args[1]).id,
        o.get("--as")?.[0] ?? documentDefaultSendMode,
      );
    else if (id === "save") {
      const documentId = o.get("--document")?.[0] ?? "",
        purpose = o.get("--purpose")?.[0] ?? "",
        bases = (o.get("--basis") ?? []).map((basis) => {
          const match = /^([a-zA-Z0-9_-]+):([1-9][0-9]*)$/.exec(basis);
          if (!match) fail("Give --basis in the form spec:2");
          return { kind: match[1], version: Number(match[2]) };
        });
      const file = fromFile(args[1], (path) => realpathSync(path));
      if (inRepository(file))
        fail(
          "Files inside a repository (git working tree) are not accepted as Work documents. Write the file outside the repository (e.g. $TMPDIR) and save it; Jipsa moves it to its working copy location, and from then on edit working_copy from the result",
          "REPOSITORY_FILE",
        );
      const [saved, copy, moved] = repo.transaction(() => {
        const saved = docs.register(
          work,
          args[0],
          args[1],
          bases,
          documentId,
          purpose,
          session,
          "cli",
        );
        const moved = o.has("--folder")
          ? docs.moveToFolder(work, saved.document_id, o.get("--folder")![0])
          : undefined;
        return [saved, copies.settle(saved, args[1]), moved] as const;
      });
      const { content, ...metadata } = saved;
      const listed = saved.version === 1 ? docs.list(work) : [],
        same = listed.filter(
          (d) => d.kind === saved.kind && d.document_id !== saved.document_id,
        ),
        loose = listed.filter((d) => !d.folder);
      result = withNext(
        {
          ...metadata,
          ...(moved ? { folder: moved.folder } : {}),
          link: documentLink(saved.document_id),
          ...copy,
        },
        saved.version === 1
          ? [
              same.length > 0 &&
                `Documents of the same kind: ${same.map((d) => d.name + (d.purpose ? "(" + d.purpose + ")" : "")).join(", ")}. If the purpose overlaps, edit that document instead of a new one.`,
              !listed.find((d) => d.document_id === saved.document_id)
                ?.folder &&
                `Put it in a suitable folder with ${cliName} folder ${saved.document_id} "folder name"${loose.length > looseDocumentsMax ? ` (${loose.length} documents without a folder: create folders by topic)` : ""}.`,
              `For the next version, edit working_copy and save it with the same command.`,
            ]
          : [],
      );
    } else if (id === "board")
      result = withNext(
        {
          work: new Workspace(repo).work(work).title,
          ...tasks.board(work),
        },
        [
          reading
            ? `Read a card of this Work with ${cliName} task N --work "${o.get("--work")![0]}".`
            : `Continue from these cards: before working on one, read ${cliName} task N and its attachments. Put work that is not here on the board with task add before you start it, and move its card as the work moves.`,
        ],
      );
    else if (id === "task") {
      const found = tasks.read(work, Number(args[0])),
        link = taskLink(found.number, reading ? work : undefined);
      const elsewhere = tasks.linked(work, found.number);
      result = withNext(
        {
          ...found,
          link,
          ...(elsewhere.length ? { linked: elsewhere } : {}),
          ...(found.record.type === "qa"
            ? { checks: tasks.checks(work, found) }
            : {}),
        },
        reading
          ? [
              openStatus(found) &&
                `To do this card's work in your Work, copy it there with ${cliName} task copy ${found.number} "${o.get("--work")![0]}" (it links both cards) and work and deploy with the copy; then ask the person whether to close this original.`,
            ]
          : [
              openStatus(found) &&
                !found.record.why &&
                `Why is empty: ${commandExample("taskNote", found.number, "--why")}`,
              found.blocked &&
                found.record.replies?.length > 0 &&
                `The card has answers. Once you have applied them, clear the flag: ${commandExample("taskFlag", found.number)} ""`,
            ],
      );
    } else if (id === "taskAdd") {
      result = created(
        tasks.add(work, {
          title: args[0],
          criteria: o.get("--criteria")?.join("\n") ?? "",
          why: o.get("--why")?.[0],
          status: o.get("--status")?.[0],
          important: yes(o, "--important"),
          story: taskNumber(o.get("--story")),
          type: o.get("--type")?.[0],
          target: taskNumber(o.get("--target")),
          from: taskNumber(o.get("--from")),
          parent: taskNumber(o.get("--parent")),
          due: o.get("--due")?.[0],
          ticket: o.get("--ticket")?.[0],
        }),
      );
    } else if (id === "storyAdd") {
      result = created(
        tasks.add(work, {
          title: args[0],
          criteria: o.get("--criteria")?.join("\n") ?? "",
          why: o.get("--why")?.[0],
          status: o.get("--status")?.[0],
          kind: "story",
        }),
      );
    } else if (id === "taskMove") {
      const moved = tasks.move(
          work,
          Number(args[0]),
          args[1],
          o.get("--evidence")?.[0],
          "cli",
          o.get("--confirmed")?.[0],
          session,
        ),
        all = tasks.list(work),
        task = all.find((t) => t.number === Number(args[0]))!,
        story =
          task.story === null
            ? undefined
            : all.find((t) => t.number === task.story);
      result = withNext(moved, [
        openStatus(task) &&
          !task.record.why &&
          `Why is empty: ${commandExample("taskNote", task.number, "--why")}`,
        story &&
          task.status === taskWorkingStatus &&
          taskStatusRules[story.status].unstarted &&
          `Move Story #${story.number} to ${taskWorkingStatus} too: ${commandExample("taskMove", `${story.number} ${taskWorkingStatus}`, "--evidence")}`,
        story &&
          !openStatus(task) &&
          openStatus(story) &&
          !all.some((t) => t.story === story.number && openStatus(t)) &&
          `All Tasks of Story #${story.number} are closed. Check its acceptance criteria and close it: ${cliName} task ${story.number}`,
        task.record.type === "qa" &&
          task.status === taskWorkingStatus &&
          `What to check is in checks of ${cliName} task ${task.number}. Move them to a checklist and check them one by one`,
        !openStatus(task) &&
          !all.some(openStatus) &&
          `No Task is open. If every acceptance criterion of the goal is checked, set ${cliName} work status done and tell the person.`,
      ]);
    } else if (id === "taskOrder") {
      const before = o.get("--before")?.[0],
        after = o.get("--after")?.[0];
      if ((before === undefined) === (after === undefined))
        fail("Use one of --before M or --after M");
      result = tasks.order(work, Number(args[0]), {
        before: before === undefined ? undefined : Number(before),
        after: after === undefined ? undefined : Number(after),
      });
    } else if (id === "taskFlag")
      result = tasks.flag(work, Number(args[0]), args[1], session);
    else if (id === "taskSend")
      result = tasks.send(
        work,
        Number(args[0]),
        args[1],
        o.get("--confirmed")?.[0],
        taskNumber(o.get("--story")) ?? undefined,
      );
    else if (id === "taskFind")
      result = tasks.find(args[0], o.get("--changed")?.[0]);
    else if (id === "update") result = update(join(__dirname, "../../.."));
    else if (id === "dailyPicture") {
      const request = dataPaths(dirname(database)).dailyPictureRequest,
        path = dataPaths(dirname(database)).dailyPicture,
        asked = Date.now();
      writeFileSync(request, "");
      for (let i = 0; i < 60 && result === undefined; i++) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
        if (existsSync(path) && statSync(path).mtimeMs >= asked)
          result = { path };
      }
      rmSync(request, { force: true });
      if (result === undefined)
        fail(
          "Did not receive the daily report picture. The Jipsa app must be running",
        );
    } else if (id.startsWith("daily")) {
      if (o.has("--doc")) docs.locate(o.get("--doc")![0]);
      if (work)
        for (const values of o.values())
          values.forEach((value, i) => (values[i] = taskLinksOf(value, work)));
      const daily = new DailyReport(repo),
        agent = row?.agent ?? "claude",
        place = {
          after: o.get("--after")?.[0],
          first: yes(o, "--first"),
        },
        look = {
          ...(o.has("--color") ? { color: o.get("--color")![0] } : {}),
          ...(o.has("--marker") ? { marker: o.get("--marker")![0] } : {}),
          ...(o.has("--width") ? { width: o.get("--width")![0] } : {}),
        },
        put = (kind: Parameters<DailyReport["put"]>[1], body: object) =>
          daily.put(
            agent,
            kind,
            args[0],
            { title: o.get("--title")?.[0] ?? "", ...look, body },
            place,
            session || null,
          );
      result =
        id === "daily"
          ? daily.read()
          : id === "dailyNew"
            ? daily.start(agent, session || null)
            : id === "dailyNote"
              ? put("note", {
                  text: o.get("--text")?.[0] ?? "",
                  big: o.get("--big")?.[0] ?? "",
                })
              : id === "dailyList"
                ? put(
                    "list",
                    daily.list(
                      o.get("--column") ?? [],
                      o.get("--row") ?? [],
                      o.get("--show")?.[0],
                      o.get("--doc")?.[0],
                    ),
                  )
                : id === "dailyBoard"
                  ? put(
                      "board",
                      daily.board(
                        work,
                        o.get("--column") ?? [],
                        pairs(o.get("--card")),
                        pairs(o.get("--item")),
                      ),
                    )
                  : id === "dailyTimes"
                    ? put("times", daily.times(o.get("--slot") ?? []))
                    : id === "dailyCalendar"
                      ? put(
                          "calendar",
                          daily.calendar(
                            o.get("--day") ?? [],
                            o.get("--month")?.[0],
                          ),
                        )
                      : id === "dailyRow"
                        ? daily.row(args[0], {
                            add: o.get("--add"),
                            set: o.get("--set"),
                            remove: o.get("--remove"),
                          })
                        : id === "dailyMove"
                          ? daily.move(args[0], place, look)
                          : daily.remove(args[0]);
    } else if (id === "notify")
      result = { notified: new Workspace(repo).notify(session, args[0]).text };
    else if (id === "taskCopy")
      result = withNext(tasks.copy(work, args[1], Number(args[0])), [
        "The original card stays in its Work. So the same work is not done in two places, tell the person if that card should be closed.",
      ]);
    else if (id === "taskLink" || id === "taskUnlink")
      result = tasks.link(
        work,
        Number(args[0]),
        args[1],
        Number(args[2]),
        id === "taskLink",
      );
    else if (id === "taskNote") {
      const images = taskImageFiles(dirname(database)),
        pictures = pairs(o.get("--image")).map(([file, title]) => {
          const { ext, bytes } = checkedImage(
            fromFile(file, (path) => readFileSync(path)),
            file,
          );
          return { name: images.name(ext), bytes, title };
        });
      const noted: Data = repo.transaction(() => {
        const saved = tasks.note(
          work,
          Number(args[0]),
          {
            title: o.get("--title")?.[0],
            why: o.get("--why")?.[0],
            criteria: o.get("--criteria")?.join("\n"),
            confirmed: o.get("--confirmed")?.[0],
            did: o.get("--did")?.[0],
            results: resultFlags.flatMap((flag) =>
              (o.get(flag) ?? []).flatMap((value, i, all) =>
                i % 2
                  ? []
                  : [{ line: value, state: flag.slice(2), text: all[i + 1] }],
              ),
            ),
            see: o.get("--see"),
            deploy_note: o.get("--deploy-note"),
            answer: o.get("--answer")?.[0],
            question: o.get("--question")?.[0],
            prs: o.get("--pr"),
            pr_states: pairs(o.get("--pr-state")),
            note: o.get("--note")?.[0],
            append: o.get("--append"),
            plan: pairs(o.get("--plan")).map(([heading, text]) => ({
              heading,
              text,
            })),
            docs: o.get("--doc"),
            links: pairs(o.get("--link")).map(([url, title]) => {
              const document = documentLinkPattern.exec(url)?.[1];
              if (document)
                fail(
                  `Attach Jipsa documents with --doc, not --link: --doc ${document}`,
                );
              if (taskLinkPattern.test(url))
                fail(
                  `Link a card with ${cliName} task link N WORK M (another Work) or --related M (same Work), not --link`,
                );
              return { url, title };
            }),
            images: pictures.map(({ name, title }) => ({ file: name, title })),
            related: o.get("--related")?.map(Number),
            prs_remove: o.get("--pr-remove"),
            refs_remove: o.get("--ref-remove"),
            related_remove: o.get("--related-remove"),
            important: yes(o, "--important"),
            story: taskNumber(o.get("--story")),
            subtasks: o.get("--subtask"),
            subtasksDone: o.get("--subtask-done"),
            subtasksRemoved: o.get("--subtask-remove"),
            type: o.get("--type")?.[0],
            target: taskNumber(o.get("--target")),
            due: o.get("--due")?.[0],
            ticket: o.get("--ticket")?.[0],
            merged: o.get("--merged"),
          },
          session,
        );
        for (const { name, bytes } of pictures) images.save(name, bytes);
        return saved;
      });
      const close =
        readyToClose(tasks.read(work, Number(args[0])), tasks.list(work)) &&
        `Every acceptance criterion is answered as met. Close it now without asking: ${commandExample("taskMove", `${noted.number} done`, "--evidence")}`;
      result = withNext(noted, [close]);
      const waiting = o.get("--merged")?.some((value) => value !== "none")
        ? deploys
            .candidates()
            .find((c) => c.work_id === work && c.number === Number(args[0]))
        : undefined;
      if (waiting) {
        const open = deploys.all().filter((d) => d.closed_at === null),
          services = waiting.services
            .map((s) => `--service ${s.service}`)
            .join(" ");
        result = withNext(noted, [
          close,
          `This merge is not in any deploy yet. In this answer, ask the person "Which deploy should this merge go in?". Once answered, add it like this (use the commit written on the card, and write a service that must ship after another service as service:earlier-service): ${
            open.length
              ? open
                  .map(
                    (d) =>
                      `${cliName} deploy add "${d.name}" ${waiting.number} ${services}`,
                  )
                  .join(" or ")
              : `${cliName} deploy add "MM-DD deploy" ${waiting.number} ${services} --date YYYY-MM-DD`
          }`,
        ]);
      } else if (o.get("--pr") && taskReviewsPr(noted.record))
        result = withNext(noted, [
          close,
          `This is a review card. When you approve, record it with ${cliName} task note N --pr-state URL approved. If you only requested changes or left comments, leave it open. Do not follow the merge, and close the card only when the person says so.`,
        ]);
      else if (o.get("--pr") && !noted.record?.merged?.length)
        result = withNext(noted, [
          close,
          `When the PR is merged, record ${cliName} task note N --pr-state URL merged, and for a deployed service also --merged service@merge-commit (only --pr-state for repositories that are not deployed, such as proto or shared libraries). Then PR status shows it as merged and it appears in candidates of deploy list. If this Work uses deploys, ask the person which deploy to put it in. If the PR is closed, record --pr-state URL closed; if reverted, reverted.`,
        ]);
    } else if (id === "deployList")
      result = {
        ...deploys.list(work || null),
        candidates: deploys.candidates(),
      };
    else if (id === "deployAdd") {
      const added = deploys.add(
        work || null,
        args[1] === undefined ? null : Number(args[1]),
        {
          name: args[0],
          services: o.get("--service")!.map(serviceSpec),
          planned_on: o.get("--date")?.[0],
          note: o.get("--note")?.[0],
          link: o.get("--link")?.[0],
          why: o.get("--why")?.[0],
        },
      );
      const others = added.open.filter((name) => name !== added.deploy),
        open = work
          ? deploys.list(work).deploys.find((d) => d.name === added.deploy)
          : undefined;
      result = withNext(added, [
        added.created &&
          others.length > 0 &&
          `Created a new deploy "${added.deploy}". Open deploys: ${others.join(", ")}. If it is the same deploy, add it again under that name.`,
        !!open && orderHint(added.deploy, open, work),
        !!open &&
          afterOutside(open.items, deployed(open)).length > 0 &&
          `${afterOutside(open.items, deployed(open)).join(", ")}, written as services that ship first, are not in this deploy yet. Add their cards to this deploy too and the arrows connect.`,
      ]);
    } else if (id === "deployMark" && args[1] === "all")
      result = deploys.markAll(deploys.named(args[0]), args[2]);
    else if (
      id === "deployMark" &&
      !looseDeployKeyPattern.test(args[1]) &&
      !/^[0-9]+$/.test(args[1])
    )
      result = deploys.markServices(deploys.named(args[0]), [args[1]], args[2]);
    else if (id === "deployMark") {
      const loose = looseDeployKeyPattern.exec(args[1]);
      if (!loose && !work)
        fail(
          "Mark card items from a conversation of their Work. Write items without a card like L1",
        );
      result = deploys.mark(
        deploys.named(args[0]),
        [
          loose
            ? { work_id: "", number: Number(loose[1]) }
            : { work_id: work, number: Number(args[1]) },
        ],
        args[2],
      );
    } else if (id === "deployClose")
      result = deploys.close(deploys.named(args[0]), {
        note: o.get("--note")?.[0],
        confirmed: o.get("--confirmed")?.[0],
      });
    else if (id === "deployReopen") result = deploys.reopen(args[0]);
    else if (id === "deployWhy") {
      if (!work)
        fail("Write the order reason from a conversation of that Work");
      result = deploys.why(deploys.named(args[0]), work, args[1]);
    } else if (id === "deployDate")
      result = deploys.date(deploys.named(args[0]), args[1]);
    else if (id === "deployRemove") {
      const loose = looseDeployKeyPattern.exec(args[1]);
      if (!loose && !/^[0-9]+$/.test(args[1]))
        fail(
          `Give the item to remove as a card number or the key of an item without a card (such as L1): ${args[1]}`,
        );
      if (!loose && !work)
        fail(
          "Remove card items from a conversation of their Work. Write items without a card like L1",
        );
      const left = deploys.leave(
        deploys.named(args[0]),
        loose ? "" : work,
        Number(loose ? loose[1] : args[1]),
        o.get("--why")?.[0],
      );
      result = withNext(left, [
        left.waited &&
          `${left.waited.join(", ")}, written as services that ship first, left this deploy. The services set to ship after them keep the written order but now show as free to ship at any time. If the order is still needed, add the cards of those services to this deploy again; then the arrows connect.`,
      ]);
    } else if (id === "deployDelete")
      result = deploys.remove(args[0], o.get("--confirmed")?.[0]);
    else if (id === "deployRename")
      result = deploys.rename(deploys.named(args[0]), args[1]);
    else if (id === "deployTag") {
      if (args[0] !== "on" && args[0] !== "off")
        fail("Use deploy tag on or deploy tag off");
      result = deploys.tag(work, args[0] === "on");
    } else if (id === "ticket")
      result = new Workspace(repo).linkTicket(work, args[0]);
    else if (id === "ref")
      result = new Workspace(repo).addReference(work, reference(args[0]));
    else if (id === "tagAdd" || id === "tagRemove")
      result = /^\d+$/.test(args[0])
        ? {
            number: Number(args[0]),
            tags: tasks.tag(work, Number(args[0]), args[1], id === "tagAdd"),
          }
        : docs.tag(work, args[0], args[1], id === "tagAdd");
    else if (id === "refRemove") {
      const space = new Workspace(repo),
        removed = reference(args[0]);
      if (
        !JSON.parse(space.work(work).references_json).some(
          (item: Data) =>
            item.kind === removed.kind && item.value === removed.value,
        )
      )
        fail("Not in the references of this Work: " + args[0], "NOT_FOUND");
      result = space.removeReference(work, removed);
    } else if (id === "conversationRename" || id === "conversationMark") {
      if (!session)
        fail(
          "Cannot find this conversation. Use this inside a Jipsa conversation",
        );
      const space = new Workspace(repo),
        { title, mark } = (
          id === "conversationRename"
            ? space.renameSession({
                session,
                session_version: space.session(session).version,
                title: args[0],
              })
            : space.markSession({ session, mark: args[0] })
        ).session;
      result = { title, mark };
    } else if (id === "conversationMove" || id === "conversationLeave") {
      if (!session)
        fail(
          "Cannot find this conversation. Use this inside a Jipsa conversation",
        );
      const space = new Workspace(repo),
        target = id === "conversationMove" ? namedWork(repo, args[0]) : null;
      space.moveSession(
        session,
        space.session(session).version,
        target?.id ?? null,
      );
      result = target
        ? {
            work: target.title,
            next: `Moved this conversation to the Work ${target.title}. ${cliName} commands now handle that Work. ${readWorkAgain}`,
          }
        : {
            work: null,
            next: `Removed this conversation from its Work. It is now a conversation without a Work. If you need a board or Work documents, ask the person and put it in a Work with ${cliName} work new or ${cliName} conversation move.`,
          };
    } else if (id === "continue")
      result = continueInWork(
        repo,
        row ??
          fail(
            "Cannot find this conversation. Use this inside a Jipsa conversation",
          ),
        args[0],
        fromFile(o.get("--summary")![0], (path) => readFileSync(path, "utf8")),
        o.get("--doc") ?? [],
        (o.get("--task") ?? []).map(Number),
        o.get("--confirmed")?.[0],
      );
    else if (id === "agentList" || id === "agentDone") {
      const s =
          row ??
          fail(
            "Cannot find this conversation. Use this inside a Jipsa conversation",
          ),
        workspace = new Workspace(repo);
      result =
        id === "agentList"
          ? { agents: workspace.runningAgents(s.id) }
          : workspace.endAgent(s.id, args[0]);
    } else if (id === "memoAdd")
      result = memoPlaced(
        new Workspace(repo).saveMemo(
          {
            content: args[0],
            ...(o.has("--name") ? { name: o.get("--name")![0] } : {}),
            ...(o.has("--remind") ? { remind_on: o.get("--remind")![0] } : {}),
            ...memoTable(o),
            ...memoTarget(
              o.get("--to")?.[0] ?? (row ? "conversation" : undefined),
              work,
              session,
            ),
          },
          "ai",
        ).note,
      );
    else if (id === "memoList") {
      const other = o.has("--work")
        ? namedWork(repo, o.get("--work")![0]).id
        : null;
      result = new Workspace(repo)
        .notes()
        .filter(
          (memo) =>
            openMemo(memo) &&
            (other
              ? !memo.session_id && memo.work_id === other
              : memoInReach(memo, work, session)),
        )
        .map(memoView);
    } else if (id === "memoRead") {
      const wanted = memoLinkPattern.exec(args[0])?.[1] ?? args[0];
      result = memoView(
        new Workspace(repo).notes().find((memo) => memo.id === wanted) ??
          fail("Memo not found", "NOT_FOUND"),
      );
    } else if (
      id === "memoAttach" ||
      id === "memoDone" ||
      id === "memoRemind" ||
      id === "memoEdit" ||
      id === "memoDelete"
    ) {
      const space = new Workspace(repo),
        memo =
          space
            .notes()
            .find(
              (item) => item.id === args[0] && memoInReach(item, work, session),
            ) ??
          fail(
            "This memo cannot be handled from this conversation",
            "NOT_FOUND",
          );
      const editing = id === "memoEdit";
      result =
        id === "memoDelete"
          ? space.deleteMemo(memo.id, dirname(database), "ai")
          : id === "memoDone"
            ? memoView(
                space.memoState({
                  id: memo.id,
                  version: memo.version,
                  status: memoDone,
                }).note,
              )
            : memoPlaced(
                space.saveMemo(
                  {
                    id: memo.id,
                    version: memo.version,
                    content: editing ? args[1] : memo.content,
                    ...(editing
                      ? {
                          ...(o.has("--name")
                            ? { name: o.get("--name")![0] }
                            : {}),
                          ...memoTable(o),
                        }
                      : id === "memoRemind"
                        ? { remind_on: args[1] === "none" ? null : args[1] }
                        : memoTarget(args[1], work)),
                  },
                  "ai",
                ).note,
              );
    } else if (id === "macroList") result = { macros: repo.listMacros() };
    else if (id === "sectionList")
      result = {
        sections: new WorkSections(repo, () => fail("")).list(work),
      };
    else if (id === "sectionDelete")
      result = {
        ...new WorkSections(repo, () => fail("")).delete(args[0], work),
        deleted: args[0],
      };
    else if (id === "sectionAdd" || id === "sectionEdit") {
      const sections = new WorkSections(repo, () => fail("")),
        given = (name: string) => o.get(name)?.[0],
        before =
          id === "sectionEdit"
            ? (sections.list(work).find((s) => s.id === args[0]) ??
              fail("칸을 찾을 수 없습니다", "NOT_FOUND"))
            : undefined,
        command = given("--command"),
        started = Date.now(),
        env = { ...process.env };
      delete env.ELECTRON_RUN_AS_NODE;
      const run =
        command === undefined
          ? null
          : runCommandNow(command, process.cwd(), env);
      let section;
      try {
        section = sections.save(
          work,
          {
            id: before?.id,
            name: before ? (given("--name") ?? before.name) : args[0],
            about: given("--about") ?? before?.about,
            minutes: given("--every")
              ? Number(given("--every"))
              : before?.minutes,
            command,
            cwd: process.cwd(),
          },
          run,
        );
      } catch (error) {
        const shown = run && !run.failed && run.out.trim().slice(0, 500);
        if (!shown) throw error;
        fail(
          english((error as Error).message) +
            "\nThe command printed:\n" +
            shown,
        );
      }
      result = withNext({ section, took_ms: Date.now() - started }, [
        !section!.approved &&
          "It is off until the person turns it on. Tell them it is under this Work in the left list, and that 'Turn on' (in the Korean app: '켜기') there shows this result and the command.",
      ]);
    } else if (id === "macroDelete") {
      deleteUserMacro(repo, args[0]);
      result = { deleted: args[0] };
    } else if (id === "macroAdd" || id === "macroEdit") {
      const before =
          id === "macroEdit" ? readUserMacro(repo, args[0]) : undefined,
        given = (name: string) => o.get(name)?.[0];
      const context = given("--context");
      if (context !== undefined && context !== "yes" && context !== "no")
        fail("--context takes yes or no");
      result = {
        macro: saveUserMacro(repo, {
          id: before?.id,
          title:
            id === "macroAdd" ? args[0] : (given("--name") ?? before!.title),
          description: given("--description") ?? before?.description ?? "",
          instruction: given("--instruction") ?? before?.instruction,
          include_context:
            context === undefined
              ? (before?.include_context ?? false)
              : context === "yes",
        }),
      };
    } else fail(usage());
    console.log(JSON.stringify(result));
  }
} catch (error) {
  const failure = errorResult(error);
  console.log(
    JSON.stringify({
      error: { ...failure, message: english(failure.message) },
    }),
  );
  process.exitCode = 2;
} finally {
  repo?.close();
}
