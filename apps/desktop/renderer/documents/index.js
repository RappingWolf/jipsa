import { attachDrawing } from "./drawing.js";
import { attachDocumentPosition, leaveDocumentPosition } from "./position.js";
import {
  $,
  button,
  element,
  error,
  exposeToScripts,
  listing,
  notice,
  rpc,
  selected,
} from "../common.js";
import { showGlance } from "../glance.js";
import { t } from "../i18n.js";
import { navigationMenu } from "../navigation.js";
import {
  documentLink,
  documentSendable,
  isHtmlDocument,
} from "../packages/documents/shared.js";
import { knownTags, tagEditor } from "../tags.js";
import { drawTaskGoal } from "../tasks/goal.js";
import { fit, saveLayout } from "../terminal/index.js";
import { chooseWork, selectedWork } from "../works/index.js";
import {
  documentDiffMode,
  resetDocumentDiff,
  showDocumentDiff,
  syncDocumentCompare,
} from "./diff.js";
import { resetDocumentFind } from "./find.js";
import {
  htmlDocument,
  openDocumentLink,
  renderDocumentMarkdown,
} from "./markdown.js";
import { loadDocumentNotes, resetDocumentNotes } from "./notes.js";
import {
  documentKindLabel,
  loadDocumentStatus,
  resetDocumentStatus,
} from "./status.js";
import { drawDocumentList } from "./list.js";
import { documentOrigins } from "./origins.js";
import { drawDocumentPicker } from "./picker.js";
import { sendDocumentDialog } from "./send.js";
import { documentTime } from "../time.js";
export let documentWork = null,
  documentVersions = [],
  selectedDocument = null;
let documentPlace = null,
  documentReadSequence = 0,
  documentListSequence = 0;
