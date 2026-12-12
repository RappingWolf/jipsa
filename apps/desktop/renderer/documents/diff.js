import { $, element, exposeToScripts, rpc } from "../common.js";
import { languageText } from "../i18n.js";
import {
  documentDiffLineMaxLength,
  documentDiffMaxCharacters,
  documentDiffMaxLines,
  documentDiffMaxRows,
} from "../packages/documents/shared.js";
const count = (n) => n.toLocaleString("en-US");
import { resetDocumentFind } from "./find.js";
import {
  activeDocumentWork,
  documentError,
  documentVersions,
  readWorkDocument,
  selectedDocument,
} from "./index.js";
let documentDiffSequence = 0;
export let documentDiffMode = false;
export function syncDocumentCompare() {
  const control = $("document-compare");
  const versions = documentVersions.filter(
    (d) => d.document_id === selectedDocument?.document_id,
  );
  control.disabled = !selectedDocument || versions.length < 2;
  control.textContent = languageText(
    documentDiffMode ? "원문 보기" : "변경 내용",
    documentDiffMode ? "View original" : "Changes",
  );
  control.setAttribute("aria-pressed", String(documentDiffMode));
  control.title =
    versions.length < 2
      ? languageText(
          "두 버전 이상 등록된 문서에서 비교할 수 있습니다.",
          "Compare documents with at least two saved versions.",
        )
      : languageText(
          "같은 문서의 다른 버전과 비교",
          "Compare another version of this document",
        );
}
export function resetDocumentDiff() {
  documentDiffSequence++;
  documentDiffMode = false;
  $("documents-title").title = "";
  $("documents-title").onclick = null;
  $("documents-pane").dataset.documentMode = "original";
  $("document-diff").hidden = true;
  $("document-diff").replaceChildren();
  syncDocumentCompare();
}
export async function showDocumentDiff(baseVersion) {
  const d = selectedDocument;
  if (!d) return;
  resetDocumentFind();
  const versions = documentVersions.filter(
    (v) => v.document_id === d.document_id && v.version < d.version,
  );
  if (!versions.length) {
    const newer = documentVersions
      .filter((v) => v.document_id === d.document_id && v.version > d.version)
      .map((v) => v.version);
    if (newer.length)
      await readWorkDocument(
        d.work_id,
        d.document_id,
        Math.min(...newer),
        $("document-split").dataset.view,
        true,
      );
    return;
  }
  const base = baseVersion ?? versions[0].version;
  const seq = ++documentDiffSequence;
  documentDiffMode = true;
  $("documents-pane").dataset.documentMode = "diff";
  $("documents-title").title = languageText("원문 보기", "View original");
  $("documents-title").onclick = resetDocumentDiff;
  const host = $("document-diff");
  host.hidden = false;
  host.replaceChildren();
  $("document-error").hidden = true;
  syncDocumentCompare();
  const controls = element("div", undefined, "document-diff-controls");
  const label = element("label", languageText("비교 기준", "Compare from"));
  const select = element("select");
  select.id = "document-diff-base";
  label.htmlFor = select.id;
  for (const version of versions)
    select.add(new Option("v" + version.version, String(version.version)));
  select.value = String(base);
  select.onchange = () => showDocumentDiff(Number(select.value));
  controls.append(label, select, element("strong", "→ v" + d.version));
  host.append(controls);
  const loading = element(
    "p",
    languageText("변경 내용을 확인하는 중…", "Comparing versions…"),
    "muted",
  );
  host.append(loading);
  const current = () =>
    seq === documentDiffSequence &&
    documentDiffMode &&
    activeDocumentWork() === d.work_id &&
    selectedDocument?.document_id === d.document_id &&
    selectedDocument?.version === d.version;
  try {
    const { comparison } = await rpc("document_compare", {
      work_id: d.work_id,
      document_id: d.document_id,
      base_version: base,
      version: d.version,
    });
    if (!current()) return;
    loading.remove();
    if (comparison.added !== null) {
      const summary = element(
        "p",
        languageText("추가 ", "Added ") +
          comparison.added +
          languageText("줄 · 삭제 ", " lines · removed ") +
          comparison.removed +
          languageText("줄", " lines"),
        "document-diff-summary",
      );
      host.append(summary);
    }
    if (comparison.coarse)
      host.append(
        element(
          "p",
          languageText(
            "변경 범위가 커서 공통 앞·뒤 부분을 제외한 구간 전체를 교체로 표시합니다. 줄 수는 이 구간을 기준으로 셉니다.",
            "This large change is shown as a replacement block between the shared beginning and end. Counts describe that block.",
          ),
          "document-diff-warning",
        ),
      );
    if (comparison.limited)
      host.append(
        element(
          "p",
          comparison.limited === "line-limit"
            ? languageText(
                `${count(documentDiffMaxLines)}줄을 넘는 문서는 화면 비교를 생략합니다. 원문 보기에서 각 버전을 확인하세요.`,
                `Documents over ${count(documentDiffMaxLines)} lines are not compared in the panel. Use View original to inspect each version.`,
              )
            : languageText(
                `큰 비교의 미리보기 일부만 표시합니다(최대 ${count(documentDiffMaxRows)}행·${count(documentDiffMaxCharacters)}자, 한 줄 ${count(documentDiffLineMaxLength)}자). 원문 보기에서 각 버전 전체를 확인하세요.`,
                `This large preview is limited to ${count(documentDiffMaxRows)} rows, ${count(documentDiffMaxCharacters)} characters and ${count(documentDiffLineMaxLength)} characters per line. View original to inspect each complete version.`,
              ),
          "document-diff-warning",
        ),
      );
    if (comparison.added === 0 && comparison.removed === 0)
      host.append(
        element(
          "p",
          languageText(
            "원문 내용이 같습니다.",
            "The document content is identical.",
          ),
          "muted",
        ),
      );
    const rows = element("div", undefined, "document-diff-lines");
    rows.setAttribute(
      "aria-label",
      languageText(
        "이전 줄, 현재 줄, 변경 내용",
        "Previous line, current line, change",
      ),
    );
    for (const row of comparison.rows) {
      if (row.type === "skip") {
        rows.append(
          element(
            "div",
            languageText("… 변경 없는 ", "… ") +
              row.omitted +
              languageText("줄 …", " unchanged lines …"),
            "document-diff-skip",
          ),
        );
        continue;
      }
      const line = element("div", undefined, "document-diff-row " + row.type);
      line.dataset.change = row.type;
      const text = element(
        "code",
        row.changed ? row.text.slice(0, row.changed[0]) : row.text,
      );
      if (row.changed)
        text.append(
          element(
            "mark",
            row.text.slice(...row.changed),
            "document-diff-change",
          ),
          row.text.slice(row.changed[1]),
        );
      if (row.omitted)
        text.append(
          element(
            "span",
            languageText(" … 생략된 문자 ", " … omitted characters: ") +
              row.omitted,
            "document-diff-ending",
          ),
        );
      if (row.type !== "equal" && row.ending !== "lf")
        text.append(
          element(
            "span",
            row.ending === "crlf"
              ? "CRLF"
              : languageText("줄바꿈 없음", "No newline"),
            "document-diff-ending",
          ),
        );
      line.append(
        element(
          "span",
          row.before === null ? "" : String(row.before),
          "document-diff-number",
        ),
        element(
          "span",
          row.after === null ? "" : String(row.after),
          "document-diff-number",
        ),
        element(
          "span",
          row.type === "add" ? "+" : row.type === "remove" ? "−" : " ",
        ),
        text,
      );
      rows.append(line);
    }
    host.append(rows);
  } catch (e) {
    if (current()) {
      loading.remove();
      documentError(e);
    }
  }
}
$("document-compare").onclick = () =>
  documentDiffMode ? resetDocumentDiff() : showDocumentDiff();
exposeToScripts(
  { showDocumentDiff },
  { documentDiffMode: () => documentDiffMode },
);
