import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import {
  mkdirSync,
  existsSync,
  chmodSync,
  readdirSync,
  statSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { cliName, Data, fail } from "../contracts";
import {
  Repository,
  Table,
  repositoryTables,
  DocumentRepository,
  checkDocumentKind,
  DocumentTransfer,
  DocumentVersion,
  DocumentNote,
  MacroRepository,
  UserMacro,
  DocumentStatusRepository,
  DocumentStatusRecord,
} from "../application/ports";
import { migrations } from "./migrations";
export const documentProgressAspect = "document";
export const schemaVersion = migrations.at(-1)![0];
const tables = new Set(repositoryTables);
export const movedDocumentTables = [
  "work_documents",
  "document_paths",
  "document_purposes",
  "document_reads",
  "document_notes",
  "document_progress",
  "document_tags",
  "document_favorites",
  "document_drawings",
  "document_refs",
];
export class SqliteRepository
  implements
    Repository,
    DocumentRepository,
    MacroRepository,
    DocumentStatusRepository
{
  private db: DatabaseSync;
  private columns = new Map<string, Set<string>>();
  backup: string | null = null;
  constructor(
    public path: string,
    migrate = true,
  ) {
    if (!migrate && !existsSync(path))
      fail("Jipsa 앱을 먼저 실행하세요", "DATABASE_NOT_FOUND");
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path);
    this.db.exec(
      "PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;",
    );
    const storedVersion = Number(
      this.db.prepare("PRAGMA user_version").get()?.user_version,
    );
    if (migrate && storedVersion > schemaVersion) {
      this.db.close();
      const before = readdirSync(dirname(path))
        .filter((name) =>
          name.startsWith(basename(path) + ".before-v" + storedVersion + "-"),
        )
        .sort()
        .at(-1);
      fail(
        `이 데이터는 더 새 버전의 Jipsa가 DB v${storedVersion}로 올렸습니다. 이 앱은 v${schemaVersion}까지 엽니다. 새 버전을 다시 설치하세요` +
          (before
            ? `. 올리기 전 데이터는 ${join(dirname(path), before)}에 있습니다`
            : ""),
        "VERSION_NEWER",
      );
    }
    if (!migrate && storedVersion !== schemaVersion) {
      this.db.close();
      fail("Jipsa 앱과 CLI의 DB 버전이 다릅니다", "VERSION_MISMATCH");
    }
    if (migrate)
      try {
        const existing = this.db.prepare("PRAGMA table_info(sessions)").all();
        if (
          storedVersion < schemaVersion &&
          (storedVersion > 0 || existing.length)
        ) {
          this.backup =
            path + ".before-v" + schemaVersion + "-" + Date.now() + ".bak";
          this.db.prepare("VACUUM INTO ?").run(this.backup);
          chmodSync(this.backup, 0o600);
        }
        if (storedVersion < schemaVersion)
          this.transaction(() => {
            for (const [version, run] of migrations)
              if (
                Number(
                  this.db.prepare("PRAGMA user_version").get()?.user_version,
                ) < version
              ) {
                run(this.db);
                this.db.exec(`PRAGMA user_version=${version}`);
              }
          });
        this.db.exec(
          "CREATE INDEX IF NOT EXISTS work_document_list ON work_documents (work_id, kind, document_id, version DESC, name, sha256, bases, created);",
        );
      } catch (error) {
        this.db.close();
        throw error;
      }
    chmodSync(path, 0o600);
    for (const table of tables)
      this.columns.set(
        table,
        new Set(
          this.db
            .prepare(`PRAGMA table_info(${table})`)
            .all()
            .map((r) => String(r.name)),
        ),
      );
  }
  listDocumentStatus(work: string, document?: string): DocumentStatusRecord[] {
    return this.db
      .prepare(
        "SELECT work_id,document_id,version,status,evidence,updated,actor,revision FROM document_progress WHERE aspect=? AND work_id=?" +
          (document ? " AND document_id=?" : "") +
          " ORDER BY version DESC, revision DESC, updated DESC",
      )
      .all(documentProgressAspect, ...(document ? [work, document] : [work]))
      .map((row) => ({ ...row })) as unknown as DocumentStatusRecord[];
  }
  saveDocumentStatus(progress: DocumentStatusRecord, expectedRevision: number) {
    this.transaction(() => {
      const current = this.db
        .prepare(
          "SELECT MAX(revision) AS revision FROM document_progress WHERE work_id=? AND document_id=? AND version=? AND aspect=?",
        )
        .get(
          progress.work_id,
          progress.document_id,
          progress.version,
          documentProgressAspect,
        );
      if (Number(current?.revision || 0) !== expectedRevision)
        fail(
          "문서 상태가 변경되었습니다. 최신 상태를 다시 읽어 주세요",
          "CONFLICT",
        );
      this.db
        .prepare(
          `INSERT INTO document_progress
        (work_id,document_id,version,aspect,status,evidence,actor,revision,updated) VALUES (?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          progress.work_id,
          progress.document_id,
          progress.version,
          documentProgressAspect,
          progress.status,
          progress.evidence,
          progress.actor,
          progress.revision,
          progress.updated,
        );
    });
  }
  listMacros(): UserMacro[] {
    return this.db
      .prepare("SELECT * FROM user_macros ORDER BY created,id")
      .all()
      .map(
        (row) =>
          ({
            ...row,
            include_context: !!row.include_context,
          }) as unknown as UserMacro,
      );
  }
  readMacro(id: string): UserMacro | undefined {
    const row = this.db.prepare("SELECT * FROM user_macros WHERE id=?").get(id);
    return row
      ? ({
          ...row,
          include_context: !!row.include_context,
        } as unknown as UserMacro)
      : undefined;
  }
  saveMacro(macro: UserMacro) {
    this.db
      .prepare(
        `INSERT INTO user_macros (id,title,description,instruction,include_context,created,updated)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,
      description=excluded.description,instruction=excluded.instruction,
      include_context=excluded.include_context,updated=excluded.updated`,
      )
      .run(
        macro.id,
        macro.title,
        macro.description,
        macro.instruction,
        Number(macro.include_context),
        macro.created,
        macro.updated,
      );
  }
  deleteMacro(id: string) {
    this.db.prepare("DELETE FROM user_macros WHERE id=?").run(id);
  }
  forget(columns: readonly string[], id: string) {
    this.db.exec("PRAGMA defer_foreign_keys=ON");
    for (const { name } of this.db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all())
      for (const column of this.db.prepare(`PRAGMA table_info(${name})`).all())
        if (columns.includes(String(column.name)))
          this.db.prepare(`DELETE FROM ${name} WHERE ${column.name}=?`).run(id);
  }
  private depth = 0;
  transaction<T>(run: () => T): T {
    if (this.depth) return run();
    this.db.exec("BEGIN IMMEDIATE");
    this.depth++;
    try {
      const result = run();
      this.db.exec("COMMIT");
      return result;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    } finally {
      this.depth--;
    }
  }
  private check(table: Table, data: Data) {
    if (
      !tables.has(table) ||
      Object.keys(data).some((k) => !this.columns.get(table)?.has(k))
    )
      throw Error("Invalid repository field");
  }
  private values(data: Data) {
    return Object.values(data).map((v) =>
      typeof v === "object" && v !== null ? JSON.stringify(v) : (v ?? null),
    );
  }
  private where(filter: Data) {
    return Object.keys(filter).length
      ? " WHERE " +
          Object.keys(filter)
            .map((k) => `${k} IS ?`)
            .join(" AND ")
      : "";
  }
  rows(table: Table, filter: Data = {}): Data[] {
    this.check(table, filter);
    return this.db
      .prepare(`SELECT * FROM ${table}${this.where(filter)}`)
      .all(...this.values(filter))
      .map((r) => ({ ...r }));
  }
  taskStates(work: string) {
    return this.db
      .prepare("SELECT status, kind FROM work_tasks WHERE work_id=?")
      .all(work) as ReturnType<Repository["taskStates"]>;
  }
  insert(table: Table, row: Data) {
    this.check(table, row);
    const keys = Object.keys(row);
    this.db
      .prepare(
        `INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`,
      )
      .run(...this.values(row));
  }
  delete(table: Table, filter: Data) {
    this.check(table, filter);
    if (!Object.keys(filter).length) throw Error("Delete filter required");
    this.db
      .prepare(`DELETE FROM ${table}${this.where(filter)}`)
      .run(...this.values(filter));
  }
  update(table: Table, filter: Data, patch: Data) {
    this.check(table, { ...filter, ...patch });
    if (!Object.keys(filter).length) throw Error("Update filter required");
    this.db
      .prepare(
        `UPDATE ${table} SET ${Object.keys(patch)
          .map((k) => `${k}=?`)
          .join(",")}${this.where(filter)}`,
      )
      .run(...this.values(patch), ...this.values(filter));
  }
  hasDocumentWork(work: string) {
    return !!this.db.prepare("SELECT id FROM works WHERE id=?").get(work);
  }
  private document(row: Record<string, any>): DocumentVersion {
    const { tags, refs_json, ...rest } = row;
    return {
      ...rest,
      bases: JSON.parse(row.bases),
      ...(tags ? { tags: JSON.parse(tags) } : {}),
      ...(refs_json ? { refs: JSON.parse(refs_json) } : {}),
    } as DocumentVersion;
  }
  listDocuments(work: string): Omit<DocumentVersion, "content">[] {
    return this.db
      .prepare(
        "SELECT d.document_id,d.work_id,d.kind,d.version,d.name,d.sha256,d.bases,d.created,f.folder,p.purpose,s.path,NULLIF((SELECT json_group_array(tag) FROM (SELECT tag FROM document_tags t WHERE t.work_id=d.work_id AND t.document_id=d.document_id ORDER BY t.rowid)),'[]') AS tags,EXISTS(SELECT 1 FROM document_favorites v WHERE v.work_id=d.work_id AND v.document_id=d.document_id) AS favorite,(SELECT refs_json FROM document_refs r WHERE r.work_id=d.work_id AND r.document_id=d.document_id) AS refs_json FROM work_documents d LEFT JOIN document_folders f ON f.work_id=d.work_id AND f.document_id=d.document_id LEFT JOIN document_purposes p ON p.work_id=d.work_id AND p.document_id=d.document_id LEFT JOIN document_paths s ON s.work_id=d.work_id AND s.document_id=d.document_id WHERE d.work_id=? ORDER BY d.kind,d.document_id,d.version DESC",
      )
      .all(work)
      .map((row) => this.document(row));
  }
  documentRefs(work: string, document: string) {
    return (
      (this.db
        .prepare(
          "SELECT refs_json FROM document_refs WHERE work_id=? AND document_id=?",
        )
        .get(work, document)?.refs_json as string | undefined) ?? null
    );
  }
  saveDocumentRefs(work: string, document: string, json: string | null) {
    this.db
      .prepare("DELETE FROM document_refs WHERE work_id=? AND document_id=?")
      .run(work, document);
    if (json)
      this.db
        .prepare("INSERT INTO document_refs VALUES (?,?,?)")
        .run(work, document, json);
  }
  saveDocumentFolder(work: string, document: string, folder: string) {
    if (folder)
      this.db
        .prepare(
          "INSERT INTO document_folders VALUES (?,?,?) ON CONFLICT(work_id,document_id) DO UPDATE SET folder=excluded.folder",
        )
        .run(work, document, folder);
    else
      this.db
        .prepare(
          "DELETE FROM document_folders WHERE work_id=? AND document_id=?",
        )
        .run(work, document);
  }
  moveDocument(from: string, document: string, to: string) {
    this.transaction(() => {
      this.db.exec("PRAGMA defer_foreign_keys=ON");
      for (const table of movedDocumentTables)
        this.db
          .prepare(
            `UPDATE ${table} SET work_id=? WHERE work_id=? AND document_id=?`,
          )
          .run(to, from, document);
      this.db
        .prepare(
          "DELETE FROM document_folders WHERE work_id=? AND document_id=?",
        )
        .run(from, document);
    });
  }
  saveDocumentTransfer(t: DocumentTransfer) {
    this.db
      .prepare("INSERT INTO document_transfers VALUES (?,?,?,?,?,?,?,?)")
      .run(
        t.kind,
        t.from_work_id,
        t.from_document_id,
        t.from_version,
        t.to_work_id,
        t.to_document_id,
        t.name,
        t.sent_at,
      );
  }
  listDocumentTransfers(work: string) {
    return this.db
      .prepare(
        "SELECT t.*,f.title AS from_title,o.title AS to_title FROM document_transfers t JOIN works f ON f.id=t.from_work_id JOIN works o ON o.id=t.to_work_id WHERE ? IN (t.from_work_id,t.to_work_id) ORDER BY t.sent_at",
      )
      .all(work) as unknown as (DocumentTransfer & {
      from_title: string;
      to_title: string;
    })[];
  }
  locateDocument(document: string) {
    return this.db
      .prepare("SELECT work_id FROM work_documents WHERE document_id=? LIMIT 1")
      .get(document)?.work_id as string | undefined;
  }
  saveDocumentTag(work: string, document: string, tag: string, add: boolean) {
    this.db
      .prepare(
        add
          ? "INSERT OR IGNORE INTO document_tags VALUES (?,?,?)"
          : "DELETE FROM document_tags WHERE work_id=? AND document_id=? AND tag=?",
      )
      .run(work, document, tag);
  }
  saveDocumentFavorite(work: string, document: string, on: boolean) {
    this.db
      .prepare(
        on
          ? "INSERT OR IGNORE INTO document_favorites VALUES (?,?)"
          : "DELETE FROM document_favorites WHERE work_id=? AND document_id=?",
      )
      .run(work, document);
  }
  saveDocumentPurpose(work: string, document: string, purpose: string) {
    this.db
      .prepare(
        "INSERT INTO document_purposes VALUES (?,?,?) ON CONFLICT(work_id,document_id) DO UPDATE SET purpose=excluded.purpose",
      )
      .run(work, document, purpose);
  }
  readDocument(work: string, selector: string, version?: number) {
    const ids = this.db
      .prepare(
        "SELECT DISTINCT document_id FROM work_documents WHERE work_id=? AND (document_id=? OR kind=?)",
      )
      .all(work, selector, selector);
    if (ids.length > 1)
      fail(
        "같은 종류의 문서가 여러 개입니다. list에서 document_id를 선택하세요",
        "AMBIGUOUS_DOCUMENT",
      );
    if (!ids.length) return undefined;
    const row =
      version === undefined
        ? this.db
            .prepare(
              "SELECT d.*,s.path FROM work_documents d LEFT JOIN document_paths s ON s.work_id=d.work_id AND s.document_id=d.document_id WHERE d.work_id=? AND d.document_id=? ORDER BY d.version DESC LIMIT 1",
            )
            .get(work, ids[0].document_id)
        : this.db
            .prepare(
              "SELECT d.*,s.path FROM work_documents d LEFT JOIN document_paths s ON s.work_id=d.work_id AND s.document_id=d.document_id WHERE d.work_id=? AND d.document_id=? AND d.version=?",
            )
            .get(work, ids[0].document_id, version);
    return row ? this.document(row) : undefined;
  }
  saveDocument(
    d: Omit<DocumentVersion, "version">,
    session = "",
  ): DocumentVersion {
    return this.transaction(() => {
      const id = d.document_id || randomUUID();
      const old = this.readDocument(d.work_id, id);
      if (d.document_id && !old)
        fail("등록된 문서가 없습니다", "DOCUMENT_NOT_FOUND");
      if (old) checkDocumentKind(old, d.kind);
      if (session && old && old.sha256 !== d.sha256) {
        const read = this.db
          .prepare(
            "SELECT version FROM document_reads WHERE work_id=? AND document_id=? AND session=?",
          )
          .get(d.work_id, id, session);
        if (!read || Number(read.version) < old.version)
          fail(
            read
              ? `다른 대화가 이 문서를 v${old.version}로 저장했습니다. 이 대화가 읽은 판은 v${read.version}입니다. ${cliName} read ${id}로 최신 판을 읽고 바뀐 부분을 합친 뒤 다시 저장하세요`
              : `이 대화는 이 문서의 최신 판(v${old.version})을 읽지 않았습니다. ${cliName} read ${id}로 읽고 바뀐 부분을 합친 뒤 저장하세요`,
            "CONFLICT",
          );
      }
      if (d.path)
        this.db
          .prepare(
            "INSERT INTO document_paths VALUES (?,?,?) ON CONFLICT(work_id,document_id) DO UPDATE SET path=excluded.path",
          )
          .run(d.work_id, id, d.path);
      const path = d.path || old?.path || null;
      const result =
        old &&
        old.sha256 === d.sha256 &&
        old.name === d.name &&
        JSON.stringify(old.bases) === JSON.stringify(d.bases)
          ? { ...old, path }
          : {
              ...d,
              document_id: id,
              version: (old?.version ?? 0) + 1,
              path,
            };
      if (result.version !== old?.version)
        this.db
          .prepare("INSERT INTO work_documents VALUES (?,?,?,?,?,?,?,?,?)")
          .run(
            id,
            d.work_id,
            d.kind,
            result.version,
            d.name,
            d.content,
            d.sha256,
            JSON.stringify(d.bases),
            d.created,
          );
      if (session)
        this.saveDocumentRead(d.work_id, id, session, result.version);
      return result;
    });
  }
  saveDocumentRead(
    work: string,
    document: string,
    session: string,
    version: number,
  ) {
    this.db
      .prepare(
        "INSERT INTO document_reads VALUES (?,?,?,?) ON CONFLICT(work_id,document_id,session) DO UPDATE SET version=excluded.version",
      )
      .run(work, document, session, version);
  }
  listDocumentNotes(work: string, document: string): DocumentNote[] {
    return this.db
      .prepare(
        "SELECT * FROM document_notes WHERE work_id=? AND document_id=? ORDER BY created,id",
      )
      .all(work, document) as unknown as DocumentNote[];
  }
  saveDocumentNote(note: DocumentNote): DocumentNote {
    this.db
      .prepare(
        `INSERT INTO document_notes (id,work_id,document_id,version,quote,text,created,updated,line_start,line_end)
      VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET text=excluded.text,updated=excluded.updated,sent=NULL`,
      )
      .run(
        note.id,
        note.work_id,
        note.document_id,
        note.version,
        note.quote,
        note.text,
        note.created,
        note.updated,
        note.line_start,
        note.line_end,
      );
    return note;
  }
  documentNote(work: string, id: string) {
    return this.db
      .prepare("SELECT * FROM document_notes WHERE work_id=? AND id=?")
      .get(work, id) as unknown as DocumentNote | undefined;
  }
  replyDocumentNote(work: string, id: string, reply: string, at: number) {
    this.db
      .prepare(
        "UPDATE document_notes SET reply=?, replied=? WHERE work_id=? AND id=?",
      )
      .run(reply, at, work, id);
  }
  resolveDocumentNotes(
    work: string,
    document: string,
    ids: string[],
    at: number | null,
  ) {
    this.db
      .prepare(
        `UPDATE document_notes SET resolved=? WHERE work_id=? AND document_id=? AND id IN (${ids.map(() => "?").join(",")})`,
      )
      .run(at, work, document, ...ids);
  }
  markDocumentNotesSent(
    work: string,
    document: string,
    ids: string[],
    at: number,
  ) {
    this.db
      .prepare(
        `UPDATE document_notes SET sent=? WHERE work_id=? AND document_id=? AND id IN (${ids.map(() => "?").join(",")})`,
      )
      .run(at, work, document, ...ids);
  }
  deleteDocumentNote(work: string, document: string, id: string) {
    this.db
      .prepare(
        "DELETE FROM document_notes WHERE work_id=? AND document_id=? AND id=?",
      )
      .run(work, document, id);
  }
  changeMark() {
    const { data_version } = this.db.prepare("PRAGMA data_version").get()!,
      { changes } = this.db.prepare("SELECT total_changes() AS changes").get()!;
    return data_version + ":" + changes;
  }
  close() {
    this.db.close();
  }
}
export function staleBackups(path: string, keep = 1) {
  const dir = dirname(path),
    prefix = basename(path) + ".before-";
  return readdirSync(dir)
    .filter((name) => name.startsWith(prefix) && name.endsWith(".bak"))
    .sort(
      (a, b) => statSync(join(dir, b)).mtimeMs - statSync(join(dir, a)).mtimeMs,
    )
    .slice(keep)
    .flatMap((name) => [name, name + "-shm", name + "-wal"])
    .map((name) => join(dir, name))
    .filter((file) => existsSync(file));
}
