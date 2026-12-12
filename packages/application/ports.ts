import { Data } from "../contracts";
import {
  type DocumentSendMode,
  documentStates,
  documentStatusActors,
} from "../documents";
export const repositoryTables = [
  "sessions",
  "works",
  "memos",
  "work_tasks",
  "session_guides",
  "session_moves",
  "session_agents",
  "deploys",
  "deploy_items",
  "task_links",
  "deploy_orders",
  "deploy_services",
  "document_drawings",
  "notices",
  "daily_reports",
  "daily_notes",
] as const;
export type Table = (typeof repositoryTables)[number];
export interface Repository {
  transaction<T>(run: () => T): T;
  rows(table: Table, filter?: Data): Data[];
  insert(table: Table, row: Data): void;
  update(table: Table, filter: Data, patch: Data): void;
  delete(table: Table, filter: Data): void;
  forget(columns: readonly string[], id: string): void;
}
export type RuntimeStatus = "running" | "not_running" | "exited";
export interface Runtime {
  launch(session: Data, resume: boolean, size: Data): Promise<void>;
  input(id: string, text: string): void;
  resize(id: string, cols: number, rows: number): void;
  stop(id: string): Promise<void>;
  status(id: string): RuntimeStatus;
  terminalId?(id: string): string | null;
  lastUsedAt?(id: string): number | null;
  startedAt?(id: string): number | null;
  error?(id: string): string | null;
  linkWork?(id: string, work: string | null): void;
}

export interface DocumentVersion {
  document_id: string;
  work_id: string;
  kind: string;
  version: number;
  name: string;
  content: string;
  sha256: string;
  bases: { kind: string; version: number; document_id?: string }[];
  created: number;
  folder?: string | null;
  purpose?: string | null;
  path?: string | null;
  tags?: string[];
  favorite?: number;
  refs?: { kind: "doc" | "link"; value: string; title: string }[];
}
export interface DocumentTransfer {
  kind: DocumentSendMode;
  from_work_id: string;
  from_document_id: string;
  from_version: number;
  to_work_id: string;
  to_document_id: string;
  name: string;
  sent_at: number;
}
export interface DocumentNote {
  id: string;
  work_id: string;
  document_id: string;
  version: number;
  quote: string;
  line_start: number | null;
  line_end: number | null;
  text: string;
  created: number;
  updated: number;
  sent: number | null;
  resolved: number | null;
  reply: string | null;
  replied: number | null;
}
export interface DocumentRepository {
  documentRefs(work: string, document: string): string | null;
  saveDocumentRefs(work: string, document: string, json: string | null): void;
  listDocumentNotes(work: string, document: string): DocumentNote[];
  documentNote(work: string, id: string): DocumentNote | undefined;
  replyDocumentNote(work: string, id: string, reply: string, at: number): void;
  saveDocumentNote(note: DocumentNote): DocumentNote;
  resolveDocumentNotes(
    work: string,
    document: string,
    ids: string[],
    at: number | null,
  ): void;
  markDocumentNotesSent(
    work: string,
    document: string,
    ids: string[],
    at: number,
  ): void;
  deleteDocumentNote(work: string, document: string, id: string): void;
  hasDocumentWork(work: string): boolean;
  listDocuments(work: string): Omit<DocumentVersion, "content">[];
  readDocument(
    work: string,
    selector: string,
    version?: number,
  ): DocumentVersion | undefined;
  saveDocument(
    document: Omit<DocumentVersion, "version">,
    session?: string,
  ): DocumentVersion;
  saveDocumentRead(
    work: string,
    document: string,
    session: string,
    version: number,
  ): void;
  saveDocumentFolder(work: string, document: string, folder: string): void;
  saveDocumentPurpose(work: string, document: string, purpose: string): void;
  saveDocumentFavorite(work: string, document: string, on: boolean): void;
  saveDocumentTag(
    work: string,
    document: string,
    tag: string,
    add: boolean,
  ): void;
  moveDocument(from: string, document: string, to: string): void;
  saveDocumentTransfer(transfer: DocumentTransfer): void;
  listDocumentTransfers(
    work: string,
  ): (DocumentTransfer & { from_title: string; to_title: string })[];
  locateDocument(document: string): string | undefined;
}

export interface UserMacro {
  id: string;
  title: string;
  description: string;
  instruction: string;
  include_context: boolean;
  created: number;
  updated: number;
}
export interface MacroRepository {
  listMacros(): UserMacro[];
  readMacro(id: string): UserMacro | undefined;
  saveMacro(macro: UserMacro): void;
  deleteMacro(id: string): void;
}

export interface DocumentStatusRecord {
  work_id: string;
  document_id: string;
  version: number;
  status: keyof typeof documentStates;
  evidence: string;
  actor: keyof typeof documentStatusActors;
  revision: number;
  updated: number;
}
export interface DocumentStatusRepository {
  listDocumentStatus(work: string, document?: string): DocumentStatusRecord[];
  saveDocumentStatus(
    progress: DocumentStatusRecord,
    expectedRevision: number,
  ): void;
}

export const activityKinds = [
  "read",
  "edit",
  "search",
  "command",
  "web",
  "agent",
  "other",
] as const;
export const activityAgentStates = ["working", "done", "stopped"] as const;
export type ActivityKind = (typeof activityKinds)[number];
export interface ActivityAgent {
  id: string;
  state: (typeof activityAgentStates)[number];
  started: number;
  ended: number | null;
  steps: number;
  last?: number;
  model?: string | null;
  effort?: string | null;
  teammate?: boolean;
}
export interface ActivityStep {
  id: string;
  kind: ActivityKind;
  title: string;
  note: string | null;
  path: string | null;
  started: number;
  ended: number | null;
  ok: boolean | null;
  agent?: ActivityAgent | null;
  assignee?: string | null;
  prompt?: string | null;
}
export interface ActivityBoard {
  question: string;
  asked: number;
  answered: number | null;
  answer: string | null;
  said?: { text: string; at: number }[];
  steps: ActivityStep[];
}
export interface ActivitySummary {
  state: "working" | "waiting";
  step: ActivityStep | null;
  since: number;
  agents?: (ActivityAgent & { name: string })[];
}
export interface ActivityDetail {
  text: string;
  start: number | null;
  total: number | null;
  truncated: boolean;
}
export interface ActivitySaid {
  who: "user" | "ai";
  at: number;
  text: string;
}
export interface ActivityFound extends ActivitySaid {
  count: number;
  before: ActivitySaid | null;
  after: ActivitySaid | null;
}
export interface ActivitySource {
  boards(
    session: Data,
    subagent?: string | null,
    alive?: number | null,
  ): ActivityBoard[];
  summary(session: Data, alive?: number | null): ActivitySummary | null;
  detail(
    session: Data,
    step: string,
    subagent?: string | null,
  ): ActivityDetail | null;
  agent(
    session: Data,
    subagent: string,
    alive?: number | null,
  ): ActivityAgent | null;
  effort(session: Data): string | null;
  turns(
    session: Data,
  ): { start: number; answered: number; answer: string | null }[];
  continued(session: Data): string | null;
  unstarted(session: Data): string | null;
  moved(from: string, to: string): void;
  forget(id: string): void;
  find(
    session: Data,
    query: unknown,
    before: unknown,
  ): { hits: ActivityFound[]; next: number | null };
}
