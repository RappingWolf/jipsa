import {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  Menu,
  protocol,
  shell,
} from "electron";
import { execFile } from "node:child_process";
import { delimiter, join, resolve } from "node:path";
import { homedir } from "node:os";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  statSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { SqliteRepository, staleBackups } from "../../../packages/persistence";
import {
  Workspace,
  type WorkspaceRequest,
  DocumentList,
  DocumentStatus,
  WorkDocuments,
  WorkingCopies,
  DocumentDrawings,
  sendDocument,
  WorkTasks,
  WorkDeploys,
  DailyReport,
  replyOnTask,
  stepBoardAsk,
  composeMacroPrompt,
  macroCatalog,
  WorkSections,
  seedMacroExamplesFile,
  macroPrompt,
  readUserMacro,
  saveUserMacro,
  deleteUserMacro,
  isHtmlDocument,
  memoImages,
  taskImageFiles,
  dataPaths,
  installedBuild,
  updateFailure,
  resumeUpdate,
  newerBuild,
  openNewerBuild,
} from "../../../packages/application";
import { AgentRuntime } from "./runtime";
import {
  mac,
  runCommand,
  windows,
  windowsBuilds,
} from "../../../packages/platform";
import { interactiveEnvironment } from "../../../packages/terminal";
import {
  codexHistory,
  executable,
  modelOptions,
  toolPath,
  validateModelSelection,
} from "../../../packages/agents";
import {
  ActivityRecords,
  TranscriptActivity,
  findConversation,
  latestConversations,
} from "../../../packages/activity";
import { askFork } from "./ask";
import {
  AppError,
  Data,
  Request,
  errorResult,
  fail,
  checkedImage,
  jipsaLinkStart,
  requests,
  required,
  validateRequest,
} from "../../../packages/contracts";
import { CloseCoordinator } from "./close";
import { LastOpen } from "./last-open";
import { terminalLinkTarget } from "./links";
import { documentFrame } from "./document-frame";
import { workCommandDirectory } from "./work-command";
const root = resolve(__dirname, "../../..");
const dataDir =
  process.env.JIPSA_DATA_DIR ??
  join(homedir(), app.isPackaged ? ".jipsa" : ".jipsa-dev");
app.setPath("userData", dataDir);
protocol.registerSchemesAsPrivileged([
  { scheme: "jipsa-doc", privileges: { standard: true, secure: true } },
]);
let window: BrowserWindow | null = null,
  allowQuit = false,
  closing = false;
