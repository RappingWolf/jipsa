import {
  Repository,
  DocumentRepository,
  DocumentStatusRepository,
} from "./ports";
import { documentSendModes } from "../documents";
import { WorkDocuments } from "./documents";

export class DocumentList {
  constructor(
    protected repo: Repository & DocumentRepository & DocumentStatusRepository,
  ) {}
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
            documentSendModes[t.kind].keepsSource &&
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
              !documentSendModes[t.kind].keepsSource &&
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
  favorites() {
    return this.repo.rows("works").flatMap((work) => {
      const all = this.repo.listDocuments(work.id);
      return all
        .filter(
          (d) =>
            d.favorite &&
            !all.some(
              (o) => o.document_id === d.document_id && o.version > d.version,
            ),
        )
        .map(({ work_id, document_id, version, name, folder, created }) => ({
          work_id,
          document_id,
          version,
          name,
          folder: folder ?? null,
          created,
        }));
    });
  }
}
