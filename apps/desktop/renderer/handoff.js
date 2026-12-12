import {
  $,
  button,
  element,
  exposeToScripts,
  listing,
  rpc,
  selected,
} from "./common.js";
import { sessionTitle } from "./conversations/names.js";
import { activeDocumentWork } from "./documents/index.js";
import { promptMaxLength } from "./packages/contracts/shared.js";
import { latestDocuments } from "./documents/status.js";
import { languageText, t } from "./i18n.js";
import { openMacros } from "./macros/index.js";
import {
  firstPromptEdited,
  nextPromptRequest,
  promptRequest,
  showWorkGuide,
} from "./conversations/first-message.js";
import { openNew, sessionSubmitting, updateModels } from "./workspace.js";
export let sessionHandoff = null;
const handoffDrafts = new Map();

export function configureSessionHandoff(source) {
  nextPromptRequest();
  sessionHandoff = source
    ? { source: { ...source }, preview: "", documents: [], loading: false }
    : null;
  $("session-handoff")?.remove();
  const previousPreview = $("handoff-full-prompt");
  if (previousPreview) {
    previousPreview.before($("prompt-label"), $("copy-prompt"));
    previousPreview.remove();
  }
  $("session-settings").open = !source;
  $("new-dialog").classList.toggle("continuation", !!source);
  $("session-work").disabled = !!source;
  $("dialog-title").textContent = source
    ? languageText("새 대화로 인계", "Hand off to a new conversation")
    : t("새 대화");
  $("start").textContent = source
    ? languageText(
        "확인한 인계 내용으로 시작",
        "Start with the reviewed handoff",
      )
    : t("대화 시작");
  if (!source) return;
  const state = sessionHandoff;
  const section = element("section", undefined, "session-handoff");
  section.id = "session-handoff";
  section.append(
    element(
      "p",
      languageText("이전 대화: ", "Previous conversation: ") +
        sessionTitle(source),
      "handoff-origin",
    ),
    element(
      "p",
      languageText(
        "기존 대화는 그대로 남습니다. 필요한 결정·완료한 일·남은 일·문서만 확인해 전달하세요.",
        "The previous conversation stays intact. Review the decisions, completed work, remaining work, and documents to carry over.",
      ),
      "muted",
    ),
  );
  if (source.work_id) {
    const request = button(
      languageText(
        "현재 AI에게 인계 내용 정리 요청",
        "Ask the current AI to prepare a handoff",
      ),
      async () => {
        if (selected !== source.id || activeDocumentWork() !== source.work_id)
          throw Error(
            languageText(
              "원래 대화를 선택한 뒤 다시 여세요",
              "Select the original conversation and reopen this dialog",
            ),
          );
        handoffDrafts.set(source.id, $("handoff-content").value);
        $("new-dialog").close();
        await openMacros("handoff");
      },
    );
    request.id = "handoff-request";
    section.append(
      request,
      element(
        "p",
        languageText(
          "지시를 확인해 CLI에 넣고 Enter를 누르세요. AI가 보고서를 등록하면 이 창을 다시 열어 가져올 수 있습니다.",
          "Review and insert the instruction, then press Enter in the CLI. Reopen this dialog after the AI saves the report.",
        ),
        "muted",
      ),
    );
    const label = element(
      "label",
      languageText("등록 문서에서 가져오기", "Import a saved document"),
    );
    const select = element("select");
    select.id = "handoff-document";
    select.add(new Option(languageText("문서 선택", "Choose a document"), ""));
    label.append(select);
    const load = button(languageText("원문 가져오기", "Import text"), () =>
      importHandoffDocument(state),
    );
    load.id = "handoff-import";
    load.disabled = true;
    select.onchange = () => {
      load.disabled = !select.value;
    };
    section.append(label, load);
  }
  const label = element(
    "label",
    languageText(
      `새 대화에 전달할 내용 · 최대 ${promptMaxLength.toLocaleString("en-US")}자`,
      `Context for the new conversation · up to ${promptMaxLength.toLocaleString("en-US")} characters`,
    ),
  );
  const content = element("textarea");
  content.id = "handoff-content";
  content.rows = 10;
  content.required = true;
  content.placeholder = languageText(
    "결정과 이유\n\n완료한 일과 검증 근거\n\n남은 일·미확인\n\n필요한 문서와 코드 위치\n\n다음에 할 일",
    "Decisions and reasons\n\nCompleted work and evidence\n\nRemaining and unverified work\n\nNeeded documents and code locations\n\nNext action",
  );
  content.value = handoffDrafts.get(source.id) || "";
  label.append(content);
  const count = element("p", "", "muted");
  count.id = "handoff-count";
  const message = element("p", "", "handoff-error");
  message.id = "handoff-error";
  message.setAttribute("role", "alert");
  message.hidden = true;
  const reviewedLabel = element("label", undefined, "handoff-review");
  const reviewed = element("input");
  reviewed.id = "handoff-reviewed";
  reviewed.type = "checkbox";
  reviewed.required = true;
  reviewedLabel.append(
    reviewed,
    document.createTextNode(
      languageText(
        "결정·완료·남은 일과 전달할 내용을 확인했습니다",
        "I reviewed the decisions, completed work, remaining work, and context",
      ),
    ),
  );
  content.oninput = () => {
    handoffDrafts.set(source.id, content.value);
    reviewed.checked = false;
    void refreshHandoffPrompt();
  };
  reviewed.onchange = () => {
    $("start").disabled =
      sessionSubmitting ||
      !reviewed.checked ||
      (!state.preview && !firstPromptEdited) ||
      state.loading;
  };
  section.append(label, count, message, reviewedLabel);
  $("session-settings").before(section);
  const preview = element("details", undefined, "handoff-full-prompt");
  preview.id = "handoff-full-prompt";
  preview.append(
    element(
      "summary",
      languageText(
        "업무 안내를 포함한 전체 첫 메시지 확인",
        "Review the full first message including Work guidance",
      ),
    ),
  );
  $("prompt-label").before(preview);
  preview.append($("prompt-label"), $("copy-prompt"));
  void refreshHandoffPrompt();
  if (source.work_id) void loadHandoffDocuments(state);
}

