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
    ) {
      const names = (
        Object.keys(documentStates) as DocumentStatusRecord["status"][]
      )
        .filter((state) => documentStateRules[state].needsReason)
        .map((state) => documentStates[state]);
      fail(`${names.join("·")} 상태의 근거를 적으세요`);
    }
    if (
      !Number.isSafeInteger(expectedRevision) ||
      (expectedRevision as number) < 0
    )
      fail("조회한 상태 revision을 지정하세요. 기록이 없으면 0입니다");
    if (!Object.hasOwn(documentStatusActors, actor))
      fail("잘못된 기록 경로입니다");
    if (
      !documentStatusActors[actor].person &&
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
