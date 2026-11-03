import { $, button, element, exposeToScripts, rpc } from "../common.js";
import { languageText } from "../i18n.js";
import { openMacros } from "../macros/index.js";
import {
  documentNoteMaxLength,
  documentQuoteMaxLength,
} from "../packages/documents/shared.js";
import {
  documentDiffMode,
  resetDocumentDiff,
  showDocumentDiff,
} from "./diff.js";
import {
  activeDocumentWork,
  documentVersions,
  readWorkDocument,
  selectedDocument,
} from "./index.js";
import { documentTime } from "../time.js";
let resolvedOpen = false;
function replyOf(note) {
  if (!note.reply) return [];
  const box = element("div", undefined, "note-reply");
  box.append(
    element(
      "small",
      languageText("AI 대응 · ", "AI response · ") + documentTime(note.replied),
    ),
    note.reply,
  );
  return [box];
}
export let documentNotes = [],
  noteSelection = new Set();
let notesExpanded = false;
export let documentQuote = "";
let documentNoteSequence = 0;
let documentNoteAnchor = null;
export let noteLineFilter = null;
let frameQuote = "";
function sameNoteDocument(d) {
  return (
    selectedDocument?.document_id === d.document_id &&
    selectedDocument?.version === d.version &&
    activeDocumentWork() === d.work_id
  );
}
export function resetDocumentNotes() {
  documentNoteSequence++;
  documentNotes = [];
  noteSelection = new Set();
  documentQuote = "";
  frameQuote = "";
  documentNoteAnchor = null;
  noteLineFilter = null;
  $("document-note-tools").replaceChildren();
  $("document-notes").replaceChildren();
  $("document-notes").hidden = true;
}
export async function loadDocumentNotes(d, onlyIfChanged = false) {
  const sequence = ++documentNoteSequence;
  const result = await rpc("document_notes", {
    work_id: d.work_id,
    document_id: d.document_id,
  });
  if (sequence !== documentNoteSequence || !sameNoteDocument(d)) return;
  if (
    onlyIfChanged &&
    $("document-notes-toggle") &&
    JSON.stringify(result.notes) === JSON.stringify(documentNotes)
  )
    return;
  documentNotes = result.notes;
  noteSelection = new Set(
    [...noteSelection].filter((id) => documentNotes.some((n) => n.id === id)),
  );
  drawDocumentNotes();
}
function drawDocumentNotes() {
  const d = selectedDocument;
  if (!d) return;
  drawDocumentNoteAnchors();
  const tools = $("document-note-tools");
  const toggle = button(languageText("수정 요청", "Requests"), () => {
    notesExpanded = !notesExpanded;
    noteLineFilter = null;
    drawDocumentNotes();
  });
  toggle.id = "document-notes-toggle";
  toggle.className = "icon icon-pencil";
  const open = documentNotes.filter((n) => !n.resolved),
    resolved = documentNotes.filter((n) => n.resolved),
    resolve = async (ids, done) => {
      await rpc("document_notes_resolve", {
        work_id: d.work_id,
        document_id: d.document_id,
        ids,
        resolved: done,
      });
      for (const id of ids) noteSelection.delete(id);
      await loadDocumentNotes(d);
    },
    resolvedList = () => {
      if (!resolved.length) return;
      const box = element("details", undefined, "notes-resolved");
      box.open = resolvedOpen;
      box.ontoggle = () => (resolvedOpen = box.open);
      box.append(
        element(
          "summary",
          languageText("해결된 요청 · ", "Resolved · ") + resolved.length,
        ),
      );
      for (const note of resolved) {
        const row = element("div", undefined, "note-resolved");
        row.dataset.note = note.id;
        row.append(
          element(
            "small",
            languageText("해결됨 ", "Resolved ") + documentTime(note.resolved),
          ),
          element("span", "v" + note.version + " · " + note.text),
          ...replyOf(note),
          button(languageText("다시 열기", "Reopen"), () =>
            resolve([note.id], false),
          ),
        );
        box.append(row);
      }
      host.append(box);
    };
  if (open.length)
    toggle.append(element("span", String(open.length), "note-count"));
  toggle.setAttribute("aria-expanded", String(notesExpanded));
  toggle.setAttribute("aria-controls", "document-notes");
  const add = button(languageText("+ 새 수정 요청", "+ New request"), () =>
    openDocumentNote(d, null, documentQuote, documentNoteAnchor),
  );
  add.id = "document-note-add";
  add.onmousedown = (e) => e.preventDefault();
  tools.replaceChildren(toggle);
  const host = $("document-notes");
  host.hidden = !notesExpanded;
  host.replaceChildren(add);
  updateDocumentQuote();
  if (!open.length) {
    host.append(
      element(
        "p",
        languageText(
          "문장을 선택하거나 줄 옆 +를 눌러 수정 요청을 남기세요. 여러 요청을 골라 AI에게 전달할 수 있습니다.",
          "Select a passage or use + beside a line to request changes. Select multiple requests to send to AI.",
        ),
        "muted",
      ),
    );
    resolvedList();
    return;
  }
  const send = button(
    languageText("선택 요청 확인·전달", "Review and send selected"),
    async () => {
      const ids = [...noteSelection];
      const result = await rpc("document_notes_prepare", {
        work_id: d.work_id,
        document_id: d.document_id,
        ids,
      });
      if (!sameNoteDocument(d))
        throw Error(
          languageText(
            "문서가 바뀌었습니다. 다시 선택하세요.",
            "The document changed. Select notes again.",
          ),
        );
      await openMacros(null, {
        ...result,
        sent: async () => {
          await rpc("document_notes_sent", {
            work_id: d.work_id,
            document_id: d.document_id,
            ids,
          });
          for (const id of ids) noteSelection.delete(id);
          await loadDocumentNotes(d);
        },
      });
    },
    "primary",
  );
  send.id = "document-notes-send";
  const count = element("span", "", "muted");
  const updateCount = () => {
    send.disabled = settle.disabled = !noteSelection.size;
    count.textContent =
      noteSelection.size + languageText("개 선택", " selected");
  };
  const settle = button(
    languageText("선택 요청 해결됨", "Resolve selected"),
    () => resolve([...noteSelection], true),
  );
  settle.id = "document-notes-resolve";
  const actions = element("div", undefined, "note-send-actions");
  actions.append(count, settle, send);
  host.append(actions);
  updateCount();
  const latest = Math.max(
    ...documentVersions
      .filter((v) => v.document_id === d.document_id)
      .map((v) => v.version),
    d.version,
  );
  if (noteLineFilter !== null) {
    const filter = element("div", undefined, "note-row");
    const all = button(languageText("모두 보기", "Show all"), () => {
      noteLineFilter = null;
      drawDocumentNotes();
    });
    const addHere = button(
      languageText("+ 이 줄 수정 요청", "+ Request change to this line"),
      () => {
        const block = $("document-content").querySelector(
          '[data-source-line="' + noteLineFilter + '"]',
        );
        if (block)
          openDocumentNote(d, null, block.dataset.noteQuote, {
            start: noteLineFilter,
            end: noteLineFilter,
          });
      },
    );
    filter.append(element("strong", "L" + noteLineFilter), all, addHere);
    host.append(filter);
  }
  for (const note of open.filter(
    (n) => noteLineFilter === null || noteCoversLine(n, noteLineFilter),
  )) {
    const card = element("div", undefined, "document-note");
    card.dataset.note = note.id;
    const row = element("div", undefined, "note-row");
    const check = element("input");
    check.type = "checkbox";
    check.checked = noteSelection.has(note.id);
    check.setAttribute(
      "aria-label",
      languageText("전달할 메모 선택: ", "Select note: ") +
        note.text.slice(0, 60),
    );
    check.onchange = () => {
      if (check.checked) noteSelection.add(note.id);
      else noteSelection.delete(note.id);
      updateCount();
    };
    const basis = button(
      "v" +
        note.version +
        (note.line_start
          ? " · L" +
            note.line_start +
            (note.line_end !== note.line_start ? "–L" + note.line_end : "")
          : "") +
        (note.version !== latest
          ? languageText(" · 과거 기준", " · older version")
          : ""),
      async () => {
        await readWorkDocument(
          d.work_id,
          d.document_id,
          note.version,
          $("document-split").dataset.view,
        );
        if (note.line_start)
          $("document-content")
            .querySelector('[data-source-line="' + note.line_start + '"]')
            ?.scrollIntoView({ block: "center" });
      },
      "note-basis",
    );
    basis.title = languageText(
      "메모를 쓴 기준 문서 열기",
      "Open the version this note refers to",
    );
    const stamp = element(
      "small",
      note.sent
        ? languageText("보냄 · ", "Sent · ") + documentTime(note.sent)
        : documentTime(note.updated),
      "muted",
    );
    row.append(check, basis, stamp);
    card.append(row);
    if (note.quote) card.append(element("blockquote", note.quote));
    card.append(element("p", note.text, "note-body"), ...replyOf(note));
    const edit = button(languageText("수정", "Edit"), () =>
      openDocumentNote(d, note),
    );
    const remove = button(languageText("삭제", "Delete"), async () => {
      if (
        !confirm(
          languageText(
            "이 메모를 삭제할까요? 문서 원문은 유지됩니다.",
            "Delete this note? The document stays unchanged.",
          ),
        )
      )
        return;
      await rpc("document_note_delete", {
        work_id: d.work_id,
        document_id: d.document_id,
        id: note.id,
      });
      await loadDocumentNotes(d);
    });
    const done = button(languageText("해결됨", "Resolved"), () =>
      resolve([note.id], true),
    );
    done.className = "note-resolve";
    const controls = element("div", undefined, "note-controls");
    controls.append(done, edit, remove);
    if (note.version < latest) {
      const compare = button(
        languageText(
          "요청 기준 → 최신 비교",
          "Compare request version → latest",
        ),
        async () => {
          await readWorkDocument(
            d.work_id,
            d.document_id,
            latest,
            $("document-split").dataset.view,
          );
          if (
            selectedDocument?.document_id !== d.document_id ||
            selectedDocument?.version !== latest ||
            activeDocumentWork() !== d.work_id
          )
            return;
          await showDocumentDiff(note.version);
          if (
            selectedDocument?.document_id !== d.document_id ||
            selectedDocument?.version !== latest ||
            !documentDiffMode
          )
            return;
          const context = element(
            "aside",
            undefined,
            "document-request-context",
          );
          context.append(
            element(
              "strong",
              languageText("확인할 수정 요청 · v", "Request to check · v") +
                note.version,
            ),
          );
          if (note.quote) context.append(element("blockquote", note.quote));
          context.append(
            element("p", note.text),
            button(
              languageText("원문 보기", "View original"),
              resetDocumentDiff,
            ),
          );
          $("document-diff").prepend(context);
        },
      );
      compare.className = "note-compare";
      controls.append(compare);
    }
    card.append(controls);
    host.append(card);
  }
  resolvedList();
}
function noteCoversLine(note, line) {
  return (
    !note.resolved &&
    note.version === selectedDocument?.version &&
    note.line_start !== null &&
    note.line_start <= line &&
    note.line_end >= line
  );
}
const lineText = (block) =>
  [...block.childNodes]
    .filter((node) => !node.matches?.("ul, ol"))
    .map((node) => node.textContent)
    .join(block.tagName === "TR" ? " " : "")
    .trim();