async function loadHandoffDocuments(state) {
  try {
    const result = await rpc("document_list", {
      work_id: state.source.work_id,
    });
    if (sessionHandoff !== state) return;
    state.documents = latestDocuments(result.documents).sort(
      (a, b) =>
        Number(b.kind === "report") - Number(a.kind === "report") ||
        b.created - a.created,
    );
    for (const doc of state.documents)
      $("handoff-document").add(
        new Option(doc.name + " · v" + doc.version, doc.document_id),
      );
    if (!state.documents.length)
      $("handoff-document").options[0].textContent =
        t("등록된 문서가 없습니다.");
  } catch (e) {
    if (sessionHandoff === state) handoffError(e);
  }
}

export async function importHandoffDocument(state) {
  const doc = state.documents.find(
    (item) => item.document_id === $("handoff-document").value,
  );
  if (!doc || sessionHandoff !== state || state.loading) return;
  if (
    $("handoff-content").value.trim() &&
    !confirm(
      languageText(
        "편집 중인 내용을 선택한 문서 원문으로 바꿀까요?",
        "Replace the edited context with the selected document?",
      ),
    )
  )
    return;
  const initial = $("handoff-content").value;
  state.loading = true;
  $("handoff-document").disabled = true;
  $("handoff-import").disabled = $("start").disabled = true;
  $("handoff-reviewed").checked = false;
  let failure;
  try {
    const result = await rpc("document_read", {
      work_id: state.source.work_id,
      kind: doc.document_id,
      version: doc.version,
    });
    if (sessionHandoff !== state) return;
    if ($("handoff-content").value !== initial)
      throw Error(
        languageText(
          "내용이 편집되어 가져오기를 취소했습니다. 다시 가져오세요.",
          "The context changed while importing. Import again if needed.",
        ),
      );
    $("handoff-content").value =
      languageText("참고 문서: ", "Source document: ") +
      doc.name +
      " · v" +
      doc.version +
      "\nID: " +
      doc.document_id +
      "\n\n" +
      result.document.content;
    handoffDrafts.set(state.source.id, $("handoff-content").value);
  } catch (e) {
    failure = e;
  } finally {
    if (sessionHandoff === state) {
      state.loading = false;
      $("handoff-document").disabled = false;
      $("handoff-import").disabled = !$("handoff-document").value;
      await refreshHandoffPrompt();
      if (failure && sessionHandoff === state) handoffError(failure);
    }
  }
}

