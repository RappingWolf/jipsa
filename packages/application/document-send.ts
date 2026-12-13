import { fail } from "../contracts";
import {
  type DocumentSendMode,
  documentLink,
  documentSendModes,
  documentSendable,
} from "../documents";
import { WorkDocuments } from "./documents";
import { DocumentRepository, Repository } from "./ports";
import { WorkTasks } from "./work-tasks";

export function sendDocument(
  repo: Repository & DocumentRepository,
  work: string,
  document: string,
  to: string,
  mode: unknown,
) {
  if (typeof mode !== "string" || !Object.hasOwn(documentSendModes, mode))
    fail(`--as는 ${Object.keys(documentSendModes).join(" 또는 ")}입니다`);
  const kind = mode as DocumentSendMode;
  const { keepsSource } = documentSendModes[kind];
  if (to === work) fail("이 업무가 아닌 다른 업무를 고르세요");
  const target =
    repo.rows("works", { id: to })[0] ??
    fail("업무를 찾을 수 없습니다", "WORK_NOT_FOUND");
  const docs = new WorkDocuments(repo),
    doc = docs.read(work, document);
  if (doc.document_id !== document) fail("정확한 문서 ID를 지정하세요");
  if (!documentSendable(doc))
    fail(
      "목표 문서는 다른 업무로 보낼 수 없습니다. 받는 업무의 목표는 그 업무에서 save goal로 정하세요. 내용을 넘기려면 다른 종류로 저장해 보내거나 continue --summary에 담으세요",
    );
  return repo.transaction(() => {
    const listed = docs.list(work).find((d) => d.document_id === document)!;
    let id = document;
    if (keepsSource) {
      id = repo.saveDocument({
        document_id: "",
        work_id: to,
        kind: doc.kind,
        name: doc.name,
        content: doc.content,
        sha256: doc.sha256,
        bases: [],
        created: Date.now() / 1000,
        path: null,
      }).document_id;
      if (listed.purpose) repo.saveDocumentPurpose(to, id, listed.purpose);
      for (const tag of listed.tags ?? [])
        repo.saveDocumentTag(to, id, tag, true);
    } else {
      repo.moveDocument(work, document, to);
      new WorkTasks(repo).linkMovedDocument(work, document, [
        target.title,
        doc.name,
      ]);
    }
    repo.saveDocumentTransfer({
      kind,
      from_work_id: work,
      from_document_id: document,
      from_version: doc.version,
      to_work_id: to,
      to_document_id: id,
      name: doc.name,
      sent_at: Date.now() / 1000,
    });
    return {
      mode,
      work_id: to,
      document_id: id,
      version: keepsSource ? 1 : doc.version,
      link: documentLink(id),
    };
  });
}