const languagePath = join(dataDir, "language.json");
function savedLanguage() {
  try {
    const saved = JSON.parse(readFileSync(languagePath, "utf8"));
    if (["ko", "en"].includes(saved)) return saved;
  } catch {}
  return app.getLocale().startsWith("ko") ? "ko" : "en";
}
async function start() {
  const installed = app.isPackaged || !!process.env.JIPSA_APPS;
  if (windows && installed && openNewerBuild(join(root, ".."))) {
    app.exit(0);
    return;
  }
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  const resumed = installed && resumeUpdate(join(root, ".."));
  if (resumed === true) {
    app.exit(0);
    return;
  }
  if (windows && installed) {
    app.setAppUserModelId("Jipsa");
    app.on("will-quit", () => {
      const next = newerBuild(join(root, ".."));
      if (next) app.relaunch({ execPath: next, args: process.argv.slice(1) });
    });
    const launcher = join(windowsBuilds(), "..", "Jipsa.exe");
    if (
      app.isPackaged &&
      !process.env.JIPSA_APPS &&
      resolve(process.execPath, "../..") === windowsBuilds() &&
      existsSync(launcher)
    ) {
      shell.writeShortcutLink(
        join(
          app.getPath("appData"),
          "Microsoft/Windows/Start Menu/Programs/Jipsa.lnk",
        ),
        {
          target: launcher,
          icon: launcher,
          iconIndex: 0,
          appUserModelId: "Jipsa",
        },
      );
      const pinned = join(
        app.getPath("appData"),
        "Microsoft/Internet Explorer/Quick Launch/User Pinned/TaskBar",
      );
      for (const name of existsSync(pinned) ? readdirSync(pinned) : [])
        try {
          const link = shell.readShortcutLink(join(pinned, name));
          if (
            link.target.toLowerCase() === launcher.toLowerCase() &&
            link.appUserModelId !== "Jipsa"
          )
            shell.writeShortcutLink(join(pinned, name), "update", {
              ...link,
              appUserModelId: "Jipsa",
            });
        } catch {}
    }
  }
  await app.whenReady();
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  try {
    rmSync(join(dataDir, "document-html"), { recursive: true, force: true });
  } catch {}
  const dbPath = join(dataDir, "work.db");
  let language = savedLanguage();
  const tr = (ko: string, en: string) => (language === "ko" ? ko : en);
  const repo = new SqliteRepository(dbPath);
  const untilChange = <T>(read: () => T) => {
    let mark = "",
      value: T;
    return () => {
      const now = repo.changeMark();
      if (now !== mark) {
        value = read();
        mark = now;
      }
      return value;
    };
  };
  const forCurrentWork = <T>(read: (work: string) => T) => {
    let last: { work: string; get: () => T } | undefined;
    return (data: Data) => {
      const work = required(data, "work_id");
      if (last?.work !== work)
        last = { work, get: untilChange(() => read(work)) };
      return last.get();
    };
  };
  if (repo.backup)
    await Promise.allSettled(
      staleBackups(dbPath).map((file) => shell.trashItem(file)),
    );
  const records = new ActivityRecords(
    join(dataDir, "activity"),
    join(dataDir, "activity-settings.json"),
  );
  records.prune();
  setInterval(() => records.prune(), 6 * 3600000).unref();
  setInterval(() => {
    const request = dataPaths(dataDir).dailyPictureRequest;
    if (!window || !existsSync(request)) return;
    rmSync(request, { force: true });
    window.webContents.executeJavaScript("dailyPicture()").then(
      (url: string) =>
        writeFileSync(
          dataPaths(dataDir).dailyPicture,
          Buffer.from(url.split(",")[1], "base64"),
        ),
      () => {},
    );
  }, 1000).unref();
  app.on("will-quit", () => records.flush());
  const claudeFile = join(dataDir, "claude-settings.json");
  let claudeSettings = { idle_compaction: true };
  try {
    claudeSettings = {
      idle_compaction:
        JSON.parse(readFileSync(claudeFile, "utf8")).idle_compaction !== false,
    };
  } catch {}
  const lastOpen = new LastOpen(
    join(dataDir, "last-open.json"),
    () => runtime.runningSessions(),
    10000,
  );
  const runtime = new AgentRuntime(
    repo,
    () => {
      lastOpen.sync();
      window?.webContents.send("jipsa:sessions-changed");
    },
    (runtime, work, changed, session) =>
      workCommandDirectory(
        runtime,
        work,
        dbPath,
        join(root, "apps/cli/index.js"),
        process.execPath,
        changed,
        session,
      ),
    {
      claude: (event) => records.claude(event),
      idle: (session) => records.idle(session),
      codex: (message) => records.codex(message),
      capture: () => records.settings().capture,
      continued: (session) => activity.continued(session),
      unstarted: (session) => activity.unstarted(session),
      moved: (from, to) => records.move(from, to),
    },
    () => claudeSettings.idle_compaction,
    dataDir,
    async (session) =>
      (
        await dialog.showMessageBox(window!, {
          type: "question",
          title: "Jipsa",
          message: tr(
            "이 대화는 Claude 백그라운드에서 아직 돌고 있어 여기서 열 수 없습니다.",
            "This conversation is still running in a Claude background session, so it cannot open here.",
          ),
          detail:
            (session.title ? session.title + "\n\n" : "") +
            tr(
              "백그라운드 세션을 끝낼까요? 일하는 중이었다면 그 차례는 끊깁니다. 끝낸 뒤 대화를 다시 열면 이어집니다.",
              "End the background session? If it was working, that turn is cut off. Open the conversation again afterwards to continue.",
            ),
          buttons: [tr("취소", "Cancel"), tr("끝내기", "End it")],
          defaultId: 0,
          cancelId: 0,
          noLink: true,
        })
      ).response === 1,
    () => service,
  );
  const activity: TranscriptActivity = new TranscriptActivity(
    undefined,
    records,
    (thread) =>
      codexHistory(executable("codex"), thread, {
        ...process.env,
        PATH: toolPath().join(delimiter),
      }),
    (session) => service.agentEnds(session.id),
  );
  const service: Workspace = new Workspace(repo, runtime, activity);
  const daily = new DailyReport(repo);
  const documents = new WorkDocuments(repo);
  const copies = new WorkingCopies(repo, dataPaths(dataDir).workingCopies);
  const pictures = memoImages(dataDir);
  const memo = (id: string) =>
    service.notes().find((note) => note.id === id) ??
    fail("메모를 찾을 수 없습니다", "NOT_FOUND");
  const drawings = new DocumentDrawings(repo);
  protocol.handle("jipsa-doc", (request) => {
    const [, work, id, version] = new URL(request.url).pathname.split("/");
    return new Response(
      documentFrame(mac, documents.read(work, id, Number(version)).content),
      {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "content-security-policy":
            "default-src 'none'; img-src data: blob:; media-src data:; style-src 'unsafe-inline'; font-src data:; script-src 'unsafe-inline'",
        },
      },
    );
  });
  const progress = new DocumentStatus(repo);
  const documentList = new DocumentList(repo);
  const tasks = new WorkTasks(repo);
  const allTasks = untilChange(() => tasks.allTasks());
  const activeTasks = untilChange(() => tasks.activeTasks(allTasks()));
  const deploys = new WorkDeploys(repo);
  const sections = new WorkSections(repo, ({ command, cwd, work_id }) => {
    const env = interactiveEnvironment(process.env),
      commands = workCommandDirectory(
        "section-" + work_id,
        work_id,
        dbPath,
        join(root, "apps/cli/index.js"),
        process.execPath,
      );
    return runCommand(command, cwd, {
      ...env,
      PATH: [commands, ...toolPath(env.PATH)].join(delimiter),
    });
  });
  sections.purge();
  setInterval(() => sections.next().catch(() => {}), 5000).unref();
  const sectionList = untilChange(() => sections.list());
  const local: Record<
    Exclude<Request, WorkspaceRequest>,
    (data: Data) => unknown
  > = {
    section_list: () => ({ sections: sectionList() }),
    section_approve: (data) => sections.approve(data),
    section_run: (data) => sections.refresh(data.id),
    section_delete: (data) => sections.delete(data.id),
    section_restore: (data) => sections.restore(data.id),
    activity_settings: (data) =>
      data.capture === undefined ? records.settings() : records.configure(data),
    app_update: () =>
      new Promise((done, failed) =>
        execFile(
          process.execPath,
          [join(root, "apps/cli/index.js"), dbPath, "", "update"],
          {
            env: {
              ...process.env,
              PATH: toolPath().join(delimiter),
              ELECTRON_RUN_AS_NODE: "1",
            },
            windowsHide: true,
          },
          (error, printed) => {
            try {
              const result = JSON.parse(printed);
              if (result.error)
                failed(
                  new AppError(
                    result.error.code,
                    updateFailure(result.error.message),
                  ),
                );
              else done(result);
            } catch {
              failed(error ?? new Error(printed));
            }
          },
        ),
      ),
    claude_settings: (data) => {
      if (data.idle_compaction !== undefined) {
        claudeSettings = { idle_compaction: data.idle_compaction !== false };
        writeFileSync(claudeFile, JSON.stringify(claudeSettings), {
          mode: 0o600,
        });
      }
      return claudeSettings;
    },
    recent_conversations: () => ({ conversations: latestConversations() }),
    find_conversation: (data) => ({
      found: findConversation(required(data, "id")),
    }),
    macro_list: (data) => {
      seedMacroExamplesFile(
        repo,
        data.language,
        join(dataDir, "macro-examples.json"),
      );
      return { macros: macroCatalog(data.language, repo) };
    },
    macro_compose: (data) => ({
      prompt: composeMacroPrompt(data.text, data.references, data.language),
    }),
    macro_read: (data) => ({
      macro: readUserMacro(repo, required(data, "id"), data.language),
    }),
    macro_save: (data) => ({ macro: saveUserMacro(repo, data) }),
    macro_delete: (data) => {
      deleteUserMacro(repo, required(data, "id"));
      return {};
    },
    macro_prepare: (data) => macroPrompt(repo, data),
    work_reference_add: (data) =>
      service.addReference(required(data, "work_id"), data.reference),
    work_reference_remove: (data) =>
      service.removeReference(required(data, "work_id"), data.reference),
    task_list: forCurrentWork((work) => ({ tasks: tasks.list(work) })),
    task_linked: (data) => ({
      linked: tasks.linked(required(data, "work_id"), data.number),
    }),
    task_link: (data) =>
      tasks.link(
        required(data, "work_id"),
        data.number,
        required(data, "other_work_id"),
        data.other_number,
        data.add === true,
      ),
    memo_delete: (data) => {
      return service.deleteMemo(memo(required(data, "id")).id, dataDir);
    },
    daily_read: () => daily.read(),
    daily_order: (data) => daily.order(data.ids, data.side === true),
    daily_check: (data) =>
      daily.check(required(data, "id"), data.row, data.done === true),
    daily_enter: (data) =>
      daily.enter(required(data, "id"), data.row, data.value),
    daily_width: (data) => {
      daily.move(required(data, "id"), {}, { width: data.width });
      return daily.read();
    },
    work_delete: (data) =>
      service.deleteWork(required(data, "work_id"), data.sure, dataDir, repo),
    session_delete: (data) =>
      service.deleteSession(required(data, "session"), dataDir),
    memo_images: () => ({ images: pictures.byMemo() }),
    memo_image: (data) => ({ url: pictures.url(data.file) }),
    memo_image_add: (data) => ({
      file: pictures.add(memo(required(data, "id")).id, data.bytes),
    }),
    memo_image_remove: (data) => {
      pictures.remove(memo(required(data, "id")).id, data.file);
      return {};
    },
    task_attention: untilChange(() => ({
      tasks: tasks.attention(activeTasks()),
    })),
    task_due: untilChange(() => ({ tasks: tasks.due(activeTasks()) })),
    task_backlog: untilChange(() => ({ tasks: tasks.backlog(activeTasks()) })),
    task_in_progress: untilChange(() => ({
      tasks: tasks.inProgress(activeTasks()),
    })),
    pr_progress: untilChange(() => {
      const states = deploys.prStates(allTasks());
      return { tasks: deploys.progress(states), states };
    }),
    task_recent: (data) => ({
      tasks: tasks.recent(data.since, data.until, data.wide),
    }),
    task_find: (data) => tasks.find(data.query),
    said_list: () => ({ said: activity.said(repo.rows("sessions")) }),
    document_favorites: untilChange(() => ({
      documents: documentList.favorites(),
    })),
    task_image: (data) => ({ url: taskImageFiles(dataDir).url(data.file) }),
    deploy_list: untilChange(() => ({
      deploys: deploys.all(allTasks()),
      candidates: deploys.candidates(allTasks()),
    })),
    deploy_mark: (data) =>
      data.all
        ? deploys.markAll(required(data, "deploy"), data.state)
        : data.services
          ? deploys.markServices(
              required(data, "deploy"),
              data.services,
              data.state,
            )
          : deploys.mark(required(data, "deploy"), data.items, data.state),
    deploy_add_loose: (data) =>
      deploys.addLooseTo(required(data, "deploy"), data),
    deploy_close: (data) =>
      deploys.close(required(data, "deploy"), {
        confirmed: data.confirmed === true,
      }),
    deploy_tag: (data) =>
      deploys.tag(required(data, "work_id"), data.show === true),
    deploy_date: (data) =>
      deploys.date(required(data, "deploy"), data.date, data.before),
    deploy_leave: (data) =>
      deploys.leave(
        required(data, "deploy"),
        data.work_id ?? "",
        Number(data.number),
      ),
    deploy_delete: (data) =>
      deploys.remove(required(data, "deploy"), data.confirmed === true),
    deploy_rename: (data) =>
      deploys.rename(required(data, "deploy"), data.name, data.before),
    deploy_why: (data) =>
      deploys.why(
        required(data, "deploy"),
        required(data, "work_id"),
        data.why,
        data.before,
      ),
    step_board_ask: async (data) => {
      const { session, prompt } = stepBoardAsk(repo, data, (s) =>
        activity.file(s),
      );
      return { answer: await askFork(session, prompt) };
    },
    task_reply: (data) => replyOnTask(tasks, required(data, "work_id"), data),
    task_add: (data) => ({
      task: tasks.add(required(data, "work_id"), {
        ...data,
        title: data.title,
        important: data.important === true,
      }),
    }),
    task_edit: (data) => ({
      task: tasks.edit(
        required(data, "work_id"),
        data.number,
        data.version,
        data,
      ),
    }),
    task_place: (data) => ({
      task: tasks.place(required(data, "work_id"), data.number, data),
    }),
    document_status: (data) => ({
      progress: progress.list(data.work_id, data.document_id),
    }),
    document_status_save: (data) => ({
      progress: progress.record(
        data.work_id,
        data.document_id,
        data.version,
        data.status,
        data.evidence,
        data.revision,
        "user",
      ),
    }),
    document_compare: (data) => ({
      comparison: documents.compare(
        required(data, "work_id"),
        required(data, "document_id"),
        data.base_version,
        data.version,
      ),
    }),
    document_list: forCurrentWork((work) => documentList.forWork(work)),
    document_refs: (data) =>
      documents.setRefs(
        required(data, "work_id"),
        required(data, "document_id"),
        data.refs,
      ),
    document_folder: (data) => ({
      folder: documents.moveToFolder(
        required(data, "work_id"),
        required(data, "document_id"),
        data.folder,
      ),
    }),
    document_send: (data) =>
      sendDocument(
        repo,
        required(data, "work_id"),
        required(data, "document_id"),
        required(data, "to_work_id"),
        data.mode,
      ),
    document_locate: (data) => ({
      work_id: documents.locate(required(data, "document_id")),
    }),
    document_tag: (data) =>
      documents.tag(
        required(data, "work_id"),
        required(data, "document_id"),
        data.tag,
        data.add === true,
      ),
    document_favorite: (data) =>
      documents.favorite(
        required(data, "work_id"),
        required(data, "document_id"),
        data.on === true,
      ),
    document_notes: (data) => ({
      notes: documents.notes(data.work_id, data.document_id),
    }),
    document_note_save: (data) => ({
      note: documents.saveNote(
        data.work_id,
        data.document_id,
        data.version,
        data.text,
        data.quote,
        data.id,
        data.anchor,
      ),
    }),
    document_note_delete: (data) => {
      documents.deleteNote(data.work_id, data.document_id, data.id);
      return {};
    },
    document_notes_resolve: (data) => {
      documents.resolveNotes(
        data.work_id,
        data.document_id,
        data.ids,
        data.resolved !== false,
      );
      return {};
    },
    document_notes_sent: (data) => {
      documents.markNotesSent(data.work_id, data.document_id, data.ids);
      return {};
    },
    document_notes_prepare: (data) =>
      documents.notesPrompt(
        data.work_id,
        data.document_id,
        data.ids,
        data.language,
      ),
    document_drawing: (data) =>
      drawings.read(
        required(data, "work_id"),
        required(data, "document_id"),
        data.version,
      ),
    document_drawing_save: (data) =>
      drawings.save(
        required(data, "work_id"),
        required(data, "document_id"),
        data.version,
        data.shapes,
      ),
    document_drawing_prepare: (data) =>
      drawings.prompt(
        required(data, "work_id"),
        required(data, "document_id"),
        data.version,
        data.marks,
        data.language,
      ),
    document_read: (data) => ({
      document: documents.read(data.work_id, data.kind, data.version),
    }),
    document_open: async (data) => {
      const doc = documents.read(
        required(data, "work_id"),
        required(data, "document_id"),
        data.version,
      );
      if (!isHtmlDocument(doc.name)) fail("HTML 문서만 브라우저에서 엽니다");
      const dir = join(dataDir, "document-html");
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const path = join(dir, doc.document_id + "-v" + doc.version + ".html");
      writeFileSync(path, doc.content, { mode: 0o600 });
      const error = await shell.openPath(path);
      if (error) fail(error);
      return {};
    },
    document_reveal: (data) => {
      shell.showItemInFolder(
        copies.checkout(
          documents.read(
            required(data, "work_id"),
            required(data, "document_id"),
          ),
        ).working_copy,
      );
      return {};
    },
  };
  const dispatch = async (action: Request, data: Data) => {
    if (closing && !requests[action].closing) fail("앱 종료 중입니다");
    return Object.hasOwn(local, action)
      ? local[action as keyof typeof local](data)
      : service.dispatch(action, data);
  };
  const build = readFileSync(join(root, "build-id"), "utf8").trim();
  const rendererPath = join(root, "apps/desktop/renderer/index.html");
  const stepBoardPath = join(root, "apps/desktop/renderer/step-board.html");
  const stepBoardWindows = new Map<string, BrowserWindow>();
  const stepBoardWindow = (event: Electron.IpcMainInvokeEvent) =>
    [...stepBoardWindows.values()].find(
      (w) =>
        event.sender === w.webContents &&
        event.senderFrame === w.webContents.mainFrame &&
        event.senderFrame?.url.startsWith(
          pathToFileURL(stepBoardPath).href + "?",
        ),
    );
  const documentWindows = new Map<string, BrowserWindow>();
  const documentWindow = (event: Electron.IpcMainInvokeEvent) =>
    [...documentWindows.values()].find(
      (w) =>
        event.sender === w.webContents &&
        event.senderFrame === w.webContents.mainFrame &&
        event.senderFrame?.url.startsWith(
          pathToFileURL(rendererPath).href + "?document=",
        ),
    );
  const sideWindow = () => {
    const side = new BrowserWindow({
      width: 960,
      height: 820,
      title: "Jipsa",
      show: false,
      webPreferences: {
        preload: join(root, "apps/desktop/preload/index.js"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    side.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    side.webContents.on("will-navigate", (event) => event.preventDefault());
    return side;
  };
  const valid = (event: Electron.IpcMainInvokeEvent) => {
    if (
      documentWindow(event) === undefined &&
      (event.sender !== window?.webContents ||
        event.senderFrame !== window.webContents.mainFrame ||
        event.senderFrame?.url !== pathToFileURL(rendererPath).href)
    )
      fail("허용되지 않은 화면", "UNAUTHORIZED");
  };
  ipcMain.handle("jipsa:come-forward", (event) => {
    valid(event);
    window?.show();
    window?.focus();
  });
  ipcMain.handle("jipsa:refocus", (event) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    owner?.blurWebView();
    owner?.focusOnWebView();
  });
  ipcMain.handle("jipsa:request", async (event, request: Data) => {
    try {
      const { action, data = {} } = request;
      validateRequest(action, data);
      const rules = requests[action];
      if (!stepBoardWindow(event) || !rules.stepBoard) valid(event);
      if (request.build !== build)
        fail("앱과 화면 버전이 다릅니다. 다시 실행하세요", "VERSION_MISMATCH");
      if (rules.files) {
        for (const ref of data.references ?? [data.reference]) {
          if (
            ref.kind === "file" &&
            (!selectedWorkFiles.has(ref.value) || !statSync(ref.value).isFile())
          )
            fail("파일 선택 버튼으로 참고자료를 선택하세요");
        }
      }
      if (action === "session") validateModelSelection(data);
      const value = await dispatch(action, { ...data, source: "ui", language });
      lastOpen.sync();
      return { ok: true, value };
    } catch (e) {
      return { ok: false, error: errorResult(e) };
    }
  });
  ipcMain.handle("jipsa:output", async (event, sid: string, cursor: number) => {
    try {
      valid(event);
      return { ok: true, data: await runtime.output(sid, cursor) };
    } catch (e) {
      return { ok: false, data: errorResult(e) };
    }
  });
  const selectedWorkFiles = new Set<string>();
  ipcMain.handle("jipsa:directory", async (event, path: unknown) => {
    valid(event);
    let defaultPath = homedir();
    if (typeof path === "string") {
      try {
        if (statSync(path).isDirectory()) defaultPath = path;
      } catch {}
    }
    const result = await dialog.showOpenDialog(window!, {
      defaultPath,
      properties: ["openDirectory"],
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });
  ipcMain.handle("jipsa:work-files", async (event) => {
    valid(event);
    const result = await dialog.showOpenDialog(window!, {
      properties: ["openFile", "multiSelections"],
    });
    for (const path of result.filePaths) selectedWorkFiles.add(path);
    return result.filePaths;
  });
  ipcMain.on("jipsa:build-now", (event) => {
    event.returnValue = installedBuild(join(root, "..")) || "dev";
  });
  ipcMain.on("jipsa:language-now", (event) => {
    event.returnValue = language;
  });
  ipcMain.on("jipsa:confirm", (event, message: string) => {
    event.returnValue =
      dialog.showMessageBoxSync(BrowserWindow.fromWebContents(event.sender)!, {
        type: "question",
        title: "Jipsa",
        message,
        buttons: [tr("확인", "OK"), tr("취소", "Cancel")],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      }) === 0;
  });
  ipcMain.handle("jipsa:language", (event, next: string) => {
    valid(event);
    if (!["ko", "en"].includes(next)) fail("지원하지 않는 언어입니다");
    writeFileSync(languagePath, JSON.stringify(next), { mode: 0o600 });
    language = next;
    applyMenu();
  });
  ipcMain.handle("jipsa:bootstrap", (event) => {
    if (!stepBoardWindow(event)) valid(event);
    return {
      build,
      agentModels: modelOptions(),
      cwd: service.lastFolder(),
      home: homedir(),
      lastOpen: lastOpen.atStart,
      updateFailed: resumed === "failed",
    };
  });
  ipcMain.handle("jipsa:forget-last-open", (event) => {
    valid(event);
    lastOpen.forget();
  });
  const saveAttachment = (sid: string, bytes: Uint8Array, ext: string) => {
    const dir = join(dataPaths(dataDir).attachments, sid);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const path = join(dir, randomUUID() + "." + ext);
    writeFileSync(path, bytes, { flag: "wx", mode: 0o600 });
    return path;
  };
  ipcMain.handle(
    "jipsa:image",
    async (event, sid: string, bytes: Uint8Array) => {
      valid(event);
      service.session(sid);
      const image = checkedImage(bytes);
      return { path: saveAttachment(sid, image.bytes, image.ext) };
    },
  );
  ipcMain.handle(
    "jipsa:capture",
    async (event, sid: string, rect: Electron.Rectangle) => {
      valid(event);
      service.session(sid);
      const area = Object.fromEntries(
        (["x", "y", "width", "height"] as const).map((k) => [
          k,
          Math.max(0, Math.round(Number(rect?.[k]) || 0)),
        ]),
      ) as unknown as Electron.Rectangle;
      if (!area.width || !area.height) fail("잘라 낼 영역이 비어 있습니다");
      const image = await event.sender.capturePage(area);
      return { path: saveAttachment(sid, image.toPNG(), "png") };
    },
  );
  ipcMain.handle(
    "jipsa:link-target",
    (event, uri: string, sid?: string, fragment?: string) => {
      valid(event);
      const target = terminalLinkTarget(
        uri,
        sid ? service.session(sid).cwd : undefined,
        fragment,
      );
      return "url" in target
        ? target
        : { path: target.path, folder: statSync(target.path).isDirectory() };
    },
  );
  ipcMain.handle(
    "jipsa:open",
    async (event, uri: string, sid?: string, reveal?: boolean) => {
      if (stepBoardWindow(event) && jipsaLinkStart.test(String(uri))) {
        window?.webContents.send("jipsa:link", uri);
        window?.show();
        window?.focus();
        return;
      }
      if (!stepBoardWindow(event) || !/^https?:\/\//i.test(String(uri)))
        valid(event);
      const target = terminalLinkTarget(
        uri,
        sid ? service.session(sid).cwd : undefined,
      );
      if ("url" in target) {
        await shell.openExternal(target.url);
        return;
      }
      if (reveal ?? target.reveal) {
        shell.showItemInFolder(target.path);
        return;
      }
      const error = await shell.openPath(target.path);
      if (error) fail(error);
    },
  );
  ipcMain.handle(
    "jipsa:step-board-window",
    async (event, sid: string, at?: number) => {
      valid(event);
      const session = service.session(sid);
      const open = stepBoardWindows.get(sid);
      if (open) {
        if (at !== undefined) {
          if (open.webContents.isLoading())
            open.webContents.once("did-finish-load", () =>
              open.webContents.send("jipsa:step-board-seek", at),
            );
          else open.webContents.send("jipsa:step-board-seek", at);
        }
        open.focus();
        return;
      }
      const stepBoard = sideWindow();
      stepBoardWindows.set(session.id, stepBoard);
      stepBoard.on("closed", () => stepBoardWindows.delete(session.id));
      await stepBoard.loadFile(stepBoardPath, {
        query: {
          session: session.id,
          ...(at !== undefined ? { at: String(at) } : {}),
        },
      });
      stepBoard.show();
    },
  );
  ipcMain.handle(
    "jipsa:document-window",
    async (
      event,
      work: string,
      id: string,
      version: number,
      session?: string | null,
    ) => {
      valid(event);
      const doc = documents.read(work, id, version);
      const open = documentWindows.get(doc.document_id);
      if (open) {
        open.focus();
        return;
      }
      const side = sideWindow();
      documentWindows.set(doc.document_id, side);
      side.on("closed", () => documentWindows.delete(doc.document_id));
      await side.loadFile(rendererPath, {
        query: {
          document: doc.document_id,
          ...(session ? { session } : {}),
        },
      });
      side.show();
    },
  );
  ipcMain.handle("jipsa:insert-main", (event, data: unknown) => {
    if (!documentWindow(event)) fail("허용되지 않은 화면", "UNAUTHORIZED");
    window?.webContents.send("jipsa:insert", data);
    window?.show();
    window?.focus();
  });
  const coordinator = new CloseCoordinator(
    () => runtime.runningSessions().length,
    async (count) => {
      const result = await dialog.showMessageBox(window!, {
        type: "question",
        title: tr("Jipsa 종료", "Quit Jipsa"),
        message: tr(
          `아직 종료되지 않은 세션이 ${count}개 있습니다.`,
          `${count} sessions are still running.`,
        ),
        detail: tr(
          "모두 종료하고 Jipsa를 닫을까요? 진행 중인 작업은 중단됩니다.",
          "Stop all sessions and quit Jipsa? Ongoing work will be interrupted.",
        ),
        buttons: [
          tr("취소", "Cancel"),
          tr("모두 종료하고 닫기", "Stop all and quit"),
        ],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      return result.response === 1;
    },
    async () => {
      closing = true;
      lastOpen.close();
      try {
        await runtime.shutdown();
        rmSync(dataPaths(dataDir).terminalCommands, {
          recursive: true,
          force: true,
        });
      } finally {
        repo.close();
      }
    },
  );
  const requestQuit = () => {
    void coordinator
      .request()
      .then((ok) => {
        if (ok) {
          allowQuit = true;
          app.quit();
        }
      })
      .catch(() => {
        allowQuit = true;
        app.quit();
      });
  };
  app.on("before-quit", (event) => {
    if (!allowQuit) {
      event.preventDefault();
      requestQuit();
    }
  });
  window = new BrowserWindow({
    width: 1440,
    height: 900,
    title: "Jipsa",
    show: false,
    webPreferences: {
      preload: join(root, "apps/desktop/preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  window.on("swipe", (_event, direction) => {
    if (direction === "left" || direction === "right")
      window?.webContents.send("jipsa:move", direction === "left" ? -1 : 1);
  });
  window.on("close", (event) => {
    if (!allowQuit) {
      event.preventDefault();
      requestQuit();
    }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event, url) => {
    if (url !== pathToFileURL(rendererPath).href) event.preventDefault();
  });
  let frozen: NodeJS.Timeout | undefined,
    redrawing = false;
  window.webContents.on("unresponsive", () => {
    if (frozen) return;
    frozen = setTimeout(
      () => {
        frozen = undefined;
        if (!window || window.isDestroyed()) return;
        redrawing = true;
        window.webContents.forcefullyCrashRenderer();
      },
      Number(process.env.JIPSA_FREEZE_REDRAW_MS) || 10000,
    );
  });
  window.webContents.on("responsive", () => {
    clearTimeout(frozen);
    frozen = undefined;
  });
  window.webContents.on("render-process-gone", () => {
    if (!redrawing || !window || window.isDestroyed()) return;
    redrawing = false;
    window.webContents.reload();
  });
  app.on("second-instance", () => {
    window?.show();
    window?.focus();
  });
  const applyMenu = () =>
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: "Jipsa",
          submenu: [
            {
              label: tr("Jipsa 종료", "Quit Jipsa"),
              accelerator: "CmdOrCtrl+Q",
              click: requestQuit,
            },
          ],
        },
        {
          label: tr("편집", "Edit"),
          submenu: [
            { role: "undo", registerAccelerator: mac },
            { role: "redo", registerAccelerator: mac },
            { type: "separator" },
            { role: "cut", registerAccelerator: mac },
            { role: "copy", registerAccelerator: mac },
            { role: "paste", registerAccelerator: mac },
            { role: "selectAll", registerAccelerator: mac },
          ],
        },
        {
          label: tr("보기", "View"),
          submenu: [
            { role: "reload", registerAccelerator: mac },
            { role: "zoomIn" },
            { role: "zoomOut" },
            { role: "resetZoom" },
          ],
        },
      ]),
    );
  applyMenu();
  await window.loadFile(rendererPath);
  window.show();
  if (windows) {
    window.setAlwaysOnTop(true);
    window.setAlwaysOnTop(false);
    window.focus();
  }
}
start().catch((error) => {
  dialog.showErrorBox(
    savedLanguage() === "ko" ? "Jipsa 시작 실패" : "Jipsa could not start",
    error.message,
  );
  app.exit(1);
});