function handoffError(error) {
  $("handoff-error").textContent = error.message || String(error);
  $("handoff-error").hidden = false;
}

export async function refreshHandoffPrompt() {
  const state = sessionHandoff;
  if (!state || sessionSubmitting) return;
  if (
    firstPromptEdited &&
    !confirm(t("수정한 첫 메시지를 새 인계 내용으로 다시 만들까요?"))
  ) {
    $("handoff-content").value = state.content || "";
    handoffDrafts.set(state.source.id, $("handoff-content").value);
    return;
  }
  const request = nextPromptRequest();
  const content = $("handoff-content").value;
  state.content = content;
  $("work-prompt").disabled = true;
  state.preview = "";
  $("start").disabled = $("copy-prompt").disabled = true;
  $("prompt-label").hidden = $("copy-prompt").hidden = false;
  $("work-prompt").value = "";
  $("handoff-count").textContent =
    content.length.toLocaleString() +
    " / " +
    promptMaxLength.toLocaleString("en-US");
  $("handoff-error").hidden = true;
  if (!content.trim()) return;
  if (content.length > promptMaxLength) {
    handoffError(
      languageText(
        `${promptMaxLength.toLocaleString("en-US")}자를 넘었습니다. 내용을 줄이거나 나눠 주세요. 원문을 자르지 않았습니다.`,
        `The context exceeds ${promptMaxLength.toLocaleString("en-US")} characters. Shorten or split it; nothing was truncated.`,
      ),
    );
    return;
  }
  try {
    const result = await rpc("work_prompt", {
      work_id: state.source.work_id || null,
      handoff: { source_session_id: state.source.id, content },
    });
    if (sessionHandoff !== state || request !== promptRequest) return;
    state.preview = result.prompt;
    $("work-prompt").value = result.prompt;
    showWorkGuide(result.guide);
    $("work-prompt").disabled = sessionSubmitting;
    $("copy-prompt").disabled = sessionSubmitting;
    $("start").disabled =
      sessionSubmitting || !$("handoff-reviewed").checked || state.loading;
  } catch (e) {
    if (sessionHandoff === state && request === promptRequest) handoffError(e);
  }
}

export function handoffSessionInput() {
  if (!sessionHandoff) return {};
  const source = sessionHandoff.source;
  if (
    (!sessionHandoff.preview && !firstPromptEdited) ||
    sessionHandoff.loading ||
    !$("handoff-reviewed").checked
  )
    throw Error(
      languageText(
        "전달할 내용을 검토해 주세요",
        "Review the context before starting",
      ),
    );
  if ($("session-work").value !== (source.work_id || ""))
    throw Error(
      languageText(
        "원래 대화와 같은 업무에서 이어가세요",
        "Continue in the same work as the original conversation",
      ),
    );
  return {
    handoff: {
      source_session_id: source.id,
      content: $("handoff-content").value,
    },
  };
}

export async function openHandoff() {
  const source = listing.sessions.find((s) => s.id === selected);
  if (!source)
    throw Error(
      languageText(
        "이어갈 대화를 먼저 선택하세요",
        "Select a conversation to continue",
      ),
    );
  openNew(source.work_id || "");
  $("cwd").value = source.cwd;
  $("agent").value = source.agent;
  updateModels(source.model, source.effort);
  configureSessionHandoff(source);
}
exposeToScripts(
  { importHandoffDocument, openHandoff, refreshHandoffPrompt },
  { sessionHandoff: () => sessionHandoff },
);
