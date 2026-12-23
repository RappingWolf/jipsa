const undo: [number, string][] = [
  [54, "DROP TABLE work_sections;"],
  [53, "ALTER TABLE notices DROP COLUMN target; DROP TABLE reminders;"],
  [52, "ALTER TABLE memos DROP COLUMN list_json;"],
  [
    51,
    "ALTER TABLE works ADD COLUMN kind TEXT NOT NULL DEFAULT 'dev' CHECK(kind IN ('dev','review'));",
  ],
  [
    50,
    "ALTER TABLE memos DROP COLUMN board; ALTER TABLE memos DROP COLUMN step; ALTER TABLE memos DROP COLUMN place;",
  ],
  [49, "ALTER TABLE daily_reports DROP COLUMN writer;"],
  [48, "DROP TABLE daily_reports; DROP TABLE daily_notes;"],
  [47, "DROP TABLE notices;"],
  [
    46,
    "ALTER TABLE document_notes DROP COLUMN reply; ALTER TABLE document_notes DROP COLUMN replied;",
  ],
  [45, "ALTER TABLE memos DROP COLUMN remind_on;"],
  [
    44,
    "ALTER TABLE memos DROP COLUMN session_id; ALTER TABLE memos DROP COLUMN opacity;",
  ],
  [43, "DROP TABLE document_refs;"],
  [42, "ALTER TABLE document_notes DROP COLUMN resolved;"],
  [41, "DROP TABLE deploy_services;"],
  [40, "DROP TABLE document_drawings;"],
  [39, "DROP TABLE deploy_orders;"],
  [38, "DROP TABLE task_links;"],
  [
    37,
    "ALTER TABLE memos DROP COLUMN author; ALTER TABLE memos DROP COLUMN card_x; ALTER TABLE memos DROP COLUMN card_y; DROP TABLE document_favorites;",
  ],
  [36, "ALTER TABLE memos RENAME TO improvements;"],
  [35, "ALTER TABLE session_moves DROP COLUMN continued_as;"],
  [
    30,
    "ALTER TABLE deploy_items DROP COLUMN note; ALTER TABLE deploy_items DROP COLUMN link;",
  ],
  [
    29,
    "ALTER TABLE improvements DROP COLUMN name; ALTER TABLE improvements DROP COLUMN color; ALTER TABLE improvements DROP COLUMN work_id; ALTER TABLE improvements DROP COLUMN task; ALTER TABLE improvements DROP COLUMN width; ALTER TABLE improvements DROP COLUMN height; ALTER TABLE improvements DROP COLUMN rotation; ALTER TABLE improvements DROP COLUMN position;",
  ],
  [28, "ALTER TABLE work_tasks DROP COLUMN parent;"],
  [27, "ALTER TABLE work_tasks DROP COLUMN position;"],
  [26, "ALTER TABLE works DROP COLUMN show_deploy_tag;"],
  [25, "ALTER TABLE works DROP COLUMN kind;"],
  [
    23,
    "ALTER TABLE work_tasks DROP COLUMN kind; ALTER TABLE work_tasks DROP COLUMN story;",
  ],
  [22, "ALTER TABLE document_notes DROP COLUMN sent;"],
];
export function downgradeSql(version: number, older = "") {
  return [
    ...undo.filter(([from]) => from > version).map(([, sql]) => sql),
    older,
    `PRAGMA user_version=${version};`,
  ].join(" ");
}
