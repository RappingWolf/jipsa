import {
  $,
  button,
  element,
  error,
  exposeToScripts,
  listing,
  rpc,
  selected,
} from "../common.js";
import { sessionTitle } from "../conversations/names.js";
import { hasOpenDeploy, workDeployTags } from "../deploys/index.js";
import {
  sendNeedsConfirmation,
  sentWithParent,
  taskClosed,
} from "../packages/tasks/shared.js";
import {
  workBriefMaxLength,
  workStatusNames,
  workStatusRules,
  workStatuses,
  workTitleMaxLength,
} from "../packages/works/shared.js";
import { documentWork, refreshDocuments } from "../documents/index.js";
import { latestDocuments } from "../documents/status.js";
import { documentSendable } from "../packages/documents/shared.js";
import { t, uiLanguage } from "../i18n.js";
import {
  insertIntoConversation,
  insertMacroShortcut,
} from "../macros/index.js";
import {
  navigationAction,
  navigationAttach,
  navigationMenu,
  navigationOrder,
  navigationStored,
  orderedSessions,
  toggleStored,
} from "../navigation.js";
import { showTaskBoard } from "../tasks/index.js";
import { selectSession } from "../terminal/index.js";
import {
  appendHiddenSessions,
  clearSelection,
  draw,
  listedSessions,
  openNew,
  refresh,
  sessionButton,
} from "../workspace.js";
import { ago, date, shortTime } from "../time.js";
import { drawConversationCounts } from "../conversations/running.js";
import { openAttachSession } from "../conversations/attach.js";
export let selectedWork = null;
export function chooseWork(workId) {
  selectedWork = workId;
  draw();
}
let workFiles = [];
export const collapsedWorks = new Set(
  navigationStored("jipsa.works.collapsed"),
);
let worksFolded = localStorage.getItem("jipsa.works.collapsed") !== null;
let completedWorksExpanded = false;
let pausedWorksExpanded = false;
$("work-search").placeholder = t("업무·이슈 검색");
$("work-search").setAttribute("aria-label", $("work-search").placeholder);
$("work-search").oninput = () => drawWorks();
export const workStatusText = (status) => t(workStatusNames[status]);
function workStatusMenu(work, trigger = "⋯") {
  const controls = navigationMenu(t("업무 상태") + " · " + work.title, trigger);
  controls.menu.dataset.work = work.id;
  controls.menu.dataset.version = work.version;
  for (const status of workStatuses) {
    const action = navigationAction(
      controls.menu,
      workStatusText(status),
      async () => {
        try {
          await rpc("work_status", {
            work_id: work.id,
            version: work.version,
            status,
          });
        } finally {
          await refresh();
        }
      },
    );
    action.setAttribute("role", "menuitemradio");
    action.setAttribute("aria-checked", String(work.status === status));
  }
  return controls;
}
export function drawWorks() {
  if (!worksFolded && listing.works?.length) {
    worksFolded = true;
    const current =
      selectedWork || listing.sessions.find((s) => s.id === selected)?.work_id;
    for (const work of listing.works)
      if (work.id !== current) collapsedWorks.add(work.id);
  }
  localStorage.setItem(
    "jipsa.works.collapsed",
    JSON.stringify([...collapsedWorks]),
  );
  const query = $("work-search").value.trim().toLowerCase();
  const works = navigationOrder(
    listing.works || [],
    "jipsa.works.order",
  ).filter(
    (work) =>
      !query ||
      [work.title, ...work.tickets, work.references_json]
        .join("\n")
        .toLowerCase()
        .includes(query),
  );
  const previousDocuments = $("work-document-list");
  $("work-list").replaceChildren();
  const completed = works.filter((work) => work.status === "done");
  const archive = element("details", undefined, "completed-works");
  archive.id = "completed-works";
  archive.open =
    !!query ||
    completedWorksExpanded ||
    completed.some(
      (work) =>
        work.id === selectedWork ||
        listing.sessions.some(
          (s) => s.id === selected && s.work_id === work.id,
        ),
    );
  archive.ontoggle = () => {
    completedWorksExpanded = archive.open;
  };
  archive.append(
    element("summary", t("완료된 업무") + " · " + completed.length),
  );
  const paused = works.filter((work) => work.status === "paused");
  const shelf = element("details", undefined, "paused-works");
  shelf.id = "paused-works";
  shelf.open =
    !!query ||
    pausedWorksExpanded ||
    paused.some(
      (work) =>
        work.id === selectedWork ||
        listing.sessions.some(
          (s) => s.id === selected && s.work_id === work.id,
        ),
    );
  shelf.ontoggle = () => {
    pausedWorksExpanded = shelf.open;
  };
  shelf.append(element("summary", t("보류 중") + " · " + paused.length));
  const activeWork =
    selectedWork || listing.sessions.find((s) => s.id === selected)?.work_id;
  for (const work of works) {
    const host =
      work.status === "done"
        ? archive
        : work.status === "paused"
          ? shelf
          : $("work-list");
    const sessions = orderedSessions(
      listedSessions().filter((s) => !s.hidden && s.work_id === work.id),
    );
    const expanded = !collapsedWorks.has(work.id);
    const row = element("div", undefined, "work-row");
    const toggle = button(
      "",
      () => {
        if (expanded) collapsedWorks.add(work.id);
        else collapsedWorks.delete(work.id);
        drawWorks();
      },
      "fold",
    );
    toggle.setAttribute("aria-label", work.title);
    toggle.setAttribute("aria-expanded", String(expanded));
    const item = button(
      work.title,
      () => {
        chooseWork(work.id);
        $("task-board-title").focus();
      },
      "item" + (selectedWork === work.id ? " selected" : ""),
    );
    item.title = work.title;
    const status = workStatusMenu(work, workStatusText(work.status));
    status.more.className = "state-badge work-state " + work.status;
    const add = button("＋", () => openNew(work.id), "work-add");
    add.title = t("이 업무로 새 대화");
    add.setAttribute("aria-label", add.title + " · " + work.title);
    const { menu, more } = navigationMenu(t("업무 메뉴") + " · " + work.title);
    navigationAction(menu, t("업무 이름 바꾸기"), () => openWorkRename(work));
    navigationAction(menu, t("기존 대화 연결"), () =>
      openAttachSession(work.id),
    );
    if (hasOpenDeploy(work.id)) {
      const tag = navigationAction(menu, t("배포 태그 보이기"), async () => {
        await rpc("deploy_tag", {
          work_id: work.id,
          show: !work.show_deploy_tag,
        });
        await refresh();
      });
      tag.setAttribute("role", "menuitemcheckbox");
      tag.setAttribute("aria-checked", String(!!work.show_deploy_tag));
      tag.title = t("이 업무의 왼쪽 태그만 바뀝니다.");
    }
    const live = sessions.filter((s) => s.runtime === "running");
    const remove = navigationAction(menu, t("업무 지우기…"), async () => {
      const { counts } = await rpc("work_delete", { work_id: work.id });
      if (
        !confirm(
          t("이 업무를 통째로 지울까요?") +
            "\n" +
            work.title +
            "\n\n" +
            t("함께 지워지는 것") +
            ": " +
            [
              [t("대화"), counts.sessions],
              [t("카드"), counts.tasks],
              [t("문서"), counts.documents],
              [t("메모"), counts.memos],
            ]
              .map(([name, count]) => name + " " + count)
              .join(" · ") +
            "\n" +
            t(
              "되돌릴 수 없습니다. Claude·Codex가 자기 폴더에 둔 대화 파일은 그대로 남습니다.",
            ),
        )
      )
        return;
      await rpc("work_delete", { work_id: work.id, sure: true });
      if (sessions.some((s) => s.id === selected)) clearSelection();
      if (selectedWork === work.id) selectedWork = null;
      await refresh();
    });
    remove.disabled = !!live.length;
    if (live.length)
      remove.title = t("이 업무의 대화를 모두 종료한 뒤 지울 수 있습니다");
    row.append(toggle, item);
    if (!expanded && live.some((s) => s.activity?.state === "waiting"))
      row.append(element("span", t("내 차례"), "work-live turn"));
    else if (!expanded && live.length)
      row.append(
        element("span", "●".repeat(Math.min(3, live.length)), "work-live"),
      );
    if (work.tickets.length)
      row.append(element("span", work.tickets.join(" · "), "work-tickets"));
    if (work.tasks.total) {
      const count = element(
        "span",
        t("완료") + " " + work.tasks.done + "/" + work.tasks.total,
        "work-task-count",
      );
      count.title = t("완료 Task / 전체 Task(백로그·취소 제외)");
      row.append(count);
    }
    const used = Math.max(
      0,
      ...sessions.map((s) => s.last_used_at || s.launched_at || s.created),
    );
    const recent = element("span", "· " + ago(used), "work-recent");
    recent.title = date(used);
    row.append(
      status.more,
      ...(used ? [recent] : []),
      status.menu,
      add,
      more,
      menu,
    );
    row.dataset.work = work.id;
    if (!query)
      navigationAttach(row, menu, {
        key: "jipsa.works.order",
        group: "works." + work.status,
        id: work.id,
        ids: works.filter((w) => w.status === work.status).map((w) => w.id),
      });
    const card = element(
      "div",
      undefined,
      "work-card" + (work.id === activeWork ? " active" : ""),
    );
    card.append(row);
    const tags = workDeployTags(work);
    if (tags) card.append(tags);
    host.append(card);
    if (expanded) {
      const children = element("div", undefined, "work-sessions");
      children.dataset.work = work.id;
      children.append(
        element("div", t("대화") + " · " + sessions.length, "nav-group-label"),
      );
      for (const session of sessions) children.append(sessionButton(session));
      if (!listedSessions().some((s) => s.work_id === work.id))
        children.append(element("p", t("연결된 대화 없음"), "muted"));
      appendHiddenSessions(children, work.id, work.title);
      const moves = listing.moves.filter((m) => m.from_work_id === work.id),
        moved = element("details", undefined, "hidden-sessions");
      moved.append(element("summary", t("옮긴 대화") + " · " + moves.length));
      if (moves.length) children.append(moved);
      for (const move of moves) {
        const to = listing.works.find((w) => w.id === move.to_work_id);
        moved.append(
          element(
            "p",
            sessionTitle(
              listing.sessions.find((s) => s.id === move.session_id),
            ) +
              " → " +
              (!to
                ? t("업무에서 뺌")
                : move.continued_as
                  ? uiLanguage === "en"
                    ? "continued in " + to.title
                    : to.title + "에서 이어 감"
                  : uiLanguage === "en"
                    ? "moved to " + to.title
                    : to.title + "로 옮김") +
              " · " +
              shortTime(move.moved_at),
            "muted session-move",
          ),
        );
      }
      if (work.id === activeWork) {
        const kept = documentWork === work.id && previousDocuments;
        const documentsOpen = !navigationStored(
          "jipsa.documents.collapsed",
        ).includes(work.id);
        const label = button(
          kept?.previousElementSibling?.textContent || t("업무 문서"),
          () => {
            toggleStored("jipsa.documents.collapsed", work.id);
            drawWorks();
          },
          "nav-group-label",
        );
        label.setAttribute("aria-expanded", String(documentsOpen));
        children.append(label);
        const documents = kept || element("div");
        documents.id = "work-document-list";
        documents.hidden = !documentsOpen;
        children.append(documents);
      }
      card.append(children);
    }
  }
  if (paused.length) $("work-list").append(shelf);
  if (completed.length) $("work-list").append(archive);
  drawConversationCounts();
  showTaskBoard((listing.works || []).find((w) => w.id === selectedWork));
  refreshDocuments().catch(error);
}
$("work-title").maxLength =
  $("work-rename-name").maxLength =
  $("link-work-title").maxLength =
    workTitleMaxLength;
