import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readSync,
  realpathSync,
} from "node:fs";
import { resolve, basename } from "node:path";
import { TextDecoder } from "node:util";
import {
  cliName,
  fail,
  isOneLine,
  isPlainText,
  promptMaxLength,
  webProtocols,
} from "../contracts";
import { tagList, tagName } from "./tags";
import {
  documentKinds,
  documentMaxBytes,
  documentFolderMaxLength,
  documentNoteMaxLength,
  documentNotesSendMax,
  documentPurposeMaxLength,
  documentRefTitleMaxLength,
  documentRefsMax,
  documentQuoteMaxLength,
  documentSingle,
} from "../documents";
import {
  checkDocumentKind,
  DocumentRepository,
  DocumentVersion,
} from "./ports";
import { compareDocumentText } from "./document-diff";
function relatedDocumentLink(value: string) {
  if (!isOneLine(value) || /\s/.test(value)) return false;
  if (/^jipsa:\/\/.+$/.test(value)) return true;
  return (
    webProtocols.some((protocol) => value.startsWith(protocol + "//")) &&
    URL.canParse(value)
  );
}
function documentKind(value: string): string {
  if (!Object.hasOwn(documentKinds, value))
    fail("문서 종류: " + Object.keys(documentKinds).join(", "), "INVALID_KIND");
  return value;
}
function purposeText(purpose: unknown) {
  if (typeof purpose === "string" && !purpose.trim()) fail("목적을 적으세요");
  if (
    typeof purpose !== "string" ||
    purpose.trim().length > documentPurposeMaxLength ||
    !isOneLine(purpose)
  )
    fail(`목적은 ${documentPurposeMaxLength}자 이하 한 줄이어야 합니다`);
  return purpose.trim();
}
export class WorkDocuments {
  constructor(private repo: DocumentRepository) {}
  private work(work: string) {
    if (!this.repo.hasDocumentWork(work))
      fail("업무를 찾을 수 없습니다", "WORK_NOT_FOUND");
  }
  list(work: string) {
    this.work(work);
    return this.repo.listDocuments(work);
  }
  read(work: string, kind: string, version?: number) {
    this.work(work);
    if (typeof kind !== "string" || !kind.trim())
      fail("문서 종류 또는 ID가 필요합니다");
    if (
      version !== undefined &&
      (!Number.isSafeInteger(version) || version < 1)
    )
      fail("버전은 양의 정수여야 합니다");
    const found = this.repo.readDocument(work, kind, version);
    if (found) return found;
    const latest =
      version === undefined ? undefined : this.repo.readDocument(work, kind);
    return fail(
      latest
        ? `${kind} 문서에 v${version} 판이 없습니다. 최신 판은 v${latest.version}입니다`
        : "등록된 문서가 없습니다: " + kind,
      "DOCUMENT_NOT_FOUND",
    );
  }
  moveToFolder(work: string, document: string, folder: unknown) {
    if (
      typeof folder !== "string" ||
      folder.trim().length > documentFolderMaxLength ||
      !isOneLine(folder)
    )
      fail(`폴더 이름은 ${documentFolderMaxLength}자 이하 한 줄이어야 합니다`);
    if (this.read(work, document).document_id !== document)
      fail("정확한 문서 ID를 지정하세요");
    this.repo.saveDocumentFolder(work, document, folder.trim());
    return { document_id: document, folder: folder.trim() || null };
  }
  tag(work: string, document: string, name: unknown, add: boolean) {
    const tag = tagName(name),
      found =
        this.list(work).find((d) => d.document_id === document) ??
        fail("등록된 문서가 없습니다: " + document, "DOCUMENT_NOT_FOUND"),
      tags = add
        ? tagList([...(found.tags ?? []), tag])
        : (found.tags ?? []).filter((item) => item !== tag);
    this.repo.saveDocumentTag(work, document, tag, add);
    return { document_id: document, tags };
  }
  favorite(work: string, document: string, on: boolean) {
    if (!this.list(work).some((d) => d.document_id === document))
      fail("등록된 문서가 없습니다: " + document, "DOCUMENT_NOT_FOUND");
    this.repo.saveDocumentFavorite(work, document, on);
    return { document_id: document, favorite: on };
  }
  refs(work: string, document: string) {
    const json = this.repo.documentRefs(work, document);
    return (json ? JSON.parse(json) : []) as NonNullable<
      DocumentVersion["refs"]
    >;
  }
  setRefs(work: string, document: string, refs: unknown) {
    if (this.read(work, document).document_id !== document)
      fail("정확한 문서 ID를 지정하세요");
    if (!Array.isArray(refs) || refs.length > documentRefsMax)
      fail(`관련 문서는 ${documentRefsMax}개까지입니다`);
    const clean = refs.map((ref) => {
      const title = typeof ref?.title === "string" ? ref.title.trim() : "";
      if (title.length > documentRefTitleMaxLength || !isOneLine(title))
        fail(
          `관련 문서 설명은 ${documentRefTitleMaxLength}자 이내 한 줄입니다`,
        );
      if (ref?.kind === "doc") {
        if (
          typeof ref.value !== "string" ||
          ref.value === document ||
          !this.repo.locateDocument(ref.value)
        )
          fail(
            "관련 문서로 붙일 문서를 찾을 수 없습니다: " + ref?.value,
            "DOCUMENT_NOT_FOUND",
          );
        return { kind: "doc" as const, value: ref.value, title };
      }
      if (ref?.kind === "link" && typeof ref.value === "string") {
        const value = ref.value.trim();
        if (relatedDocumentLink(value))
          return { kind: "link" as const, value, title };
      }
      fail("관련 문서는 문서 ID나 http(s)·jipsa:// 링크로 붙이세요");
    });
    const once = clean.filter(
      (ref, at) =>
        clean.findIndex(
          (other) => other.kind === ref.kind && other.value === ref.value,
        ) === at,
    );
    this.repo.saveDocumentRefs(
      work,
      document,
      once.length ? JSON.stringify(once) : null,
    );
    return { document_id: document, refs: once };
  }
  locate(document: string) {
    return (
      this.repo.locateDocument(document) ??
      fail("등록된 문서가 없습니다: " + document, "DOCUMENT_NOT_FOUND")
    );
  }
  setPurpose(work: string, document: string, purpose: unknown) {
    const text = purposeText(purpose);
    if (this.read(work, document).document_id !== document)
      fail("정확한 문서 ID를 지정하세요");
    this.repo.saveDocumentPurpose(work, document, text);
    return { document_id: document, purpose: text };
  }
  compare(
    work: string,
    document: string,
    baseVersion: number,
    version: number,
  ) {
    if (
      !Number.isSafeInteger(baseVersion) ||
      baseVersion < 1 ||
      !Number.isSafeInteger(version) ||
      version < 1
    )
      fail("비교할 두 버전이 필요합니다");
    const after = this.read(work, document, version);
    if (after.document_id !== document) fail("비교할 문서 ID가 필요합니다");
    const before = this.read(work, after.document_id, baseVersion);
    return {
      document_id: after.document_id,
      name: after.name,
      kind: after.kind,
      base_version: before.version,
      version: after.version,
      ...compareDocumentText(before.content, after.content),
    };
  }
  notes(work: string, document: string) {
    const d = this.read(work, document);
    return this.repo.listDocumentNotes(work, d.document_id);
  }
  replyNote(work: string, id: string, reply: unknown) {
    if (!this.repo.documentNote(work, id))
      fail("메모를 찾을 수 없습니다", "NOTE_NOT_FOUND");
    if (
      typeof reply !== "string" ||
      !reply.trim() ||
      reply.length > documentNoteMaxLength ||
      !isPlainText(reply)
    )
      fail(
        `대응은 ${documentNoteMaxLength.toLocaleString("en-US")}자 이내의 글로 적으세요`,
      );
    this.repo.replyDocumentNote(work, id, reply.trim(), Date.now() / 1000);
    return this.repo.documentNote(work, id)!;
  }
  saveNote(
    work: string,
    document: string,
    version: number,
    text: string,
    quote = "",
    id = "",
    anchor: { start: number; end: number } | null = null,
  ) {
    if (!Number.isSafeInteger(version) || version < 1)
      fail("문서 버전이 필요합니다");
    const d = this.read(work, document, version);
    for (const [value, limit] of [
      [text, documentNoteMaxLength],
      [quote, documentQuoteMaxLength],
    ] as const)
      if (
        typeof value !== "string" ||
        value.length > limit ||
        !isPlainText(value)
      )
        fail(
          `메모는 ${documentNoteMaxLength.toLocaleString("en-US")}자, 인용은 ${documentQuoteMaxLength.toLocaleString("en-US")}자 이내의 일반 텍스트를 사용하세요`,
        );
    if (!text.trim()) fail("메모를 입력하세요");
    if (
      anchor !== null &&
      (!anchor ||
        !Number.isSafeInteger(anchor.start) ||
        !Number.isSafeInteger(anchor.end) ||
        anchor.start < 1 ||
        anchor.end < anchor.start ||
        anchor.end > d.content.split("\n").length)
    )
      fail("메모 위치는 기준 문서 안의 유효한 줄 범위여야 합니다");
    const previous = id
      ? this.notes(work, d.document_id).find((n) => n.id === id)
      : undefined;
    if (id && !previous) fail("메모를 찾을 수 없습니다", "NOTE_NOT_FOUND");
    if (
      previous &&
      (previous.version !== version ||
        previous.quote !== quote ||
        previous.line_start !== (anchor?.start ?? null) ||
        previous.line_end !== (anchor?.end ?? null))
    )
      fail("메모의 기준 문서와 인용은 변경할 수 없습니다");
    const now = Date.now() / 1000;
    return this.repo.saveDocumentNote({
      id: previous?.id ?? randomUUID(),
      work_id: work,
      document_id: d.document_id,
      version,
      quote,
      line_start: anchor?.start ?? null,
      line_end: anchor?.end ?? null,
      text,
      created: previous?.created ?? now,
      updated: now,
      sent: null,
      resolved: previous?.resolved ?? null,
      reply: previous?.reply ?? null,
      replied: previous?.replied ?? null,
    });
  }
  resolveNotes(
    work: string,
    document: string,
    ids: string[],
    resolved: boolean,
  ) {
    const d = this.read(work, document),
      notes = this.notes(work, d.document_id);
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.some((id) => !notes.some((n) => n.id === id))
    )
      fail("메모를 찾을 수 없습니다", "NOTE_NOT_FOUND");
    this.repo.resolveDocumentNotes(
      work,
      d.document_id,
      ids,
      resolved ? Date.now() / 1000 : null,
    );
  }
  markNotesSent(work: string, document: string, ids: string[]) {
    const d = this.read(work, document),
      notes = this.notes(work, d.document_id);
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.some((id) => !notes.some((n) => n.id === id))
    )
      fail("메모를 찾을 수 없습니다", "NOTE_NOT_FOUND");
    this.repo.markDocumentNotesSent(
      work,
      d.document_id,
      ids,
      Date.now() / 1000,
    );
  }
  deleteNote(work: string, document: string, id: string) {
    const d = this.read(work, document);
    if (!this.notes(work, d.document_id).some((n) => n.id === id))
      fail("메모를 찾을 수 없습니다", "NOTE_NOT_FOUND");
    this.repo.deleteDocumentNote(work, d.document_id, id);
  }
  notesPrompt(work: string, document: string, ids: string[], language = "ko") {
    const d = this.read(work, document);
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > documentNotesSendMax ||
      new Set(ids).size !== ids.length
    )
      fail(`전달할 메모를 1~${documentNotesSendMax}개 선택하세요`);
    const notes = this.notes(work, d.document_id);
    const selected = ids.map(
      (id) =>
        notes.find((n) => n.id === id) ??
        fail("메모를 찾을 수 없습니다", "NOTE_NOT_FOUND"),
    );
    const en = language === "en";
    const title = en ? "Review document notes" : "문서 메모 검토";
    const header = en
      ? `Handle each user note below. Answer questions and apply change requests to the document. Name conflicts with or effects on the plan, spec and code, and do not go beyond the notes.
Document: ${d.name} (${d.kind}, ID ${d.document_id}), latest v${d.version}.
Work CLI: ${cliName}
Latest version: read ${d.document_id} ${d.version}`
      : `아래 사용자 메모를 하나씩 처리하세요. 질문에는 답하고 변경 요청은 문서에 반영하세요. 기획·Spec·코드와 충돌하거나 영향을 받는 곳을 밝히고, 메모 밖으로 범위를 넓히지 마세요.
문서: ${d.name} (${d.kind}, ID ${d.document_id}), 최신 v${d.version}.
업무 CLI: ${cliName}
최신본 조회: read ${d.document_id} ${d.version}`;
    const body = selected
      .map((n, i) => {
        const outdated = n.version !== d.version;
        return `${i + 1}. v${n.version}${n.line_start ? " · L" + n.line_start + (n.line_end !== n.line_start ? "–L" + n.line_end : "") : ""}${outdated ? (en ? " (older version; compare with latest)" : " (과거 버전 기준 · 최신본과 대조)") : ""} · ${en ? "note ID" : "메모ID"} ${n.id}
${cliName} read ${d.document_id} ${n.version}
${n.quote ? (en ? "Quoted passage" : "인용") + ": " + JSON.stringify(n.quote) + "\n" : ""}${en ? "User note" : "사용자 메모"}:
${n.text}`;
      })
      .join("\n\n");
    const footer = en
      ? `Write the changed document to a file and register it: ${cliName} save ${d.kind} FILE --document ${d.document_id}. Then write how you handled each note with ${cliName} note reply NOTE_ID "response", one line each (what you changed or answered, or why you did not), and say the same in the conversation.`
      : `고친 문서는 파일로 쓴 뒤 ${cliName} save ${d.kind} FILE --document ${d.document_id}로 등록하세요. 그 뒤 메모마다 어떻게 대응했는지 ${cliName} note reply 메모ID "대응"으로 한 줄씩 적으세요(고친 것, 답한 것, 하지 않았다면 그 이유). 대화에도 같은 내용을 알리세요.`;
    const prompt = [header, body, footer].join("\n\n");
    if (prompt.length > promptMaxLength)
      fail(
        `지시문이 ${promptMaxLength.toLocaleString("en-US")}자를 넘습니다. 메모를 나누어 선택하세요`,
      );
    return {
      title,
      prompt,
      work_id: work,
      description: en
        ? "Review the notes and instruction before inserting."
        : "메모와 지시문을 확인·수정한 뒤 입력칸에 넣으세요.",
    };
  }
  find(work: string, kind: string, name: string) {
    const seen = new Set<string>(),
      matches = this.repo.listDocuments(work).filter((d) => {
        if (d.kind !== kind || seen.has(d.document_id)) return false;
        seen.add(d.document_id);
        return d.name === name;
      });
    if (matches.length > 1)
      fail(
        "같은 이름의 문서가 여러 개입니다. --document ID를 지정하세요",
        "AMBIGUOUS_DOCUMENT",
      );
    return matches[0]?.document_id ?? "";
  }
  recordRead(work: string, document: string, version: number, session: string) {
    this.repo.saveDocumentRead(work, document, session, version);
  }
  register(
    work: string,
    kind: string,
    path: string,
    bases: { kind: string; version: number }[] = [],
    documentId = "",
    purpose = "",
    session = "",
    actor: "user" | "cli" = "user",
  ) {
    this.work(work);
    documentKind(kind);
    const text = purpose ? purposeText(purpose) : "";
    if (documentId) {
      const current = this.read(work, documentId);
      if (current.document_id !== documentId)
        fail("정확한 문서 ID를 지정하세요");
      checkDocumentKind(current, kind);
    }
    if (documentSingle(kind) && !documentId)
      documentId =
        this.repo
          .listDocuments(work)
          .filter((doc) => doc.kind === kind)
          .sort((a, b) => b.created - a.created)[0]?.document_id ?? "";
    let file: string, fd: number;
    try {
      file = realpathSync(resolve(path));
      fd = openSync(
        file,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
    } catch {
      return fail("파일을 찾을 수 없습니다: " + path, "FILE_NOT_FOUND");
    }
    let content: string;
    try {
      const before = fstatSync(fd);
      if (!before.isFile() || before.size > documentMaxBytes)
        fail(
          `${documentMaxBytes / 1024 / 1024} MiB 이내의 UTF-8 파일을 사용하세요`,
          "FILE_LIMIT",
        );
      const bytes = Buffer.alloc(before.size + 1);
      // A bounded read also detects files growing after stat.
      let length = 0,
        count = 0;
      while (
        length < bytes.length &&
        (count = readSync(fd, bytes, length, bytes.length - length, null)) > 0
      )
        length += count;
      const after = fstatSync(fd);
      if (
        length !== before.size ||
        before.size !== after.size ||
        before.mtimeMs !== after.mtimeMs ||
        before.ctimeMs !== after.ctimeMs
      )
        fail("파일이 변경됐습니다. 다시 등록하세요", "FILE_CHANGED");
      try {
        content = new TextDecoder("utf-8", {
          fatal: true,
          ignoreBOM: true,
        }).decode(bytes.subarray(0, length));
      } catch {
        return fail("UTF-8 문서만 지원합니다", "INVALID_TEXT");
      }
    } finally {
      closeSync(fd);
    }
    const target = documentId || this.find(work, kind, basename(file));
    if (actor === "cli" && !text && !target && !documentSingle(kind))
      fail(
        "For a new document, write in one line with --purpose the question only this document answers. If list shows a document with an overlapping purpose, edit that document instead of creating a new one",
      );
    const basis = bases.map((b) => {
      const d = this.read(work, b.kind, b.version);
      return { kind: d.kind, version: d.version, document_id: d.document_id };
    });
    const saved = this.repo.saveDocument(
      {
        document_id: target,
        work_id: work,
        kind,
        name: basename(file),
        content,
        sha256: createHash("sha256").update(content).digest("hex"),
        bases: basis,
        created: Date.now() / 1000,
        path: null,
      },
      session,
    );
    if (text) this.repo.saveDocumentPurpose(work, saved.document_id, text);
    return saved;
  }
}