let listScroll = 0;
export let documentMoved = [];
const openWorkDocuments = (() => {
  try {
    return new Map(
      JSON.parse(localStorage.getItem("jipsa.documents.open") || "[]"),
    );
  } catch {
    return new Map();
  }
})();
export function activeDocumentWork() {
  return (
    selectedWork ||
    listing.sessions.find((s) => s.id === selected)?.work_id ||
    null
  );
}
export function documentView(mode) {
  $("document-split").dataset.view = mode;
  $("conversation-dock").setAttribute(
    "aria-pressed",
    String(mode !== "conversation"),
  );
  const label = t(mode === "document" ? "대화 옆으로 복원" : "문서 확대");
  $("document-expand").title = label;
  $("document-expand").setAttribute("aria-label", label);
  $("document-expand").setAttribute(
    "aria-pressed",
    String(mode === "document"),
  );
  for (const tab of document.querySelectorAll(
    '.side-switch [aria-pressed="true"]',
  ))
    tab.scrollIntoView({ block: "nearest", inline: "nearest" });
  fit();
  saveLayout();
}
export function documentError(e) {
  $("document-error").textContent = t(e.message || String(e));
  $("document-error").hidden = false;
}
function drawDocumentVersions() {
  const select = $("document-versions");
  select.replaceChildren();
  syncDocumentCompare();
  $("document-window").disabled = !selectedDocument;
  if (!selectedDocument) return;
  const versions = documentVersions.filter(
    (d) => d.document_id === selectedDocument.document_id,
  );
  for (const doc of versions)
    select.add(new Option("v" + doc.version, String(doc.version)));
  select.value = String(selectedDocument.version);
}
function rememberOpenDocument() {
  const view = $("document-split").dataset.view;
  openWorkDocuments.set(
    documentPlace,
    (view !== "conversation" || documentPlace !== documentWork) &&
      selectedDocument && {
        id: selectedDocument.document_id,
        version: selectedDocument.version,
        view,
      },
  );
  localStorage.setItem(
    "jipsa.documents.open",
    JSON.stringify([...openWorkDocuments]),
  );
}
export async function refreshDocuments() {
  if (!listing.works) return;
  const work = activeDocumentWork(),
    own = listing.sessions.find((s) => s.id === selected)?.work_id ?? null,
    place = selectedWork && selectedWork !== own ? selectedWork : selected;
  if (work !== documentWork || place !== documentPlace) {
    const documents = !["step-board", "terminal"].includes(
      $("document-split").dataset.pane,
    );
    if (documents) rememberOpenDocument();
    documentWork = work;
    documentPlace = place;
    documentVersions = [];
    documentMoved = [];
    selectedDocument = null;
    resetDocumentDiff();
    resetDocumentStatus();
    resetDocumentFind();
    resetDocumentNotes();
    documentReadSequence++;
    leaveDocumentPosition();
    $("document-content").replaceChildren();
    $("document-meta").textContent = "";
    $("document-tags").replaceChildren();
    $("documents-title").textContent = "";
    $("document-error").hidden = true;
    $("document-picks").replaceChildren();
    $("document-picks").dataset.signature = "";
    $("document-search").value = "";
    $("document-filter-kind").value = $("document-filter-status").value = "";
    listScroll = 0;
    const open = openWorkDocuments.get(place);
    if (place === work) {
      if (documents) documentView("conversation");
      if (documents && open)
        readWorkDocument(work, open.id, open.version, open.view);
    } else if (work && open)
      readWorkDocument(work, open.id, open.version, null);
  }
  if (!work) {
    await drawDocumentPicker();
    return;
  }
  const seq = ++documentListSequence;
  const result = await rpc("document_list", { work_id: work });
  if (seq !== documentListSequence || work !== activeDocumentWork()) return;
  documentVersions = result.documents;
  documentMoved = result.moved;
  if (
    selectedDocument &&
    !documentVersions.some(
      (d) => d.document_id === selectedDocument.document_id,
    )
  ) {
    const view = $("document-split").dataset.view;
    $("document-back").click();
    if (view === "conversation") documentView(view);
  }
  drawDocumentList(result.kinds);
  if (selectedDocument) {
    drawDocumentTags(work, selectedDocument.document_id);
    drawDocumentRefs(work, selectedDocument.document_id);
    drawDocumentFavorite();
  }
  await drawDocumentPicker();
  drawTaskGoal();
  drawDocumentVersions();
  if (selectedDocument && $("document-split").dataset.view !== "conversation")
    await Promise.all([
      loadDocumentNotes(selectedDocument, true),
      loadDocumentStatus(selectedDocument),
    ]);
}
export async function openDocument(id) {
  showGlance(false);
  const { work_id } = await rpc("document_locate", { document_id: id });
  if (work_id !== activeDocumentWork()) {
    chooseWork(work_id);
    await refreshDocuments();
  }
  await readWorkDocument(work_id, id);
}
function drawDocumentTags(work, id) {
  const host = $("document-tags"),
    doc = documentVersions.find((d) => d.document_id === id),
    tags = doc?.tags ?? [],
    known = knownTags(documentVersions),
    signature = JSON.stringify([id, tags, doc?.from, doc?.sent]),
    suggested = JSON.stringify(known),
    box = host.querySelector("input");
  if (
    box &&
    host.dataset.signature === signature &&
    (host.dataset.suggested === suggested ||
      box.value ||
      box === document.activeElement)
  )
    return;
  const kept = box && JSON.parse(host.dataset.signature)[0] === id,
    focused = box === document.activeElement;
  host.dataset.signature = signature;
  host.dataset.suggested = suggested;
  host.replaceChildren(
    ...documentOrigins(doc),
    tagEditor(tags, known, (tag, add) =>
      rpc("document_tag", { work_id: work, document_id: id, tag, add })
        .then(() => {
          if (add) host.querySelector("input").value = "";
          return refreshDocuments();
        })
        .catch(error),
    ),
  );
  if (!kept) return;
  const next = host.querySelector("input");
  next.value = box.value;
  if (focused) next.focus();
}
function drawDocumentRefs(work, id) {
  const host = $("document-refs"),
    refs = documentVersions.find((d) => d.document_id === id)?.refs ?? [],
    others = documentVersions.filter(
      (d, i, all) =>
        d.document_id !== id &&
        all.findIndex((v) => v.document_id === d.document_id) === i,
    ),
    signature = JSON.stringify([id, refs]),
    pickable = JSON.stringify(others.map((d) => [d.document_id, d.name])),
    save = (next) =>
      rpc("document_refs", { work_id: work, document_id: id, refs: next })
        .then(refreshDocuments)
        .catch(error);
  if (
    host.dataset.signature === signature &&
    (host.dataset.pickable === pickable || host.querySelector("details").open)
  )
    return;
  host.dataset.signature = signature;
  host.dataset.pickable = pickable;
  host.replaceChildren(element("small", t("관련 문서")));
  refs.forEach((ref, i) => {
    const name =
      ref.kind === "doc"
        ? ref.name || ref.title || ref.value.slice(0, 8)
        : ref.title || ref.value;
    const chip = element("span", undefined, "document-ref");
    chip.append(
      button(name, () =>
        ref.kind === "doc"
          ? openDocument(ref.value).catch(error)
          : openDocumentLink(ref.value, work),
      ),
      button(
        "×",
        () => save(refs.filter((_, k) => k !== i)),
        "document-ref-remove",
      ),
    );
    chip.title = ref.kind === "doc" ? name : ref.value;
    host.append(chip);
  });
  const add = element("details", undefined, "document-ref-add"),
    form = element("div"),
    pick = element("select"),
    url = element("input"),
    title = element("input");
  pick.add(new Option(t("문서 고르기"), ""));
  for (const d of others)
    if (!refs.some((ref) => ref.kind === "doc" && ref.value === d.document_id))
      pick.add(new Option(d.name, d.document_id));
  pick.onchange = () => {
    if (pick.value)
      save([...refs, { kind: "doc", value: pick.value, title: "" }]);
  };
  url.placeholder = "https://… · jipsa://…";
  title.placeholder = t("설명");
  form.append(
    pick,
    url,
    title,
    button(t("링크 추가"), () => {
      if (url.value.trim())
        save([
          ...refs,
          { kind: "link", value: url.value.trim(), title: title.value.trim() },
        ]);
    }),
  );
  add.append(element("summary", t("＋ 관련 문서")), form);
  host.append(add);
}
let opening = 0;
export async function readWorkDocument(...args) {
  opening++;
  try {
    await readDocumentNow(...args);
  } finally {
    opening--;
  }
}
async function readDocumentNow(
  work,
  id,
  version,
  mode = "both",
  compare = false,
) {
  const seq = ++documentReadSequence;
  leaveDocumentPosition();
  $("document-error").hidden = true;
  if (mode) {
    $("document-split").dataset.pane = "documents";
    documentView(mode);
  }
  if (opening === 1 && !$("document-content").children.length) {
    listScroll = $("documents-pane").scrollTop;
    $("documents-pane").scrollTop = 0;
  }
  selectedDocument = null;
  resetDocumentDiff();
  resetDocumentStatus();
  resetDocumentFind();
  resetDocumentNotes();
  const listed = documentVersions.find((d) => d.document_id === id);
  $("documents-title").textContent = listed?.path || listed?.name || "";
  $("document-content").replaceChildren();
  $("document-meta").textContent = "";
  $("document-tags").replaceChildren();
  $("document-versions").disabled = true;
  drawDocumentVersions();
  try {
    const result = await rpc("document_read", {
      work_id: work,
      kind: id,
      version,
    });
    if (seq !== documentReadSequence || work !== activeDocumentWork()) return;
    selectedDocument = result.document;
    rememberOpenDocument();
    $("document-versions").disabled = false;
    const d = selectedDocument;
    $("documents-title").textContent = d.path || d.name;
    $("document-kind-label").textContent = documentKindLabel(d.kind);
    $("document-meta").textContent = documentTime(d.created);
    drawDocumentTags(work, d.document_id);
    drawDocumentRefs(work, d.document_id);
    $("document-open").hidden = !isHtmlDocument(d.name);
    $("document-send").hidden = !documentSendable(d);
    drawDocumentFavorite();
    $("document-bases").textContent =
      t("기준") +
      ": " +
      (d.bases
        .map((b) => {
          const basis = documentVersions.find(
            (v) => v.document_id === b.document_id && v.version === b.version,
          );
          return (basis?.name || b.kind) + " v" + b.version;
        })
        .join(", ") || t("기록 없음"));
    $("document-content").replaceChildren(
      isHtmlDocument(d.name)
        ? htmlDocument(work, d)
        : renderDocumentMarkdown(d.content, work),
    );
    attachDrawing(work, d);
    attachDocumentPosition(d);
    drawDocumentVersions();
    await Promise.all([loadDocumentNotes(d), loadDocumentStatus(d)]);
    if (seq !== documentReadSequence || work !== activeDocumentWork()) return;
    if (compare) await showDocumentDiff();
    if (seq !== documentReadSequence || work !== activeDocumentWork()) return;
    for (const item of $("work-document-list")?.querySelectorAll(
      "[data-document]",
    ) || [])
      item.classList.toggle("selected", item.dataset.document === id);
  } catch (e) {
    if (seq === documentReadSequence && work === activeDocumentWork())
      documentError(e);
  }
}
$("document-close").onclick = () => {
  documentReadSequence++;
  resetDocumentDiff();
  resetDocumentStatus();
  resetDocumentFind();
  documentView("conversation");
  rememberOpenDocument();
  for (const item of $("work-document-list")?.querySelectorAll(
    "[data-document]",
  ) || [])
    if (item.dataset.document === selectedDocument?.document_id) item.focus();
};
$("document-expand").onclick = () => {
  documentView(
    $("document-split").dataset.view === "document" ? "both" : "document",
  );
  rememberOpenDocument();
};
$("document-link").onclick = () =>
  navigator.clipboard
    .writeText(documentLink(selectedDocument.document_id))
    .then(() => notice(t("복사했습니다. 원하는 대화에 붙여넣으세요.")))
    .catch(error);
