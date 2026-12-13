import { cliName } from "../packages/contracts/shared.js";
import { $, button, element, error, listing, marked, rpc } from "../common.js";
import { t } from "../i18n.js";
import {
  navigationOrder,
  navigationStored,
  toggleStored,
} from "../navigation.js";
import {
  documentKinds,
  documentRetired,
  documentStates,
  documentUnrecorded,
  isHtmlDocument,
} from "../packages/documents/shared.js";
import { tagChips } from "../tags.js";
import {
  documentKindLabel,
  documentState,
  latestDocuments,
  progressLabel,
} from "./status.js";
import {
  documentMoved,
  documentVersions,
  documentWork,
  openDocument,
  readWorkDocument,
} from "./index.js";
import { markdownLineText } from "./markdown.js";
import { documentOrigins } from "./origins.js";
import { documentTime } from "../time.js";
let pickSequence = 0;
const pickTexts = new Map();
async function documentText(doc) {
  const key = doc.document_id + "/" + doc.version;
  if (!pickTexts.has(key)) {
    const { content } = (
      await rpc("document_read", {
        work_id: doc.work_id,
        kind: doc.document_id,
        version: doc.version,
      })
    ).document;
    let text = content;
    if (isHtmlDocument(doc.name)) {
      const page = new DOMParser().parseFromString(content, "text/html").body;
      for (const node of page.querySelectorAll("script, style")) node.remove();
      for (const node of page.querySelectorAll(
        "br, p, div, li, tr, td, th, h1, h2, h3, h4, h5, h6, pre, blockquote, section, article",
      ))
        node.append("\n");
      text = page.textContent;
    }
    pickTexts.set(key, text);
  }
  return pickTexts.get(key);
}
function documentFilter(select, label, options) {
  const signature = JSON.stringify(options);
  if (select.dataset.options !== signature) {
    const value = select.value;
    select.replaceChildren(
      new Option(label, ""),
      ...options.map(([option, text]) => new Option(text, option)),
    );
    select.dataset.options = signature;
    select.value = options.some(([option]) => option === value) ? value : "";
  }
  return select.value;
}
function movedGroup() {
  if (!documentMoved.length) return [];
  const fold = element("details", undefined, "document-moved");
  fold.append(
    element("summary", t("옮긴 문서") + " " + documentMoved.length),
    ...documentMoved.map((moved) => {
      const row = button(
        moved.name,
        () => openDocument(moved.document_id).catch(error),
        "document-moved-row",
      );
      row.append(
        element("span", t("옮김") + " → " + moved.work, "document-moved-to"),
      );
      return row;
    }),
  );
  return [fold];
}
function chipRow(doc, pick) {
  const row = tagChips(doc.tags ?? [], pick);
  row.prepend(...documentOrigins(doc));
  return row.children.length ? [row] : [];
}
export const paneClosedKey = (work) => "jipsa.documents.paneClosed." + work;
export async function drawDocumentPicker() {
  const sequence = ++pickSequence,
    work = documentWork,
    host = $("document-picks"),
    all = latestDocuments(documentVersions),
    query = $("document-search").value.trim().toLocaleLowerCase();
  $("document-list-head").hidden = !all.length;
  if (!all.length) {
    host.dataset.signature = "";
    host.replaceChildren(
      element(
        "p",
        t(
          work
            ? `이 업무에는 아직 문서가 없습니다. AI가 ${cliName} save로 저장하면 여기에 나타납니다.`
            : "업무를 고르거나 업무에 연결된 대화를 열면, 그 업무의 문서를 여기서 열 수 있습니다.",
        ),
        "muted",
      ),
      ...movedGroup(),
    );
    return;
  }
  const status = (doc) => documentState(doc, documentVersions).status;
  const retired = (doc) => documentRetired(status(doc));
  const kind = documentFilter(
    $("document-filter-kind"),
    t("종류"),
    Object.keys(documentKinds)
      .filter((value) => all.some((doc) => doc.kind === value))
      .map((value) => [value, documentKindLabel(value)]),
  );
  const state = documentFilter(
    $("document-filter-status"),
    t("상태"),
    [documentUnrecorded, ...Object.keys(documentStates)]
      .filter((value) => all.some((doc) => status(doc) === value))
      .map((value) => [value, progressLabel(value)]),
  );
  const docs = navigationOrder(
    all,
    "jipsa.documents.order." + work,
    (doc) => doc.document_id,
  ).filter(
    (doc) =>
      (!kind || doc.kind === kind) &&
      (state ? status(doc) === state : !retired(doc)),
  );
  const folders = navigationOrder(
    [...new Set(all.map((doc) => doc.folder).filter(Boolean))],
    "jipsa.documents.folders." + work,
    (name) => name,
  );
  const groups = [
    ...folders.map((name) => [name, docs.filter((doc) => doc.folder === name)]),
    [null, docs.filter((doc) => !doc.folder)],
  ].filter(([, members]) => members.length);
  const ordered = groups.flatMap(([, members]) => members);
  const title = listing.works?.find((w) => w.id === work)?.title || "";
  const closedKey = paneClosedKey(work),
    closed = navigationStored(closedKey);
  let tasks = [],
    texts = [];
  if (query) {
    [{ tasks }, texts] = await Promise.all([
      rpc("task_list", { work_id: work }),
      Promise.all(ordered.map((doc) => documentText(doc))),
    ]);
    if (sequence !== pickSequence || work !== documentWork) return;
  }
  const signature = JSON.stringify([
    work,
    title,
    documentVersions,
    closed,
    kind,
    state,
    query,
    tasks,
    documentMoved,
  ]);
  if (host.dataset.signature === signature) return;
  host.dataset.signature = signature;
  $("document-count").textContent = String(
    all.filter((doc) => !retired(doc)).length,
  );
  $("document-work-name").textContent = title;
  $("document-work-name").hidden = $("document-search-help").hidden = !!query;
  const pick = (doc, found) => {
    const item = button(
      "",
      () => readWorkDocument(work, doc.document_id, doc.version),
      "document-pick icon-note" + (found ? " found" : ""),
    );
    const version = "v" + doc.version;
    const kindName = documentKindLabel(doc.kind),
      label = documentState(doc, documentVersions).label;
    const facts = element("span", undefined, "document-pick-facts");
    for (const fact of found
      ? [kindName, "·", label]
      : [kindName, "· " + label, "· " + version])
      facts.append(element("span", fact));
    const meta = element("span", undefined, "document-pick-meta");
    meta.append(facts, element("time", documentTime(doc.created)));
    let head = marked(
      element("span", undefined, "document-pick-name"),
      doc.name,
      query,
    );
    if (found) {
      const name = head;
      head = element("span", undefined, "document-pick-top");
      head.append(name, element("span", version, "document-pick-version"));
    }
    item.append(
      head,
      doc.purpose
        ? marked(
            element("span", undefined, "document-pick-purpose"),
            doc.purpose,
            query,
          )
        : element("span", t("목적 미기록"), "document-pick-purpose"),
      ...chipRow(doc, (tag) => {
        $("document-search").value = "#" + tag;
        drawDocumentPicker().catch(error);
      }),
      meta,
    );
    if (found) item.append(found);
    return item;
  };
  if (!query) {
    host.replaceChildren(
      ...groups.map(([name, members]) => {
        const group = element("section", undefined, "document-pick-group");
        if (name === null && !folders.length) {
          group.append(...members.map((doc) => pick(doc)));
          return group;
        }
        const open = !closed.includes(name ?? "");
        const head = button(
          "",
          () => {
            toggleStored(closedKey, name ?? "");
            return drawDocumentPicker();
          },
          "folder-item document-pick-folder" +
            (name === null ? " icon-note" : ""),
        );
        head.setAttribute("aria-expanded", String(open));
        head.append(
          element("span", undefined, "folder-caret"),
          element("span", name ?? t("폴더 밖"), "folder-name"),
          element("span", String(members.length), "folder-count"),
        );
        group.append(head, ...(open ? members.map((doc) => pick(doc)) : []));
        return group;
      }),
      ...movedGroup(),
    );
    return;
  }
  const has = (text) => (text || "").toLocaleLowerCase().includes(query);
  const results = [];
  for (const [index, doc] of ordered.entries()) {
    const linked = tasks.filter((task) =>
      task.record.refs.some(
        (ref) => ref.kind === "doc" && ref.value === doc.document_id,
      ),
    );
    const stories = [
      ...new Set(
        linked.map((task) =>
          tasks.find(
            (story) => story.kind === "story" && story.number === task.story,
          ),
        ),
      ),
    ].filter((story) => story && !linked.includes(story));
    const named = has(doc.name) || has(doc.purpose),
      tagged = !named && (doc.tags || []).some((tag) => has("#" + tag));
    const line =
      named || tagged ? undefined : texts[index].split("\n").find(has);
    if (
      !named &&
      !tagged &&
      line === undefined &&
      ![...linked, ...stories].some((card) => has(card.title))
    )
      continue;
    const found = element("span", undefined, "document-pick-found");
    found.append(
      element(
        "span",
        title + " / " + (doc.folder || t("폴더 밖")),
        "document-pick-place",
      ),
      element(
        "span",
        t(
          named
            ? "이름·목적 일치"
            : tagged
              ? "태그 일치"
              : line !== undefined
                ? "본문 일치"
                : "연결 정보 일치",
        ),
        "document-pick-why",
      ),
    );
    if (line !== undefined) {
      const text = markdownLineText(line).trim();
      const at = text.toLocaleLowerCase().indexOf(query);
      found.append(
        marked(
          element("span", undefined, "document-pick-line"),
          at > 40 ? "…" + text.slice(at - 20) : text,
          query,
        ),
      );
    }
    for (const card of [...linked, ...stories]) {
      const link = linked.includes(card);
      const row = element(
        "span",
        undefined,
        link ? "document-pick-link" : "document-pick-story",
      );
      row.append(
        t(card.kind === "story" ? "스토리" : "Task") + " #" + card.number + " ",
        marked(element("span"), card.title, query),
        link ? t("에 연결") : "",
      );
      found.append(row);
    }
    results.push(pick(doc, found));
  }
  const head = element("p", undefined, "document-results-head");
  head.append(
    element("span", t("검색 결과") + " " + results.length),
    element("span", t("이름·본문·연결 정보")),
  );
  host.replaceChildren(head, ...results);
}
