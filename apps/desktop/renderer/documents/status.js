import { $, button, element, error, exposeToScripts, rpc } from "../common.js";
import { t } from "../i18n.js";
import {
  documentEvidenceMaxLength,
  documentKinds,
  documentStartState,
  documentStates,
  documentStatusActors,
  documentUnrecorded,
} from "../packages/documents/shared.js";
import {
  activeDocumentWork,
  refreshDocuments,
  selectedDocument,
} from "./index.js";
import { documentTime } from "../time.js";
let progressSequence = 0;
export function resetDocumentStatus() {
  progressSequence++;
  $("document-status").hidden = true;
  $("document-status").replaceChildren();
}
export function progressLabel(status) {
  return t(documentStates[status] || "상태 미기록");
}
export function latestDocuments(versions) {
  const docs = new Map();
  for (const doc of versions)
    if (
      !docs.has(doc.document_id) ||
      docs.get(doc.document_id).version < doc.version
    )
      docs.set(doc.document_id, doc);
  return [...docs.values()];
}
function progressState(saved, older) {
  return {
    saved,
    status: saved?.status || documentUnrecorded,
    label: saved
      ? progressLabel(saved.status)
      : t(older ? "재확인 필요" : "상태 미기록"),
    by: documentStatusActors[saved?.actor]?.by ?? "",
    title: (time) =>
      saved
        ? progressActor(saved.actor) +
          " · " +
          time(saved.updated) +
          "\n" +
          saved.evidence
        : t("상태와 근거를 기록합니다"),
  };
}
export function documentState(doc, versions) {
  return progressState(
    doc.progress?.[0],
    versions.some(
      (v) =>
        v.document_id === doc.document_id &&
        v.version < doc.version &&
        v.progress?.length > 0,
    ),
  );
}
export function documentKindLabel(kind) {
  return t(documentKinds[kind] || kind);
}
function progressActor(actor) {
  return t((documentStatusActors[actor] || documentStatusActors.unknown).label);
}
export async function loadDocumentStatus(doc) {
  const sequence = ++progressSequence;
  const host = $("document-status");
  const result = await rpc("document_status", {
    work_id: doc.work_id,
    document_id: doc.document_id,
  });
  if (
    sequence !== progressSequence ||
    selectedDocument !== doc ||
    activeDocumentWork() !== doc.work_id
  )
    return;
  const signature = JSON.stringify([
    doc.document_id,
    doc.version,
    result.progress,
  ]);
  if (host.dataset.signature === signature && !host.hidden) return;
  host.dataset.signature = signature;
  host.replaceChildren();
  const history = result.progress;
  const saved = history.find((p) => p.version === doc.version);
  const older = history.find((p) => p.version < doc.version);
  const { status, label, by, title } = progressState(saved, older);
  const toggle = button(
    label + by,
    () =>
      editDocumentStatus(
        doc,
        saved,
        history.filter((p) => p.version === doc.version),
      ),
    "document-status-button " + status,
  );
  toggle.title =
    !saved && older
      ? "v" +
        older.version +
        " " +
        progressLabel(older.status) +
        " · " +
        t("현재 버전은 재확인 필요")
      : title(documentTime);
  host.append(toggle);
  host.hidden = false;
}
export function editDocumentStatus(doc, saved, history) {
  const dialog = element("dialog", undefined, "document-status-dialog");
  const form = element("form");
  const title = element("h2", t("문서 상태"));
  const basis = element("p", doc.name + " · v" + doc.version, "muted");
  const stateLabel = element("label", t("문서 상태"));
  const status = element("select");
  status.id = "document-status-choice";
  for (const value of Object.keys(documentStates))
    status.add(new Option(progressLabel(value), value));
  status.value = saved?.status || documentStartState;
  stateLabel.append(status);
  const noteLabel = element("label", t("상태 근거와 확인 결과"));
  const evidence = element("textarea");
  evidence.id = "document-status-evidence";
  evidence.maxLength = documentEvidenceMaxLength;
  evidence.placeholder = t(
    "변경 파일·커밋·검사 결과와 아직 확인하지 못한 범위를 적으세요.",
  );
  evidence.value = saved?.evidence || "";
  noteLabel.append(evidence);
  const message = element(
    "p",
    t("이 버전에만 적용됩니다. 새 문서 버전은 상태를 다시 확인합니다."),
    "muted",
  );
  const actions = element("div", undefined, "dialog-actions");
  const close = () => {
    if (saving) return;
    const dirty =
      status.value !== (saved?.status || documentStartState) ||
      evidence.value !== (saved?.evidence || "");
    if (!dirty || confirm(t("저장하지 않은 변경을 버릴까요?"))) dialog.close();
  };
  const cancel = button(t("취소"), close);
  const save = element("button", t("저장"), "primary");
  save.type = "submit";
  actions.append(cancel, save);
  form.append(title, basis);
  if (saved)
    form.append(
      element(
        "p",
        progressActor(saved.actor) + " · " + documentTime(saved.updated),
        "muted",
      ),
    );
  form.append(stateLabel, noteLabel, message, actions);
  if (history.length) {
    const details = element("details", undefined, "document-state-history");
    details.append(element("summary", t("변경 이력") + " · " + history.length));
    for (const entry of history) {
      const item = element("div");
      item.append(
        element(
          "p",
          progressLabel(entry.status) +
            " · " +
            progressActor(entry.actor) +
            " · " +
            documentTime(entry.updated),
        ),
        element("pre", entry.evidence),
      );
      details.append(item);
    }
    form.insertBefore(details, actions);
  }
  dialog.append(form);
  document.body.append(dialog);
  let saving = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    saving = true;
    save.disabled = cancel.disabled = true;
    try {
      await rpc("document_status_save", {
        work_id: doc.work_id,
        document_id: doc.document_id,
        version: doc.version,
        revision: saved?.revision || 0,
        status: status.value,
        evidence: evidence.value,
      });
      dialog.close();
      await refreshDocuments();
      if (selectedDocument === doc) await loadDocumentStatus(doc);
    } catch (e) {
      error(e);
    } finally {
      saving = false;
      save.disabled = cancel.disabled = false;
    }
  };
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    close();
  });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.showModal();
}
exposeToScripts({ latestDocuments }, {});