$("document-window").onclick = async () => {
  try {
    await window.jipsa.openDocumentWindow(
      selectedDocument.work_id,
      selectedDocument.document_id,
      selectedDocument.version,
      selected,
    );
    $("document-close").click();
  } catch (e) {
    error(e);
  }
};
$("document-send").onclick = () => {
  if (selectedDocument) sendDocumentDialog(documentWork, selectedDocument);
};
$("document-back").onclick = () => {
  documentReadSequence++;
  leaveDocumentPosition();
  selectedDocument = null;
  resetDocumentDiff();
  resetDocumentStatus();
  resetDocumentFind();
  resetDocumentNotes();
  $("document-content").replaceChildren();
  drawDocumentVersions();
  documentView("both");
  rememberOpenDocument();
  for (const item of $("work-document-list")?.querySelectorAll(".selected") ||
    [])
    item.classList.remove("selected");
  $("documents-pane").scrollTop = listScroll;
};
$("document-open").onclick = () =>
  rpc("document_open", {
    work_id: selectedDocument.work_id,
    document_id: selectedDocument.document_id,
    version: selectedDocument.version,
  }).catch(error);
$("document-reveal").onclick = () =>
  rpc("document_reveal", {
    work_id: selectedDocument.work_id,
    document_id: selectedDocument.document_id,
  }).catch(error);