$("work-request").maxLength = $("link-work-brief").maxLength =
  workBriefMaxLength;
$("new-work").onclick = () => {
  $("work-form").reset();
  workFiles = [];
  $("work-file-list").replaceChildren();
  $("work-dialog").showModal();
};
const keepWorkWriting = () =>
  ([$("work-title"), $("work-request"), $("work-links")].some((box) =>
    box.value.trim(),
  ) ||
    workFiles.length > 0) &&
  !confirm(t("저장하지 않은 변경을 버릴까요?"));
$("work-cancel").onclick = () => {
  if (!keepWorkWriting()) $("work-dialog").close();
};
$("work-dialog").addEventListener("cancel", (event) => {
  if (keepWorkWriting()) event.preventDefault();
});
$("work-files").onclick = async () => {
  try {
    workFiles = [
      ...new Set([...workFiles, ...(await window.jipsa.chooseWorkFiles())]),
    ];
    drawWorkFiles();
  } catch (e) {
    error(e);
  }
};
function drawWorkFiles() {
  $("work-file-list").replaceChildren();
  for (const path of workFiles) {
    const row = element("li", path + " ");
    row.append(
      button(t("제거"), () => {
        workFiles = workFiles.filter((p) => p !== path);
        drawWorkFiles();
      }),
    );
    $("work-file-list").append(row);
  }
}
$("work-form").onsubmit = async (event) => {
  event.preventDefault();
  $("work-save").disabled = true;
  try {
    const references = [
      ...workFiles.map((value) => ({ kind: "file", value })),
      ...$("work-links")
        .value.split("\n")
        .map((v) => v.trim())
        .filter(Boolean)
        .map((value) => ({ kind: "link", value })),
    ];
    const result = await rpc("create_work", {
      title: $("work-title").value,
      brief: $("work-request").value,
      references,
    });
    chooseWork(result.work.id);
    $("work-dialog").close();
    await refresh();
  } catch (e) {
    error(e);
  } finally {
    $("work-save").disabled = false;
  }
};
function openWorkRename(work) {
  $("work-rename-name").value = work.title;
  $("work-rename-form").onsubmit = async (event) => {
    event.preventDefault();
    try {
      await rpc("rename_work", {
        work_id: work.id,
        version: work.version,
        title: $("work-rename-name").value,
      });
      $("work-rename-dialog").close();
      await refresh();
    } catch (e) {
      error(e);
    }
  };
  $("work-rename-dialog").showModal();
}
$("work-rename-cancel").onclick = () => $("work-rename-dialog").close();

