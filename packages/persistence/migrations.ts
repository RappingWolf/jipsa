import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const migrations: [number, (db: DatabaseSync) => void][] = [
  [
    2,
    (db) => {
      const existing = db.prepare("PRAGMA table_info(sessions)").all();
      if (!existing.some((r) => r.name === "work_id")) {
        db.exec(readFileSync(join(__dirname, "baseline.sql"), "utf8"));
        return;
      }
      const names = new Set(existing.map((r) => r.name));
      const columns = [
        "id",
        "version",
        "agent",
        "cwd",
        "created",
        "updated_at",
        "title",
        "provider_session_id",
        "launched_at",
      ];
      const expressions = columns.map((name) =>
        names.has(name)
          ? name === "updated_at"
            ? "COALESCE(updated_at, created)"
            : name
          : name === "updated_at"
            ? "created"
            : "NULL",
      );
      for (const table of [
        "session_links",
        "handoffs",
        "changes",
        "history",
        "evidence",
        "decisions",
        "workflow_runs",
      ])
        db.exec(`DROP TABLE IF EXISTS ${table}`);
      db.exec("ALTER TABLE sessions RENAME TO sessions_before_reset");
      db.exec(readFileSync(join(__dirname, "baseline.sql"), "utf8"));
      db.exec(
        `INSERT INTO sessions (${columns.join(",")}) SELECT ${expressions.join(",")} FROM sessions_before_reset`,
      );
      db.exec("DROP TABLE sessions_before_reset; DROP TABLE IF EXISTS works;");
    },
  ],
  [
    3,
    (db) =>
      db.exec(`CREATE TABLE works (
          id TEXT PRIMARY KEY, title TEXT NOT NULL, brief TEXT NOT NULL,
          references_json TEXT NOT NULL, created REAL NOT NULL
        );
        ALTER TABLE sessions ADD COLUMN work_id TEXT REFERENCES works(id);
        ALTER TABLE sessions ADD COLUMN initial_prompt TEXT;`),
  ],
  [
    4,
    (db) =>
      db.exec(`ALTER TABLE sessions ADD COLUMN model TEXT;
          ALTER TABLE sessions ADD COLUMN effort TEXT;`),
  ],
  [
    6,
    (db) =>
      db.exec(`CREATE TABLE improvements (
          id TEXT PRIMARY KEY, content TEXT NOT NULL,
          version INTEGER NOT NULL, created REAL NOT NULL, updated_at REAL NOT NULL
        );`),
  ],
  [
    7,
    (db) =>
      db.exec(`CREATE TABLE work_documents (
        work_id TEXT NOT NULL REFERENCES works(id), kind TEXT NOT NULL,
        version INTEGER NOT NULL, name TEXT NOT NULL, content TEXT NOT NULL,
        sha256 TEXT NOT NULL, bases TEXT NOT NULL, created REAL NOT NULL,
        PRIMARY KEY(work_id,kind,version));`),
  ],
  [
    8,
    (db) => {
      const rows = db
        .prepare("SELECT * FROM work_documents ORDER BY work_id,kind,version")
        .all();
      const identities = new Map<string, string>();
      const references = new Map<string, string>();
      for (const row of rows) {
        const key = JSON.stringify([row.work_id, row.kind, row.name]);
        if (!identities.has(key)) identities.set(key, randomUUID());
        references.set(
          JSON.stringify([row.work_id, row.kind, row.version]),
          identities.get(key)!,
        );
      }
      db.exec(`ALTER TABLE work_documents RENAME TO work_documents_before_identity;
          CREATE TABLE work_documents (
            document_id TEXT NOT NULL, work_id TEXT NOT NULL REFERENCES works(id), kind TEXT NOT NULL,
            version INTEGER NOT NULL, name TEXT NOT NULL, content TEXT NOT NULL,
            sha256 TEXT NOT NULL, bases TEXT NOT NULL, created REAL NOT NULL,
            PRIMARY KEY(work_id,document_id,version));`);
      const insert = db.prepare(
        "INSERT INTO work_documents VALUES (?,?,?,?,?,?,?,?,?)",
      );
      for (const row of rows) {
        const bases = JSON.parse(String(row.bases)).map((basis: any) => ({
          ...basis,
          document_id: references.get(
            JSON.stringify([row.work_id, basis.kind, basis.version]),
          ),
        }));
        insert.run(
          identities.get(JSON.stringify([row.work_id, row.kind, row.name]))!,
          row.work_id,
          row.kind,
          row.version,
          row.name,
          row.content,
          row.sha256,
          JSON.stringify(bases),
          row.created,
        );
      }
      db.exec(
        "DROP TABLE work_documents_before_identity; DROP TABLE IF EXISTS workflow_runs;",
      );
    },
  ],
  [
    9,
    (db) =>
      db.exec(
        "ALTER TABLE sessions ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;",
      ),
  ],
  [
    10,
    (db) =>
      db.exec(`
        ALTER TABLE sessions ADD COLUMN mark TEXT NOT NULL DEFAULT 'normal' CHECK(mark IN ('normal','reference','unneeded'));
        ALTER TABLE sessions ADD COLUMN last_used_at REAL;
      `),
  ],
  [
    11,
    (db) =>
      db.exec(`
        CREATE TABLE document_notes (
          id TEXT PRIMARY KEY, work_id TEXT NOT NULL, document_id TEXT NOT NULL,
          version INTEGER NOT NULL, quote TEXT NOT NULL, text TEXT NOT NULL,
          created REAL NOT NULL, updated REAL NOT NULL,
          FOREIGN KEY(work_id,document_id,version) REFERENCES work_documents(work_id,document_id,version)
        );
        CREATE INDEX document_notes_document ON document_notes(work_id,document_id,created);
      `),
  ],
  [
    12,
    (db) =>
      db.exec(`
        ALTER TABLE document_notes ADD COLUMN line_start INTEGER CHECK(line_start IS NULL OR line_start >= 1);
        ALTER TABLE document_notes ADD COLUMN line_end INTEGER CHECK((line_start IS NULL AND line_end IS NULL) OR (line_start IS NOT NULL AND line_end IS NOT NULL AND line_end >= line_start));
      `),
  ],
  [
    13,
    (db) =>
      db.exec(`
        CREATE TABLE user_macros (
          id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL,
          instruction TEXT NOT NULL, include_context INTEGER NOT NULL CHECK(include_context IN (0,1)),
          created REAL NOT NULL, updated REAL NOT NULL
        );
      `),
  ],
  [
    14,
    (db) =>
      db.exec(`
        CREATE TABLE document_progress (
          work_id TEXT NOT NULL, document_id TEXT NOT NULL, version INTEGER NOT NULL,
          status TEXT NOT NULL CHECK(status IN ('todo','doing','done')),
          evidence TEXT NOT NULL, updated REAL NOT NULL,
          PRIMARY KEY(work_id,document_id,version),
          FOREIGN KEY(work_id,document_id,version) REFERENCES work_documents(work_id,document_id,version)
        );
      `),
  ],
  [
    15,
    (db) =>
      db.exec(`
        ALTER TABLE document_progress RENAME TO document_progress_before_status;
        CREATE TABLE document_progress (
          work_id TEXT NOT NULL, document_id TEXT NOT NULL, version INTEGER NOT NULL,
          aspect TEXT NOT NULL CHECK(aspect IN ('document','implementation')),
          status TEXT NOT NULL,
          evidence TEXT NOT NULL, updated REAL NOT NULL,
          actor TEXT NOT NULL CHECK(actor IN ('user','cli','unknown')),
          revision INTEGER NOT NULL CHECK(revision > 0),
          CHECK((aspect='document' AND status IN ('draft','review','ready','superseded')) OR
                (aspect='implementation' AND status IN ('todo','doing','done'))),
          PRIMARY KEY(work_id,document_id,version,aspect,revision),
          FOREIGN KEY(work_id,document_id,version) REFERENCES work_documents(work_id,document_id,version)
        );
        INSERT INTO document_progress (work_id,document_id,version,status,evidence,updated,aspect,actor,revision)
          SELECT work_id,document_id,version,status,evidence,updated,'implementation','unknown',1 FROM document_progress_before_status;
        DROP TABLE document_progress_before_status;
      `),
  ],
  [
    16,
    (db) =>
      db.exec(`
        ALTER TABLE works ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','done'));
        ALTER TABLE works ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE improvements ADD COLUMN status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','done'));
        ALTER TABLE improvements ADD COLUMN archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1));
      `),
  ],
  [
    17,
    (db) =>
      db.exec(`
        CREATE TABLE IF NOT EXISTS document_folders (
          work_id TEXT NOT NULL REFERENCES works(id), document_id TEXT NOT NULL,
          folder TEXT NOT NULL, PRIMARY KEY(work_id,document_id)
        );
      `),
  ],
  [
    18,
    (db) =>
      db.exec(`
        CREATE TABLE IF NOT EXISTS work_tasks (
          work_id TEXT NOT NULL REFERENCES works(id), number INTEGER NOT NULL CHECK(number > 0),
          title TEXT NOT NULL, criteria TEXT NOT NULL,
          status TEXT NOT NULL CHECK(status IN ('backlog','todo','doing','review','done')),
          important INTEGER NOT NULL DEFAULT 0 CHECK(important IN (0,1)),
          blocked TEXT, evidence TEXT NOT NULL DEFAULT '', record_json TEXT NOT NULL DEFAULT '{}',
          done_by TEXT CHECK(done_by IN ('user','cli')), done_at REAL,
          version INTEGER NOT NULL DEFAULT 1, created REAL NOT NULL, updated REAL NOT NULL,
          PRIMARY KEY(work_id,number)
        );
      `),
  ],
  [
    19,
    (db) =>
      db.exec(`
        ALTER TABLE document_progress RENAME TO document_progress_before_obsolete;
        CREATE TABLE document_progress (
          work_id TEXT NOT NULL, document_id TEXT NOT NULL, version INTEGER NOT NULL,
          aspect TEXT NOT NULL CHECK(aspect IN ('document','implementation')),
          status TEXT NOT NULL,
          evidence TEXT NOT NULL, updated REAL NOT NULL,
          actor TEXT NOT NULL CHECK(actor IN ('user','cli','unknown')),
          revision INTEGER NOT NULL CHECK(revision > 0),
          CHECK((aspect='document' AND status IN ('draft','review','ready','superseded','obsolete')) OR
                (aspect='implementation' AND status IN ('todo','doing','done'))),
          PRIMARY KEY(work_id,document_id,version,aspect,revision),
          FOREIGN KEY(work_id,document_id,version) REFERENCES work_documents(work_id,document_id,version)
        );
        INSERT INTO document_progress (work_id,document_id,version,aspect,status,evidence,updated,actor,revision)
          SELECT work_id,document_id,version,aspect,status,evidence,updated,actor,revision FROM document_progress_before_obsolete;
        DROP TABLE document_progress_before_obsolete;
      `),
  ],
  [
    20,
    (db) =>
      db.exec(`
        CREATE TABLE IF NOT EXISTS document_purposes (
          work_id TEXT NOT NULL REFERENCES works(id), document_id TEXT NOT NULL,
          purpose TEXT NOT NULL, PRIMARY KEY(work_id,document_id)
        );
      `),
  ],
  [
    21,
    (db) =>
      db.exec(`
        ALTER TABLE work_tasks RENAME TO work_tasks_before_cancel;
        CREATE TABLE work_tasks (
          work_id TEXT NOT NULL REFERENCES works(id), number INTEGER NOT NULL CHECK(number > 0),
          title TEXT NOT NULL, criteria TEXT NOT NULL,
          status TEXT NOT NULL CHECK(status IN ('backlog','todo','doing','review','done','cancelled')),
          important INTEGER NOT NULL DEFAULT 0 CHECK(important IN (0,1)),
          blocked TEXT, evidence TEXT NOT NULL DEFAULT '', record_json TEXT NOT NULL DEFAULT '{}',
          done_by TEXT CHECK(done_by IN ('user','cli')), done_at REAL,
          version INTEGER NOT NULL DEFAULT 1, created REAL NOT NULL, updated REAL NOT NULL,
          PRIMARY KEY(work_id,number)
        );
        INSERT INTO work_tasks (work_id,number,title,criteria,status,important,blocked,evidence,record_json,done_by,done_at,version,created,updated)
          SELECT work_id,number,title,criteria,status,important,blocked,evidence,record_json,done_by,done_at,version,created,updated FROM work_tasks_before_cancel;
        DROP TABLE work_tasks_before_cancel;
      `),
  ],
  [
    22,
    (db) =>
      db.exec(`
        ALTER TABLE document_notes ADD COLUMN sent REAL;
        CREATE TABLE IF NOT EXISTS document_paths (
          work_id TEXT NOT NULL REFERENCES works(id), document_id TEXT NOT NULL,
          path TEXT NOT NULL, PRIMARY KEY(work_id,document_id)
        );
        CREATE TABLE IF NOT EXISTS document_reads (
          work_id TEXT NOT NULL REFERENCES works(id), document_id TEXT NOT NULL,
          session TEXT NOT NULL, version INTEGER NOT NULL, PRIMARY KEY(work_id,document_id,session)
        );
        CREATE TABLE IF NOT EXISTS session_guides (
          session_id TEXT PRIMARY KEY REFERENCES sessions(id), work_id TEXT
        );
      `),
  ],
  [
    23,
    (db) =>
      db.exec(`
        ALTER TABLE work_tasks ADD COLUMN kind TEXT NOT NULL DEFAULT 'task' CHECK(kind IN ('task','story'));
        ALTER TABLE work_tasks ADD COLUMN story INTEGER;
      `),
  ],
  [
    24,
    (db) =>
      db.exec(`
        ALTER TABLE document_progress RENAME TO document_progress_before_adopted;
        CREATE TABLE document_progress (
          work_id TEXT NOT NULL, document_id TEXT NOT NULL, version INTEGER NOT NULL,
          aspect TEXT NOT NULL CHECK(aspect IN ('document','implementation')),
          status TEXT NOT NULL,
          evidence TEXT NOT NULL, updated REAL NOT NULL,
          actor TEXT NOT NULL CHECK(actor IN ('user','cli','unknown')),
          revision INTEGER NOT NULL CHECK(revision > 0),
          CHECK((aspect='document' AND status IN ('draft','review','ready','adopted','superseded','obsolete')) OR
                (aspect='implementation' AND status IN ('todo','doing','done'))),
          PRIMARY KEY(work_id,document_id,version,aspect,revision),
          FOREIGN KEY(work_id,document_id,version) REFERENCES work_documents(work_id,document_id,version)
        );
        INSERT INTO document_progress (work_id,document_id,version,aspect,status,evidence,updated,actor,revision)
          SELECT work_id,document_id,version,aspect,status,evidence,updated,actor,revision FROM document_progress_before_adopted;
        DROP TABLE document_progress_before_adopted;
      `),
  ],
  [
    25,
    (db) =>
      db.exec(`
        ALTER TABLE works ADD COLUMN kind TEXT NOT NULL DEFAULT 'dev' CHECK(kind IN ('dev','review'));
      `),
  ],
  [
    26,
    (db) =>
      db.exec(`
        CREATE TABLE IF NOT EXISTS deploys (
          id TEXT PRIMARY KEY, name TEXT NOT NULL, planned_on TEXT, closed_at REAL,
          note TEXT NOT NULL DEFAULT ''
        );
        CREATE TABLE IF NOT EXISTS deploy_items (
          deploy_id TEXT NOT NULL, work_id TEXT NOT NULL, number INTEGER NOT NULL,
          services_json TEXT NOT NULL,
          state TEXT NOT NULL CHECK(state IN ('pending','deployed','delayed','rolled_back')),
          updated REAL NOT NULL, PRIMARY KEY(deploy_id,work_id,number)
        );
        ALTER TABLE works ADD COLUMN show_deploy_tag INTEGER NOT NULL DEFAULT 1 CHECK(show_deploy_tag IN (0,1));
      `),
  ],
  [
    27,
    (db) =>
      db.exec(`
        ALTER TABLE work_tasks ADD COLUMN position REAL;
      `),
  ],
  [
    28,
    (db) =>
      db.exec(`
        ALTER TABLE work_tasks ADD COLUMN parent INTEGER;
      `),
  ],
  [
    29,
    (db) =>
      db.exec(`
        ALTER TABLE improvements ADD COLUMN name TEXT NOT NULL DEFAULT '';
        ALTER TABLE improvements ADD COLUMN color TEXT NOT NULL DEFAULT 'yellow' CHECK(color IN ('yellow','pink','sky','green','purple'));
        ALTER TABLE improvements ADD COLUMN work_id TEXT;
        ALTER TABLE improvements ADD COLUMN task INTEGER;
        ALTER TABLE improvements ADD COLUMN width REAL;
        ALTER TABLE improvements ADD COLUMN height REAL;
        ALTER TABLE improvements ADD COLUMN rotation REAL NOT NULL DEFAULT 0;
        ALTER TABLE improvements ADD COLUMN position REAL;
      `),
  ],
  [
    30,
    (db) =>
      db.exec(`
        ALTER TABLE deploy_items ADD COLUMN note TEXT NOT NULL DEFAULT '';
        ALTER TABLE deploy_items ADD COLUMN link TEXT NOT NULL DEFAULT '';
      `),
  ],
  [
    31,
    (db) =>
      db.exec(`
        CREATE TABLE IF NOT EXISTS session_moves (
          session_id TEXT NOT NULL REFERENCES sessions(id), from_work_id TEXT NOT NULL REFERENCES works(id),
          to_work_id TEXT REFERENCES works(id), moved_at REAL NOT NULL
        );
      `),
  ],
  [
    32,
    (db) =>
      db.exec(`
        CREATE TABLE IF NOT EXISTS document_tags (
          work_id TEXT NOT NULL REFERENCES works(id), document_id TEXT NOT NULL,
          tag TEXT NOT NULL, PRIMARY KEY(work_id,document_id,tag)
        );
      `),
  ],
  [
    33,
    (db) =>
      db.exec(`
        CREATE TABLE IF NOT EXISTS document_transfers (
          kind TEXT NOT NULL CHECK(kind IN ('copy','move')),
          from_work_id TEXT NOT NULL REFERENCES works(id), from_document_id TEXT NOT NULL, from_version INTEGER NOT NULL,
          to_work_id TEXT NOT NULL REFERENCES works(id), to_document_id TEXT NOT NULL,
          name TEXT NOT NULL, sent_at REAL NOT NULL
        );
      `),
  ],
  [
    34,
    (db) =>
      db.exec(`
        CREATE TABLE IF NOT EXISTS session_agents (
          session_id TEXT PRIMARY KEY REFERENCES sessions(id), agents TEXT NOT NULL DEFAULT '[]',
          ended TEXT NOT NULL DEFAULT '{}', updated_at REAL NOT NULL
        );
      `),
  ],
  [
    35,
    (db) =>
      db.exec(`
        ALTER TABLE session_moves ADD COLUMN continued_as TEXT;
      `),
  ],
  [36, (db) => db.exec("ALTER TABLE improvements RENAME TO memos;")],
  [
    37,
    (db) =>
      db.exec(`
        ALTER TABLE memos ADD COLUMN author TEXT NOT NULL DEFAULT 'user' CHECK(author IN ('user','ai'));
        ALTER TABLE memos ADD COLUMN card_x REAL;
        ALTER TABLE memos ADD COLUMN card_y REAL;
        CREATE TABLE IF NOT EXISTS document_favorites (
          work_id TEXT NOT NULL REFERENCES works(id), document_id TEXT NOT NULL,
          PRIMARY KEY(work_id,document_id)
        );
      `),
  ],
  [
    38,
    (db) =>
      db.exec(`
        CREATE TABLE IF NOT EXISTS task_links (
          work_id TEXT NOT NULL REFERENCES works(id), number INTEGER NOT NULL,
          other_work_id TEXT NOT NULL REFERENCES works(id), other_number INTEGER NOT NULL,
          created REAL NOT NULL,
          PRIMARY KEY(work_id,number,other_work_id,other_number)
        );
      `),
  ],
  [
    39,
    (db) =>
      db.exec(`
        CREATE TABLE IF NOT EXISTS deploy_orders (
          deploy_id TEXT NOT NULL REFERENCES deploys(id), work_id TEXT NOT NULL REFERENCES works(id),
          why TEXT NOT NULL,
          PRIMARY KEY(deploy_id,work_id)
        );
      `),
  ],
  [
    40,
    (db) =>
      db.exec(`
        CREATE TABLE IF NOT EXISTS document_drawings (
          work_id TEXT NOT NULL REFERENCES works(id), document_id TEXT NOT NULL,
          version INTEGER NOT NULL, shapes_json TEXT NOT NULL, updated REAL NOT NULL,
          PRIMARY KEY(work_id,document_id,version)
        );
      `),
  ],
  [
    41,
    (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS deploy_services (
          deploy_id TEXT NOT NULL REFERENCES deploys(id), service TEXT NOT NULL,
          state TEXT NOT NULL, updated REAL NOT NULL,
          PRIMARY KEY(deploy_id,service)
        );
      `);
      const states = new Map<string, string[]>();
      for (const row of db
        .prepare("SELECT deploy_id,services_json,state FROM deploy_items")
        .all())
        for (const { service } of JSON.parse(String(row.services_json))) {
          const key = JSON.stringify([row.deploy_id, service]);
          states.set(key, [...(states.get(key) ?? []), String(row.state)]);
        }
      const insert = db.prepare(
        "INSERT OR REPLACE INTO deploy_services(deploy_id,service,state,updated) VALUES(?,?,?,?)",
      );
      for (const [key, of] of states) {
        const state = of.every((s) => s === "deployed")
          ? "deployed"
          : (["rolled_back", "delayed"].find((s) => of.includes(s)) ??
            "pending");
        if (state !== "pending")
          insert.run(...JSON.parse(key), state, Date.now() / 1000);
      }
    },
  ],
  [42, (db) => db.exec("ALTER TABLE document_notes ADD COLUMN resolved REAL;")],
  [
    43,
    (db) =>
      db.exec(
        "CREATE TABLE IF NOT EXISTS document_refs (work_id TEXT NOT NULL, document_id TEXT NOT NULL, refs_json TEXT NOT NULL, PRIMARY KEY(work_id, document_id));",
      ),
  ],
  [
    44,
    (db) =>
      db.exec(
        "ALTER TABLE memos ADD COLUMN session_id TEXT; ALTER TABLE memos ADD COLUMN opacity REAL;",
      ),
  ],
  [45, (db) => db.exec("ALTER TABLE memos ADD COLUMN remind_on TEXT;")],
  [
    46,
    (db) =>
      db.exec(
        "ALTER TABLE document_notes ADD COLUMN reply TEXT; ALTER TABLE document_notes ADD COLUMN replied REAL;",
      ),
  ],
  [
    47,
    (db) =>
      db.exec(
        "CREATE TABLE IF NOT EXISTS notices (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, work_id TEXT, text TEXT NOT NULL, took REAL, source TEXT NOT NULL, created REAL NOT NULL, read INTEGER NOT NULL DEFAULT 0);",
      ),
  ],
  [
    48,
    (db) =>
      db.exec(
        "CREATE TABLE IF NOT EXISTS daily_reports (id INTEGER PRIMARY KEY, agent TEXT NOT NULL, written REAL NOT NULL); CREATE TABLE IF NOT EXISTS daily_notes (id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, color TEXT NOT NULL, width TEXT NOT NULL, body_json TEXT NOT NULL, position REAL NOT NULL, side_position REAL NOT NULL, shown INTEGER NOT NULL, updated REAL NOT NULL);",
      ),
  ],
  [49, (db) => db.exec("ALTER TABLE daily_reports ADD COLUMN writer TEXT;")],
  [
    50,
    (db) =>
      db.exec(
        "ALTER TABLE memos ADD COLUMN board REAL; ALTER TABLE memos ADD COLUMN step TEXT; ALTER TABLE memos ADD COLUMN place TEXT;",
      ),
  ],
  [51, (db) => db.exec("ALTER TABLE works DROP COLUMN kind;")],
  [52, (db) => db.exec("ALTER TABLE memos ADD COLUMN list_json TEXT;")],
  [
    53,
    (db) =>
      db.exec(
        "ALTER TABLE notices ADD COLUMN target TEXT; CREATE TABLE IF NOT EXISTS reminders (target TEXT PRIMARY KEY, before INTEGER, changed REAL NOT NULL, sent TEXT);",
      ),
  ],
  [
    54,
    (db) =>
      db.exec(
        "CREATE TABLE IF NOT EXISTS work_sections (id TEXT PRIMARY KEY, work_id TEXT NOT NULL, name TEXT NOT NULL, about TEXT NOT NULL, command TEXT NOT NULL, cwd TEXT NOT NULL, minutes INTEGER NOT NULL, approved INTEGER NOT NULL DEFAULT 0, result_json TEXT NOT NULL, failed TEXT, ran REAL NOT NULL, created REAL NOT NULL, deleted REAL);",
      ),
  ],
];