function drawDocumentFavorite() {
  const star = $("document-favorite"),
    on = !!documentVersions.find(
      (d) => d.document_id === selectedDocument?.document_id,
    )?.favorite;
  star.textContent = on ? "★" : "☆";
  star.classList.toggle("on", on);
  star.title = t(on ? "즐겨찾기 해제" : "즐겨찾기");
  star.setAttribute("aria-label", star.title);
  star.setAttribute("aria-pressed", String(on));
}
$("document-favorite").onclick = async () => {
  try {
    await rpc("document_favorite", {
      work_id: selectedDocument.work_id,
      document_id: selectedDocument.document_id,
      on: $("document-favorite").getAttribute("aria-pressed") !== "true",
    });
    await refreshDocuments();
  } catch (e) {
    error(e);
  }
};
const documentMenu = navigationMenu(t("문서 메뉴"));
documentMenu.more.onmousedown = (event) => event.preventDefault();
documentMenu.menu.append(document.querySelector(".document-menu"));
documentMenu.menu.addEventListener("click", (event) => {
  if (event.target.closest("button")) documentMenu.menu.hidePopover();
});
document
  .querySelector("#documents-pane .document-actions")
  .append(documentMenu.more, documentMenu.menu);
$("document-search").oninput =
  $("document-filter-kind").onchange =
  $("document-filter-status").onchange =
    () => drawDocumentPicker().catch(error);
$("document-versions").onchange = async () => {
  if (selectedDocument) {
    const mode = $("document-split").dataset.view;
    await readWorkDocument(
      documentWork,
      selectedDocument.document_id,
      Number($("document-versions").value),
      mode,
      documentDiffMode,
    );
  }
};
exposeToScripts(
  {
    activeDocumentWork,
    documentView,
    openDocument,
    readWorkDocument,
    refreshDocuments,
  },
  {
    documentVersions: () => documentVersions,
    selectedDocument: () => selectedDocument,
  },
);