export function openLinkWork(session, make = false) {
  const select = $("link-work-select"),
    moving = !!session.work_id;
  $("link-work-heading").textContent = t(
    moving ? "다른 업무로 옮기기" : "업무에 연결",
  );
  $("link-work-note").textContent = t(
    moving
      ? "옮기면 이 대화의 jipsa가 바로 그 업무를 다룹니다. Task·문서·배포 항목은 지금 업무에 남고, 지금 업무에는 옮긴 기록이 남습니다."
      : "연결하면 jipsa와 AI 매크로를 바로 쓸 수 있습니다. 실행 중인 대화에는 안내를 다시 읽으라는 글을 입력칸에 넣습니다.",
  );
  $("link-work-submit").textContent = t(moving ? "옮기기" : "연결");
  select.replaceChildren(
    ...(listing.works || [])
      .filter(
        (work) =>
          workStatusRules[work.status].pickable && work.id !== session.work_id,
      )
      .map((work) => new Option(work.title, work.id)),
    new Option(t("새 업무 만들기"), ""),
  );
  const fresh = () => {
    $("link-work-new").hidden = select.value !== "";
    $("link-work-title").required = $("link-work-brief").required =
      select.value === "";
  };
  select.onchange = fresh;
  if (make) select.value = "";
  fresh();
  $("link-work-title").value = make ? session.title || "" : "";
  $("link-work-brief").value = "";
  $("link-work-form").onsubmit = async (event) => {
    event.preventDefault();
    try {
      const workId =
        select.value ||
        (
          await rpc("create_work", {
            title: $("link-work-title").value,
            brief: $("link-work-brief").value,
            references: [],
          })
        ).work.id;
      await rpc(moving ? "move_session_work" : "link_session_work", {
        session: session.id,
        session_version: session.version,
        work_id: workId,
      });
      $("link-work-dialog").close();
      await refresh();
      if (session.runtime === "running") {
        await selectSession(session.id);
        await insertMacroShortcut("guide");
      }
    } catch (e) {
      error(e);
    }
  };
  $("link-work-dialog").showModal();
}
$("link-work-cancel").onclick = () => $("link-work-dialog").close();