function drawDocumentNoteAnchors() {
  const d = selectedDocument,
    content = $("document-content");
  for (const marker of content.querySelectorAll(".note-anchor"))
    marker.remove();
  for (const block of content.querySelectorAll("[data-source-line]")) {
    const line = Number(block.dataset.sourceLine);
    block.dataset.noteQuote = lineText(block);
    const notes = documentNotes.filter((n) => noteCoversLine(n, line));
    block.classList.toggle("has-document-note", !!notes.length);
    if (!block.dataset.noteQuote) continue;
    const reveal = () => {
      noteLineFilter = line;
      noteSelection = new Set(
        [...noteSelection].filter((id) => notes.some((n) => n.id === id)),
      );
      notesExpanded = true;
      drawDocumentNotes();
      $("document-notes").scrollIntoView({ block: "nearest" });
    };
    const marker = button(
      notes.length ? String(notes.length) : "+",
      () => {
        if (notes.length) reveal();
        else
          openDocumentNote(d, null, block.dataset.noteQuote, {
            start: line,
            end: line,
          });
      },
      "note-anchor",
    );
    marker.setAttribute(
      "aria-label",
      "L" +
        line +
        " · " +
        (notes.length
          ? languageText("수정 요청·메모 ", "Requests / notes ") + notes.length
          : languageText("수정 요청 추가", "Request change")),
    );
    marker.title = marker.getAttribute("aria-label");
    marker.onmousedown = (e) => e.preventDefault();
    (block.tagName === "TR" ? block.firstElementChild : block).append(marker);
    block.onclick = (e) => {
      if (
        notes.length &&
        !e.target.closest("button") &&
        window.getSelection()?.isCollapsed
      )
        reveal();
    };
  }
}
export function updateDocumentQuote() {
  const selection = window.getSelection(),
    content = $("document-content");
  documentQuote =
    selection &&
    !selection.isCollapsed &&
    content.contains(selection.anchorNode) &&
    content.contains(selection.focusNode)
      ? selection.toString().trim()
      : "";
  documentNoteAnchor = null;
  if (documentQuote && selection.rangeCount) {
    const range = selection.getRangeAt(0),
      blocks = [...content.querySelectorAll("[data-source-line]")].filter(
        (block) => range.intersectsNode(block),
      );
    if (blocks.length)
      documentNoteAnchor = {
        start: Number(blocks[0].dataset.sourceLine),
        end: Number(blocks.at(-1).dataset.sourceLine),
      };
  }
  if (!documentQuote && content.querySelector(".document-html"))
    documentQuote = frameQuote;
  const add = $("document-note-add");
  if (add) {
    add.textContent = documentQuote
      ? languageText("+ 선택 부분 수정 요청", "+ Request change to selection")
      : languageText("+ 새 수정 요청", "+ New request");
    add.title = documentQuote
      ? languageText(
          "선택한 문장과 함께 저장",
          "Save with the selected passage",
        )
      : languageText("문서 전체에 메모", "Note about the whole document");
  }
}
document.addEventListener("selectionchange", updateDocumentQuote);
addEventListener("message", (event) => {
  const frame = $("document-content").querySelector(".document-html iframe");
  if (
    event.source !== frame?.contentWindow ||
    typeof event.data?.jipsaSelection !== "string"
  )
    return;
  frameQuote = event.data.jipsaSelection;
  updateDocumentQuote();
});
export function openDocumentNote(d, existing, quote = "", anchor = null) {
  if (!sameNoteDocument(d)) return;
  if (quote.length > documentQuoteMaxLength)
    throw Error(
      languageText(
        `인용할 부분을 ${documentQuoteMaxLength.toLocaleString("en-US")}자 이내로 선택하세요.`,
        `Select a passage of at most ${documentQuoteMaxLength.toLocaleString("en-US")} characters.`,
      ),
    );
  const dialog = $("document-note-dialog");
  if (dialog.open) return;
  const version = existing?.version ?? d.version;
  if (existing)
    anchor = existing.line_start
      ? { start: existing.line_start, end: existing.line_end }
      : null;
  quote = existing?.quote ?? quote;
  const heading = element("div", undefined, "macro-heading");
  const titles = element("div");
  const title = element(
    "h2",
    languageText(
      existing ? "요청·메모 수정" : "문서 수정 요청·메모",
      existing ? "Edit request / note" : "Document change request / note",
    ),
  );
  title.id = "document-note-title";
  titles.append(
    title,
    element(
      "p",
      d.name +
        " · v" +
        version +
        (anchor
          ? " · L" +
            anchor.start +
            (anchor.end !== anchor.start ? "–L" + anchor.end : "")
          : ""),
      "muted",
    ),
  );
  const input = element("textarea");
  input.id = "document-note-text";
  input.rows = 6;
  input.maxLength = documentNoteMaxLength;
  input.value = existing?.text || "";
  input.placeholder = languageText(
    "궁금한 점이나 바꾸고 싶은 내용을 적으세요.",
    "Write a question or a change you want.",
  );
  const original = input.value;
  let saving = false;
  const cancel = () => {
    if (
      !saving &&
      (input.value === original ||
        confirm(
          languageText(
            "저장하지 않은 메모를 닫을까요?",
            "Discard the unsaved note?",
          ),
        ))
    )
      dialog.close();
  };
  dialog.oncancel = (e) => {
    e.preventDefault();
    cancel();
  };
  const close = button("×", cancel, "macro-close");
  close.setAttribute("aria-label", languageText("닫기", "Close"));
  heading.append(titles, close);
  const body = element("div", undefined, "note-editor");
  if (quote) body.append(element("blockquote", quote));
  else
    body.append(
      element(
        "p",
        languageText("문서 전체에 대한 메모", "Note about the whole document"),
        "muted",
      ),
    );
  const label = element("label", languageText("메모", "Note"));
  label.htmlFor = input.id;
  body.append(label, input);
  const count = element("small", "", "muted");
  const save = button(
    languageText("저장", "Save"),
    async () => {
      saving = true;
      save.disabled = true;
      try {
        const result = await rpc("document_note_save", {
          work_id: d.work_id,
          document_id: d.document_id,
          version,
          quote,
          text: input.value,
          id: existing?.id || "",
          anchor,
        });
        dialog.close();
        if (sameNoteDocument(d)) {
          notesExpanded = true;
          noteLineFilter = anchor?.start ?? null;
          if (anchor) noteSelection = new Set([result.note.id]);
          else noteSelection.add(result.note.id);
          await loadDocumentNotes(d);
        }
      } finally {
        saving = false;
        update();
      }
    },
    "primary",
  );
  save.id = "document-note-save";
  function update() {
    count.textContent =
      input.value.length +
      " / " +
      documentNoteMaxLength.toLocaleString("en-US");
    save.disabled =
      saving ||
      !input.value.trim() ||
      input.value.length > documentNoteMaxLength;
  }
  input.oninput = update;
  const footer = element("div", undefined, "macro-footer");
  footer.append(count, save);
  dialog.replaceChildren(heading, body, footer);
  dialog.showModal();
  update();
  input.focus();
}
exposeToScripts(
  { openDocumentNote, updateDocumentQuote },
  {
    documentNotes: () => documentNotes,
    documentQuote: () => documentQuote,
    noteLineFilter: () => noteLineFilter,
    noteSelection: () => noteSelection,
  },
);
