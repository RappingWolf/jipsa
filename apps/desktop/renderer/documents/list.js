import { $, button, element, rememberOpen, rpc } from "../common.js";
import { t } from "../i18n.js";
import {
  navigationAction,
  navigationAttach,
  navigationBusy,
  navigationMenu,
  navigationOrder,
  navigationStored,
  toggleStored,
} from "../navigation.js";
import {
  documentFolderMaxLength,
  documentKinds,
  documentLink,
  documentRetired,
  documentSendable,
  documentStateRules,
} from "../packages/documents/shared.js";
import { tagChips } from "../tags.js";
import {
  documentKindLabel,
  documentState,
  editDocumentStatus,
  latestDocuments,
  progressLabel,
} from "./status.js";
import {
  activeDocumentWork,
  documentVersions,
  documentWork,
  readWorkDocument,
  refreshDocuments,
  selectedDocument,
} from "./index.js";
import { paneClosedKey } from "./picker.js";
import { sendDocumentDialog } from "./send.js";
import { date } from "../time.js";
const expandedHiddenDocuments = new Set();
function documentBadge(doc) {
  const { status, label, by, title } = documentState(doc, documentVersions);
  const badge = button(
    label + by,
    async () => {
      const result = await rpc("document_status", {
        work_id: doc.work_id,
        document_id: doc.document_id,
      });
      if (activeDocumentWork() !== doc.work_id) return;
      const history = result.progress.filter((p) => p.version === doc.version);
      editDocumentStatus(doc, history[0], history);
    },
    "state-badge " + status,
  );
  badge.setAttribute(
    "aria-label",
    doc.name + " · " + t("문서 상태") + " · " + label,
  );
  badge.title = title(date);
  return badge;
}
$("folder-name").maxLength = documentFolderMaxLength;
function askFolderName(title, initial) {
  const dialog = $("folder-dialog");
  $("folder-title").textContent = title;
  $("folder-name").value = initial;
  dialog.showModal();
  return new Promise((resolve) => {
    $("folder-form").onsubmit = (event) => {
      event.preventDefault();
      resolve($("folder-name").value.trim());
      dialog.close();
    };
    $("folder-cancel").onclick = () => dialog.close();
    dialog.onclose = () => resolve(null);
  });
}
async function moveDocuments(work, ids, folder) {
  for (const id of ids)
    await rpc("document_folder", { work_id: work, document_id: id, folder });
  await refreshDocuments();
}
async function folderDocuments(name) {
  await refreshDocuments();
  return latestDocuments(documentVersions)
    .filter((doc) => doc.folder === name)
    .map((doc) => doc.document_id);
}
export function drawDocumentList() {
  const host = $("work-document-list");
  if (!host || navigationBusy()) return;
  const work = documentWork;
  const key = "jipsa.documents.order." + work;
  const folderKey = "jipsa.documents.folders." + work;
  const closedKey = "jipsa.documents.closedFolders." + work;
  const kindKey = "jipsa.documents.kind." + work;
  const closed = new Set(navigationStored(closedKey));
  const signature = JSON.stringify([
    documentVersions,
    selectedDocument?.document_id,
    navigationStored(key),
    navigationStored(folderKey),
    [...closed],
    navigationStored(kindKey),
  ]);
  if (host.dataset.signature === signature) return;
  host.dataset.signature = signature;
  host.replaceChildren();
  const dropGroup = "documents." + work;
  host.dataset.dropInto = "";
  host.dataset.dropGroup = dropGroup;
  const docs = navigationOrder(
    latestDocuments(documentVersions),
    key,
    (doc) => doc.document_id,
  );
  const folders = navigationOrder(
    [...new Set(docs.map((doc) => doc.folder).filter(Boolean))],
    folderKey,
    (name) => name,
  );
  const out = (doc) =>
    documentRetired(documentState(doc, documentVersions).status);
  const present = Object.keys(documentKinds).filter((kind) =>
    docs.some((doc) => doc.kind === kind && !out(doc)),
  );
  const stateOf = (doc) => documentState(doc, documentVersions).status;
  const quick = Object.keys(documentStateRules).filter(
    (state) => documentStateRules[state].quickFilter,
  );
  const choices = [
    ...(docs.some((doc) => doc.favorite && !out(doc)) ? ["favorite"] : []),
    ...quick.filter((state) => docs.some((doc) => stateOf(doc) === state)),
    ...(present.length > 1 ? present : []),
  ];
  const chosen =
    navigationStored(kindKey).find((kind) => choices.includes(kind)) || "";
  const matches = (doc, kind) =>
    !kind ||
    (kind === "favorite"
      ? !!doc.favorite
      : quick.includes(kind)
        ? stateOf(doc) === kind
        : doc.kind === kind);
  const shown = (doc) => matches(doc, chosen);
  if (choices.length) {
    const filter = element("select", undefined, "document-kind-filter");
    filter.setAttribute("aria-label", t("문서 종류"));
    for (const kind of ["", ...choices])
      filter.add(
        new Option(
          (kind === "favorite"
            ? "★ " + t("즐겨찾기")
            : quick.includes(kind)
              ? "✓ " + progressLabel(kind)
              : kind
                ? documentKindLabel(kind)
                : t("전체")) +
            " · " +
            docs.filter((doc) => !out(doc) && matches(doc, kind)).length,
          kind,
        ),
      );
    filter.value = chosen;
    filter.onchange = () => {
      localStorage.setItem(
        kindKey,
        JSON.stringify(filter.value ? [filter.value] : []),
      );
      drawDocumentList();
    };
    host.append(filter);
  }
  const archive = element("details", undefined, "hidden-documents");
  rememberOpen(archive, expandedHiddenDocuments, work);
  archive.append(
    element(
      "summary",
      t("내린 문서") +
        " · " +
        docs.filter((doc) => out(doc) && shown(doc)).length,
    ),
  );
  const documentRow = (doc, rowHidden, siblings) => {
    const row = element("div", undefined, "document-row");
    row.dataset.document = doc.document_id;
    row.dataset.kind = doc.kind;
    const content = element("div", undefined, "navigation-content");
    const item = button(
      doc.name,
      () => readWorkDocument(work, doc.document_id, doc.version),
      "item" +
        (selectedDocument?.document_id === doc.document_id ? " selected" : ""),
    );
    item.dataset.document = doc.document_id;
    item.title = [
      doc.path || doc.name,
      doc.purpose,
      "v" + doc.version + " · " + t("마지막 수정") + ": " + date(doc.created),
    ]
      .filter(Boolean)
      .join("\n");
    const meta = element("div", undefined, "document-badges");
    const star = button(
      doc.favorite ? "★" : "☆",
      async () => {
        await rpc("document_favorite", {
          work_id: work,
          document_id: doc.document_id,
          on: !doc.favorite,
        });
        await refreshDocuments();
      },
      "document-favorite" + (doc.favorite ? " on" : ""),
    );
    star.title = t(doc.favorite ? "즐겨찾기 해제" : "즐겨찾기");
    star.setAttribute("aria-label", star.title + " · " + doc.name);
    star.setAttribute("aria-pressed", String(!!doc.favorite));
    meta.append(
      star,
      element("span", documentKindLabel(doc.kind), "document-kind"),
      documentBadge(doc),
      ...(doc.tags ? [tagChips(doc.tags)] : []),
    );
    content.append(item, meta);
    const { menu, more } = navigationMenu(t("문서 메뉴") + " · " + doc.name);
    for (const name of folders.filter((name) => name !== doc.folder))
      navigationAction(menu, "📁 " + name, () =>
        moveDocuments(work, [doc.document_id], name),
      );
    navigationAction(menu, t("새 폴더로 이동"), async () => {
      const name = await askFolderName(t("새 폴더"), "");
      if (name) await moveDocuments(work, [doc.document_id], name);
    });
    navigationAction(menu, t("링크 복사"), () =>
      navigator.clipboard.writeText(documentLink(doc.document_id)),
    );
    if (documentSendable(doc))
      navigationAction(menu, t("다른 업무로 보내기"), () =>
        sendDocumentDialog(work, doc),
      );
    if (doc.folder)
      navigationAction(menu, t("폴더에서 빼기"), () =>
        moveDocuments(work, [doc.document_id], ""),
      );
    row.append(content, more, menu);
    navigationAttach(row, menu, {
      key,
      group: key + "." + (doc.folder || "") + "." + rowHidden,
      id: doc.document_id,
      ids: siblings.map((d) => d.document_id),
      intoGroup: dropGroup,
      into: (name) =>
        name !== (doc.folder || "") &&
        moveDocuments(work, [doc.document_id], name),
    });
    return row;
  };
  const folderBlock = (name, members) => {
    const block = element("div", undefined, "document-folder");
    const open = !closed.has(name);
    const row = element("div", undefined, "document-folder-row");
    const head = button(
      "",
      () => {
        toggleStored(closedKey, name);
        drawDocumentList();
      },
      "item folder-item",
    );
    head.setAttribute("aria-expanded", String(open));
    head.append(
      element("span", undefined, "folder-caret"),
      element("span", name, "folder-name"),
      element("span", String(members.length), "folder-count"),
    );
    const { menu, more } = navigationMenu(t("폴더 메뉴") + " · " + name);
    navigationAction(menu, t("폴더 이름 바꾸기"), async () => {
      const next = await askFolderName(t("폴더 이름 바꾸기"), name);
      if (!next || next === name) return;
      await moveDocuments(work, await folderDocuments(name), next);
      for (const stored of [folderKey, closedKey, paneClosedKey(work)])
        localStorage.setItem(
          stored,
          JSON.stringify(
            navigationStored(stored).map((value) =>
              value === name ? next : value,
            ),
          ),
        );
      drawDocumentList();
    });
    navigationAction(menu, t("폴더 풀기"), async () =>
      moveDocuments(work, await folderDocuments(name), ""),
    );
    row.append(head, more, menu);
    row.dataset.dropInto = name;
    row.dataset.dropGroup = dropGroup;
    navigationAttach(row, menu, {
      key: folderKey,
      group: folderKey,
      id: name,
      ids: folders,
    });
    block.append(row);
    if (open) {
      const items = element("div", undefined, "document-folder-items");
      items.dataset.dropInto = name;
      items.dataset.dropGroup = dropGroup;
      for (const doc of members) items.append(documentRow(doc, false, members));
      block.append(items);
    }
    return block;
  };
  for (const name of folders) {
    const members = docs.filter(
      (doc) => doc.folder === name && !out(doc) && shown(doc),
    );
    if (chosen && !members.length) continue;
    host.append(folderBlock(name, members));
  }
  const loose = docs.filter((doc) => !doc.folder && !out(doc) && shown(doc));
  for (const doc of loose) host.append(documentRow(doc, false, loose));
  const down = docs.filter((doc) => out(doc) && shown(doc));
  for (const doc of down)
    archive.append(
      documentRow(
        doc,
        true,
        down.filter((d) => (d.folder || "") === (doc.folder || "")),
      ),
    );
  if (archive.children.length > 1) host.append(archive);
  const label = host.previousElementSibling;
  if (label?.classList.contains("nav-group-label"))
    label.textContent =
      t("업무 문서") + " · " + docs.filter((doc) => !out(doc)).length;
  if (!docs.length)
    host.append(element("p", t("등록된 문서가 없습니다."), "muted"));
}