export async function openContinueWork(session) {
  const [{ documents }, { tasks }] = await Promise.all([
      rpc("document_list", { work_id: session.work_id }),
      rpc("task_list", { work_id: session.work_id }),
    ]),
    open = tasks.filter((task) => task.kind !== "story" && !taskClosed(task)),
    picks = open.filter((task) => !sentWithParent(task, open)),
    choices = (host, items) => {
      host.hidden = !items.length;
      host.replaceChildren(
        host.querySelector("legend"),
        ...items.map(([value, text]) => {
          const box = element("input"),
            label = element("label", text);
          box.type = "checkbox";
          box.value = value;
          label.prepend(box);
          return label;
        }),
      );
    };
  $("continue-work-select").replaceChildren(
    ...(listing.works || [])
      .filter(
        (work) =>
          workStatusRules[work.status].pickable && work.id !== session.work_id,
      )
      .map((work) => new Option(work.title, work.id)),
  );
  choices(
    $("continue-work-documents"),
    latestDocuments(documents)
      .filter(documentSendable)
      .map((doc) => [doc.document_id, doc.name]),
  );
  choices(
    $("continue-work-tasks"),
    picks.map((task) => [
      task.number,
      (task.important ? "★ " : "") + "#" + task.number + " " + task.title,
    ]),
  );
  $("continue-work-form").onsubmit = async (event) => {
    event.preventDefault();
    try {
      const quote = (value) => "'" + value.replaceAll("'", "'\\''") + "'",
        ticked = (id) =>
          [...$(id).querySelectorAll("input:checked")].map((box) => box.value),
        numbers = ticked("continue-work-tasks"),
        work = $("continue-work-select").selectedOptions[0].textContent,
        command = [
          "jipsa continue",
          $("continue-work-select").value,
          "--summary FILE",
          ...ticked("continue-work-documents").map((id) => "--doc " + id),
          ...numbers.map((number) => "--task " + number),
          ...(picks.some(
            (task) =>
              numbers.includes(String(task.number)) &&
              sendNeedsConfirmation(task, tasks),
          )
            ? [
                "--confirmed " +
                  quote(
                    uiLanguage === "en"
                      ? "The person picked these Tasks in the continue dialog"
                      : "사람이 이어 가기 창에서 넘길 Task로 고름",
                  ),
              ]
            : []),
        ].join(" ");
      $("continue-work-dialog").close();
      await insertIntoConversation(
        session.work_id,
        session.id,
        listing.sessions.find((item) => item.id === session.id)?.runtime ===
          "running",
        uiLanguage === "en"
          ? `Continue this work in a new conversation in the ${work} work. Write the decisions, what was done, what remains and the context the new conversation needs to a file and show that summary in this conversation. Only after the person approves it or you have applied their edits, put its path in place of FILE and run: ${command}`
          : `이 대화의 일을 ${work} 업무의 새 대화로 이어 갑니다. 정한 것, 한 일, 남은 일과 새 대화가 알아야 할 맥락을 요약해 파일로 쓰고, 그 요약을 대화에 보여 주세요. 사람이 그대로 두라고 하거나 고친 내용을 반영한 뒤에만 FILE 자리에 그 경로를 넣어 실행하세요: ${command}`,
      );
    } catch (e) {
      error(e);
    }
  };
  $("continue-work-dialog").showModal();
}
$("continue-work-cancel").onclick = () => $("continue-work-dialog").close();

exposeToScripts(
  { chooseWork },
  {
    collapsedWorks: () => collapsedWorks,
    selectedWork: () => selectedWork,
  },
);
