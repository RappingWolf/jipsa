import {
  commandExample,
  commandOption,
  confirmedValue,
  fail,
  isPlainText,
} from "../contracts";
import {
  DocumentRepository,
  DocumentStatusRepository,
  DocumentStatusRecord,
} from "./ports";
import { WorkDocuments } from "./documents";
import {
  documentEvidenceMaxLength,
  documentStateRules,
  documentStates,
  documentStatusActors,
} from "../documents";

export class DocumentStatus {
  constructor(protected repo: DocumentRepository & DocumentStatusRepository) {}
  list(work: string, document: string) {
    const doc = new WorkDocuments(this.repo).read(work, document);
    if (doc.document_id !== document) fail("정확한 문서 ID를 지정하세요");
    return this.repo.listDocumentStatus(work, document);
  }
  documents(work: string) {
    const history = this.repo.listDocumentStatus(work),
      transfers = this.repo.listDocumentTransfers(work),
      name = (id: string) => {
        const at = this.repo.locateDocument(id);
        return at && this.repo.readDocument(at, id)?.name;
      };
    return new WorkDocuments(this.repo).list(work).map((doc) => {
      const from = transfers
          .filter(
            (t) =>
              t.to_work_id === work && t.to_document_id === doc.document_id,
          )
          .at(-1),
        sent = transfers.filter(
          (t) =>
            t.kind === "copy" &&
            t.from_work_id === work &&
            t.from_document_id === doc.document_id,
        );
      return {
        ...doc,
        ...(doc.refs && {
          refs: doc.refs.map((ref) => {
            const found = ref.kind === "doc" && name(ref.value);
            return found ? { ...ref, name: found } : ref;
          }),
        }),
        progress: history
          .filter(
            (p) =>
              p.document_id === doc.document_id && p.version === doc.version,
          )
          .slice(0, 1),
        ...(from && {
          from: {
            kind: from.kind,
            work_id: from.from_work_id,
            work: from.from_title,
            document_id: from.from_document_id,
            version: from.from_version,
          },
        }),
        ...(sent.length && {
          sent: sent.map((t) => ({
            work_id: t.to_work_id,
            work: t.to_title,
            document_id: t.to_document_id,
          })),
        }),
      };
    });
  }
  moved(work: string) {
    const here = new Set(
      new WorkDocuments(this.repo).list(work).map((d) => d.document_id),
    );
    return [
      ...new Map(
        this.repo
          .listDocumentTransfers(work)
          .filter(
            (t) =>
              t.kind === "move" &&
              t.from_work_id === work &&
              !here.has(t.from_document_id),
          )
          .map((t) => [
            t.from_document_id,
            {
              document_id: t.from_document_id,
              name: t.name,
              work_id: t.to_work_id,
              work: t.to_title,
              sent_at: t.sent_at,
            },
          ]),
      ).values(),
    ];
  }
  record(
    work: string,
    document: string,
    version: number,
    status: unknown,
    evidence: unknown,
    expectedRevision: unknown,
    actor: DocumentStatusRecord["actor"],
    confirmed?: string,
  ) {
    const asked = confirmed?.trim();
    if (asked && typeof evidence === "string")
      evidence = [evidence.trim(), "사람 확인: " + asked]
        .filter(Boolean)
        .join(" · ");
    if (!Number.isSafeInteger(version) || version < 1)
      fail("문서 기준 버전을 지정하세요");
    const doc = new WorkDocuments(this.repo).read(work, document, version);
    if (doc.document_id !== document) fail("정확한 문서 ID를 지정하세요");
    if (typeof status !== "string" || !Object.hasOwn(documentStates, status))
      fail("문서 상태: " + Object.keys(documentStates).join(", "));
    if (
      typeof evidence !== "string" ||
      evidence.length > documentEvidenceMaxLength ||
      !isPlainText(evidence)
    )
      fail(
        `근거는 제어문자 없이 ${documentEvidenceMaxLength.toLocaleString("en-US")}자까지 입력하세요`,
      );
    if (
      documentStateRules[status as DocumentStatusRecord["status"]]
        .needsReason &&
      !evidence.trim()
    )
      fail("완료·대체·폐기 상태의 근거를 적으세요");
    if (
      !Number.isSafeInteger(expectedRevision) ||
      (expectedRevision as number) < 0
    )
      fail("조회한 상태 revision을 지정하세요. 기록이 없으면 0입니다");
    if (!Object.hasOwn(documentStatusActors, actor))
      fail("잘못된 기록 경로입니다");
    if (
      actor !== "user" &&
      !asked &&
      [
        status,
        this.repo
          .listDocumentStatus(work, document)
          .find((p) => p.version === version)?.status,
      ].some(
        (s) =>
          documentStateRules[s as DocumentStatusRecord["status"]]?.needsPerson,
      )
    )
      fail(
        `채택하거나 채택된 판을 바꾸려면 대화에서 사람에게 묻고, 받은 답을 넣어 다시 기록하세요: ${commandExample("record", `${document} ${version} ${status}`, "--reason")} ${commandOption("record", "--revision")} ${expectedRevision} ${commandOption("record", "--confirmed")} ${confirmedValue}. 고칠 내용이 있으면 새 판으로 저장하세요`,
      );
    const progress: DocumentStatusRecord = {
      work_id: work,
      document_id: document,
      version,
      status: status as DocumentStatusRecord["status"],
      evidence: evidence.trim(),
      actor,
      revision: (expectedRevision as number) + 1,
      updated: Date.now() / 1000,
    };
    this.repo.saveDocumentStatus(progress, expectedRevision as number);
    return progress;
  }
}
