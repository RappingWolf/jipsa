import {
  $,
  button,
  element,
  error,
  exposeToScripts,
  listing,
  notice,
  rpc,
} from "../common.js";
import { agentName, sessionTitle } from "./names.js";
import { conversationTitleMaxLength } from "../packages/conversations/shared.js";
import { activeDocumentWork } from "../documents/index.js";
import { t } from "../i18n.js";
import { selectSession } from "../terminal/index.js";
import { refresh, startFolder } from "../workspace.js";
import { date } from "../time.js";
let attachingWork = null,
  attachFiles = [],
  picked = null;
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
  picked = null;
  $("attach-error").hidden = true;
  $("attach-dialog").showModal();
  $("attach-provider-id").focus();
  drawAttachRecent().catch(error);
}
async function drawAttachRecent() {
  $("attach-recent").replaceChildren();
  const { conversations } = await rpc("recent_conversations", {});
  $("attach-recent").replaceChildren(
    element(
      "small",
      conversations.length
        ? t("최근 대화 · 눌러서 고르기")
        : t("이 컴퓨터에서 찾은 대화가 없습니다"),
    ),
    ...conversations.map((c) => {
      const known = listing.sessions.find(
        (s) => s.provider_session_id?.toLowerCase() === c.id.toLowerCase(),
      );
      const pick = button("", () => {
        picked = c;
        $("attach-provider-id").value = c.id;
        for (const row of $("attach-recent").querySelectorAll("button"))
          row.classList.toggle("on", row === pick);
      });
      pick.append(
        element(
          "span",
          (known && sessionTitle(known)) || c.title || c.first || c.id,
        ),
        element(
          "small",
          [agentName(c.agent), c.cwd.split(/[\\/]/).pop(), date(c.at)]
            .filter(Boolean)
            .join(" · "),
        ),
      );
      pick.title = c.cwd + "\n" + c.id;
      return pick;
    }),
  );
}
function closeAttachDialog() {
  if (!attachingSession) $("attach-dialog").close();
}
$("attach-cancel").onclick = closeAttachDialog;
$("attach-dialog").oncancel = (event) => {
  if (attachingSession) event.preventDefault();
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
    const providerId = $("attach-provider-id").value.trim().toLowerCase();
    const found =
      picked?.id.toLowerCase() === providerId
        ? picked
        : (await rpc("find_conversation", { id: providerId })).found;
    if (!found) throw Error("이 컴퓨터에서 이 ID의 대화를 찾지 못했습니다");
    const agent = found.agent;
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
    for (const reference of [
      ...attachFiles.map((value) => ({ kind: "file", value })),
      ...$("attach-links")
        .value.split("\n")
        .map((v) => v.trim())
        .filter(Boolean)
        .map((value) => ({ kind: "link", value })),
    ])
      await rpc("work_reference_add", { work_id: attachingWork, reference });
    const result = await rpc("attach_session", {
      agent,
      provider_session_id: providerId,
      cwd: found.cwd || startFolder(attachingWork),
      work_id: attachingWork,
      title:
        (found.title || found.first || "")
          .split("\n")[0]
          .trim()
          .slice(0, conversationTitleMaxLength) || undefined,
      ...(existing
        ? {
            session_version: existing.version,
            previous_work_id: existing.work_id ?? null,
          }
        : {}),
    });
    $("attach-dialog").close();
    await refresh();
    await selectSession(result.session.id);
    notice(t("대화를 연결했습니다"));
  } catch (e) {
    $("attach-error").textContent = t(e.message);
    $("attach-error").hidden = false;
  } finally {
    attachingSession = false;
    for (const control of controls) control.disabled = false;
  }
};
exposeToScripts({}, { attachingSession: () => attachingSession });
