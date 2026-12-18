import {
  $,
  button,
  element,
  error,
  exposeToScripts,
  listing,
  rpc,
} from "../common.js";
import { agentOptions } from "./names.js";
import { defaultAgent } from "../packages/agents/shared.js";
import { activeDocumentWork } from "../documents/index.js";
import { t } from "../i18n.js";
import { selectSession } from "../terminal/index.js";
import { recentConversation, refresh, startFolder } from "../workspace.js";
import { date } from "../time.js";
let attachingWork = null,
  attachFiles = [];
export let attachingSession = false;
$("conversation-attach").onclick = (event) => {
  event.preventDefault();
  event.stopPropagation();
  openAttachSession(activeDocumentWork());
};
export function openAttachSession(workId) {
  const work = listing.works.find((w) => w.id === workId);
  if (!work) return;
  attachingWork = work.id;
  $("attach-form").reset();
  attachFiles = [];
  $("attach-file-list").replaceChildren();
  $("attach-work").textContent = work.title;
  $("attach-agent").value = recentConversation(work.id)?.agent || defaultAgent;
  $("attach-cwd").value = startFolder(work.id);
  $("attach-error").hidden = true;
  $("attach-dialog").showModal();
  $("attach-provider-id").focus();
  drawAttachRecent().catch(error);
}
async function drawAttachRecent() {
  const agent = $("attach-agent").value,
    cwd = $("attach-cwd").value;
  $("attach-recent").replaceChildren();
  if (!cwd.trim()) return;
  const { conversations } = await rpc("recent_conversations", { agent, cwd });
  if (agent !== $("attach-agent").value || cwd !== $("attach-cwd").value)
    return;
  $("attach-recent").replaceChildren(
    element(
      "small",
      conversations.length
        ? t("이 폴더의 최근 대화 · 누르면 ID가 채워집니다")
        : t("이 폴더에서 찾은 대화가 없습니다"),
    ),
    ...conversations.map((c) => {
      const pick = button(date(c.at) + " · " + (c.first || c.id), () => {
        $("attach-provider-id").value = c.id;
      });
      pick.title = c.id;
      return pick;
    }),
  );
}
$("attach-agent").replaceChildren(...agentOptions());
$("attach-agent").addEventListener("change", () =>
  drawAttachRecent().catch(error),
);
$("attach-cwd").addEventListener("change", () =>
  drawAttachRecent().catch(error),
);
function closeAttachDialog() {
  if (!attachingSession) $("attach-dialog").close();
}
$("attach-cancel").onclick = closeAttachDialog;
$("attach-dialog").oncancel = (event) => {
  if (attachingSession) event.preventDefault();
};
$("attach-directory").onclick = async () => {
  try {
    const path = await window.jipsa.chooseDirectory($("attach-cwd").value);
    if (path) {
      $("attach-cwd").value = path;
      await drawAttachRecent();
    }
  } catch (e) {
    $("attach-error").textContent = t(e.message);
    $("attach-error").hidden = false;
  }
};
$("attach-files").onclick = async () => {
  try {
    attachFiles = [
      ...new Set([...attachFiles, ...(await window.jipsa.chooseWorkFiles())]),
    ];
    drawAttachFiles();
  } catch (e) {
    $("attach-error").textContent = t(e.message);
    $("attach-error").hidden = false;
  }
};
function drawAttachFiles() {
  $("attach-file-list").replaceChildren(
    ...attachFiles.map((path) => {
      const row = element("li", path + " ");
      row.append(
        button(t("제거"), () => {
          attachFiles = attachFiles.filter((p) => p !== path);
          drawAttachFiles();
        }),
      );
      return row;
    }),
  );
}
$("attach-form").onsubmit = async (event) => {
  event.preventDefault();
  if (attachingSession) return;
  attachingSession = true;
  const controls = [
    ...$("attach-form").querySelectorAll("input,select,button,textarea"),
  ];
  for (const control of controls) control.disabled = true;
  $("attach-error").hidden = true;
  try {
    const agent = $("attach-agent").value;
    const providerId = $("attach-provider-id").value.trim().toLowerCase();
    const latest = await rpc("list");
    const existing = latest.sessions.find(
      (s) =>
        s.agent === agent &&
        s.provider_session_id?.toLowerCase() === providerId,
    );
    if (existing?.work_id && existing.work_id !== attachingWork) {
      const from =
        latest.works.find((w) => w.id === existing.work_id)?.title ||
        existing.work_id;
      if (
        !confirm(
          from +
            " → " +
            $("attach-work").textContent +
            "\n" +
            t(
              "이 대화를 선택한 업무로 이동할까요? 기존 업무의 문서는 이동하지 않습니다.",
            ),
        )
      )
        return;
    }
    const result = await rpc("attach_session", {
      agent,
      provider_session_id: providerId,
      cwd: $("attach-cwd").value,
      work_id: attachingWork,
      ...(existing
        ? {
            session_version: existing.version,
            previous_work_id: existing.work_id ?? null,
          }
        : {}),
    });
    for (const reference of [
      ...attachFiles.map((value) => ({ kind: "file", value })),
      ...$("attach-links")
        .value.split("\n")
        .map((v) => v.trim())
        .filter(Boolean)
        .map((value) => ({ kind: "link", value })),
    ])
      await rpc("work_reference_add", { work_id: attachingWork, reference });
    $("attach-dialog").close();
    await refresh();
    await selectSession(result.session.id);
  } catch (e) {
    $("attach-error").textContent = t(e.message);
    $("attach-error").hidden = false;
  } finally {
    attachingSession = false;
    for (const control of controls) control.disabled = false;
  }
};
exposeToScripts({}, { attachingSession: () => attachingSession });
