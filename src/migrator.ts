// Oracle migration runner. src/migration/scripts.json lists every .sql file and its kind
// (versioned, repeatable, callback); see the README for the rules. What ran is recorded in
// SCHEMA_HISTORY with a SHA-256 checksum per file.
//
// Oracle commits each DDL statement immediately, so a failed file can't be rolled back; multi-step
// DDL files undo their own work in PL/SQL. DML in a file commits together with its history row.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import oracledb from "oracledb";
import { MIGRATION_DIR } from "./config";
import { splitStatements, type Statement } from "./sql-splitter";

const HISTORY_TABLE: string = "SCHEMA_HISTORY";
const MANIFEST_FILE: string = path.join(MIGRATION_DIR, "scripts.json");

type Kind = "V" | "R" | "callback";

type Script = Readonly<{
  kind: Kind;
  version: string | null; // "1.2" for versioned scripts, null otherwise
  versionParts: readonly number[];
  description: string;
  file: string; // relative to src/migration/, forward slashes
  sql: string;
  checksum: string;
}>;

type HistoryRow = Readonly<{
  version: string | null;
  description: string;
  kind: "V" | "R";
  checksum: string;
  installedOn: Date;
}>;

type HistoryDbRow = { VERSION: string | null; DESCRIPTION: string; KIND: "V" | "R"; CHECKSUM: string; INSTALLED_ON: Date };
type UserErrorRow = { NAME: string; TYPE: string; LINE: number; POSITION: number; TEXT: string };

export type InfoRow = Readonly<{
  version: string;
  description: string;
  kind: string;
  state: "Success" | "Pending" | "Outdated" | "Changed" | "Missing";
  installedOn: Date | null;
}>;

// ---------------------------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------------------------

// "1.10" -> [1, 10]: numbers, so 1.10 sorts after 1.9.
const parseVersion = (raw: string): number[] => raw.split(".").map(Number);
const compareVersions = (a: readonly number[], b: readonly number[]): number => {
  for (let i: number = 0; i < Math.max(a.length, b.length); i++) {
    const diff: number = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
};

// Same checksum for CRLF/LF and with/without a BOM.
const normalizeText = (text: string): string => text.replace(/^﻿/, "").replace(/\r\n/g, "\n");
const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

const listSqlFiles = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f: string): boolean => f.toLowerCase().endsWith(".sql"))
    .map((f: string): string => f.split(path.sep).join("/"));

const requireText = (entry: Record<string, unknown>, field: string, where: string): string => {
  const value: unknown = entry[field];
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${MANIFEST_FILE}: ${where}: "${field}" must be a non-empty string.`);
  }
  return value.trim();
};

type ManifestEntry = Pick<Script, "file" | "kind" | "version" | "description">;

const readManifest = (): ManifestEntry[] => {
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(MANIFEST_FILE, "utf8"));
  } catch (err: unknown) {
    throw new Error(`Cannot read ${MANIFEST_FILE}: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
  }
  if (!Array.isArray(data)) throw new Error(`${MANIFEST_FILE} must contain a JSON array.`);

  return data.map((item: unknown, index: number): ManifestEntry => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new Error(`${MANIFEST_FILE}: entry ${index} must be an object.`);
    }
    const entry = item as Record<string, unknown>;
    const file: string = requireText(entry, "file", `entry ${index}`);
    const kind: string = requireText(entry, "kind", file);
    const description: string = requireText(entry, "description", file);

    if (kind === "versioned") {
      const version: string = requireText(entry, "version", file);
      if (!/^\d+(\.\d+)*$/.test(version)) throw new Error(`${MANIFEST_FILE}: ${file}: "version" must look like 1.4.`);
      return { file, kind: "V", version: parseVersion(version).join("."), description };
    }
    if (kind === "repeatable") return { file, kind: "R", version: null, description };
    if (kind === "callback") return { file, kind: "callback", version: null, description };
    throw new Error(`${MANIFEST_FILE}: ${file}: "kind" must be "versioned", "repeatable" or "callback".`);
  });
};

const loadScripts = (): Script[] => {
  const entries: ManifestEntry[] = readManifest();
  const files: string[] = listSqlFiles(MIGRATION_DIR);
  const actual: Set<string> = new Set(files);
  const listed: Set<string> = new Set();

  // Manifest and folder must agree both ways, so no file is silently skipped.
  for (const entry of entries) {
    if (!actual.has(entry.file)) throw new Error(`${MANIFEST_FILE}: ${entry.file}: no such .sql file.`);
    if (listed.has(entry.file)) throw new Error(`${MANIFEST_FILE}: ${entry.file} is listed twice.`);
    listed.add(entry.file);
  }
  for (const file of files) {
    if (!listed.has(file)) throw new Error(`${file}: not listed in ${path.basename(MANIFEST_FILE)}. Add it with its kind.`);
  }

  const scripts: Script[] = entries.map((entry: ManifestEntry): Script => {
    const sql: string = normalizeText(readFileSync(path.join(MIGRATION_DIR, entry.file), "utf8"));
    return {
      ...entry,
      versionParts: entry.version === null ? [] : parseVersion(entry.version),
      sql,
      checksum: sha256(sql),
    };
  });

  const seen: Map<string, string> = new Map();
  for (const s of scripts) {
    if (s.kind === "callback") continue;
    const key: string = s.kind === "V" ? `V${s.version}` : `R ${s.description.toLowerCase()}`;
    const other: string | undefined = seen.get(key);
    if (other !== undefined) throw new Error(`Duplicate migration ${key}: ${other} and ${s.file}`);
    seen.set(key, s.file);
  }

  // Versioned by version, repeatables by description, callbacks in manifest order.
  const byKind = (kind: Kind): Script[] => scripts.filter((s: Script): boolean => s.kind === kind);
  return [
    ...byKind("V").sort((a: Script, b: Script): number => compareVersions(a.versionParts, b.versionParts)),
    ...byKind("R").sort((a: Script, b: Script): number => a.description.localeCompare(b.description)),
    ...byKind("callback"),
  ];
};

// ---------------------------------------------------------------------------------------------
// History table
// ---------------------------------------------------------------------------------------------

const historyExists = async (conn: oracledb.Connection): Promise<boolean> => {
  const result: oracledb.Result<{ N: number }> = await conn.execute<{ N: number }>(
    "SELECT COUNT(*) AS n FROM user_tables WHERE table_name = :name",
    { name: HISTORY_TABLE },
  );
  return (result.rows?.[0]?.N ?? 0) > 0;
};

const createHistoryTable = async (conn: oracledb.Connection): Promise<void> => {
  await conn.execute(`
    CREATE TABLE ${HISTORY_TABLE} (
      installed_rank NUMBER(10)          NOT NULL,
      version        VARCHAR2(50 CHAR),
      description    VARCHAR2(200 CHAR)  NOT NULL,
      kind           VARCHAR2(1 CHAR)    NOT NULL,
      script         VARCHAR2(1000 CHAR) NOT NULL,
      checksum       VARCHAR2(64 CHAR)   NOT NULL,
      installed_by   VARCHAR2(128 CHAR)  DEFAULT USER NOT NULL,
      installed_on   TIMESTAMP           DEFAULT SYSTIMESTAMP NOT NULL,
      execution_ms   NUMBER(10)          NOT NULL,
      CONSTRAINT schema_history_pk         PRIMARY KEY (installed_rank),
      CONSTRAINT schema_history_version_uk UNIQUE (version),
      CONSTRAINT schema_history_kind_ck    CHECK (kind IN ('V', 'R'))
    )`);
};

const readHistory = async (conn: oracledb.Connection): Promise<HistoryRow[]> => {
  const result: oracledb.Result<HistoryDbRow> = await conn.execute<HistoryDbRow>(
    `SELECT version, description, kind, checksum, installed_on FROM ${HISTORY_TABLE} ORDER BY installed_rank`,
  );
  return (result.rows ?? []).map((r: HistoryDbRow): HistoryRow => ({
    version: r.VERSION,
    description: r.DESCRIPTION,
    kind: r.KIND,
    checksum: r.CHECKSUM,
    installedOn: r.INSTALLED_ON,
  }));
};

const recordHistory = async (conn: oracledb.Connection, s: Script, executionMs: number): Promise<void> => {
  await conn.execute(
    `INSERT INTO ${HISTORY_TABLE} (installed_rank, version, description, kind, script, checksum, execution_ms)
     SELECT NVL(MAX(installed_rank), 0) + 1, :version, :description, :kind, :script, :checksum, :ms
       FROM ${HISTORY_TABLE}`,
    { version: s.version, description: s.description, kind: s.kind, script: s.file, checksum: s.checksum, ms: executionMs },
  );
};

// ---------------------------------------------------------------------------------------------
// Running scripts
// ---------------------------------------------------------------------------------------------

// A PL/SQL object with a compile error does not throw: Oracle creates it INVALID and
// node-oracledb sets result.warning. Treat that as a failure and show USER_ERRORS.
const compileErrors = async (conn: oracledb.Connection): Promise<string> => {
  const result: oracledb.Result<UserErrorRow> = await conn.execute<UserErrorRow>(
    "SELECT name, type, line, position, text FROM user_errors WHERE attribute = 'ERROR' ORDER BY name, type, sequence",
  );
  return (result.rows ?? []).map((e: UserErrorRow): string => `    ${e.TYPE} ${e.NAME} line ${e.LINE}:${e.POSITION}  ${e.TEXT.trim()}`).join("\n");
};

const runStatement = async (conn: oracledb.Connection, s: Script, st: Statement): Promise<void> => {
  let result: oracledb.Result<unknown>;
  try {
    result = await conn.execute(st.sql, [], { autoCommit: false });
  } catch (err: unknown) {
    const message: string = err instanceof Error ? err.message : String(err);
    throw new Error(`${s.file} (statement at line ${st.line}) failed:\n  ${message}`, { cause: err });
  }
  if (result.warning !== undefined) {
    throw new Error(`${s.file} (statement at line ${st.line}) compiled with errors:\n${await compileErrors(conn)}`);
  }
};

const runScript = async (conn: oracledb.Connection, s: Script): Promise<number> => {
  const started: number = performance.now();
  try {
    for (const st of splitStatements(s.sql)) await runStatement(conn, s, st);
  } catch (err: unknown) {
    await conn.rollback(); // undoes DML only; DDL is already committed
    throw err;
  }
  return Math.round(performance.now() - started);
};

const label = (s: Script): string => (s.kind === "V" ? `V${s.version} ${s.description}` : `${s.kind} ${s.description}`);

// ---------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------

const latestRepeatable = (history: readonly HistoryRow[], s: Script): HistoryRow | undefined =>
  history.findLast((h: HistoryRow): boolean => h.kind === "R" && h.description.toLowerCase() === s.description.toLowerCase());

export const info = async (conn: oracledb.Connection): Promise<InfoRow[]> => {
  const scripts: Script[] = loadScripts();
  const history: HistoryRow[] = (await historyExists(conn)) ? await readHistory(conn) : [];
  const rows: InfoRow[] = [];

  for (const s of scripts) {
    if (s.kind === "V") {
      const h: HistoryRow | undefined = history.find((x: HistoryRow): boolean => x.version === s.version);
      const state: InfoRow["state"] = h === undefined ? "Pending" : h.checksum === s.checksum ? "Success" : "Changed";
      rows.push({ version: s.version ?? "", description: s.description, kind: "V", state, installedOn: h?.installedOn ?? null });
    } else if (s.kind === "R") {
      const h: HistoryRow | undefined = latestRepeatable(history, s);
      const state: InfoRow["state"] = h === undefined ? "Pending" : h.checksum === s.checksum ? "Success" : "Outdated";
      rows.push({ version: "", description: s.description, kind: "R", state, installedOn: h?.installedOn ?? null });
    }
  }
  for (const h of history) {
    if (h.kind === "V" && !scripts.some((s: Script): boolean => s.version === h.version)) {
      rows.push({ version: h.version ?? "", description: h.description, kind: "V", state: "Missing", installedOn: h.installedOn });
    }
  }
  return rows;
};

export const migrate = async (conn: oracledb.Connection): Promise<number> => {
  const scripts: Script[] = loadScripts();

  if (!(await historyExists(conn))) {
    await createHistoryTable(conn);
    console.log(`Created ${HISTORY_TABLE}.`);
  }
  const history: HistoryRow[] = await readHistory(conn);

  // Validate everything before changing anything.
  const applied: HistoryRow[] = history.filter((h: HistoryRow): boolean => h.kind === "V");
  const highest: number[] = applied.reduce<number[]>((max: number[], h: HistoryRow): number[] => {
    const parts: number[] = parseVersion(h.version ?? "0");
    return compareVersions(parts, max) > 0 ? parts : max;
  }, []);

  const pendingVersioned: Script[] = [];
  for (const s of scripts.filter((x: Script): boolean => x.kind === "V")) {
    const h: HistoryRow | undefined = applied.find((x: HistoryRow): boolean => x.version === s.version);
    if (h === undefined) {
      if (compareVersions(s.versionParts, highest) < 0) {
        throw new Error(`${s.file}: V${s.version} is lower than V${highest.join(".")}, which already ran. Give it a higher version.`);
      }
      pendingVersioned.push(s);
    } else if (h.checksum !== s.checksum) {
      throw new Error(`${s.file} changed after it ran. Versioned migrations must never be edited: undo the change and add a new version.`);
    }
  }
  for (const h of applied) {
    if (!scripts.some((s: Script): boolean => s.version === h.version)) {
      console.warn(`Warning: V${h.version} ${h.description} ran, but its file is missing.`);
    }
  }

  const pendingRepeatable: Script[] = scripts.filter(
    (s: Script): boolean => s.kind === "R" && latestRepeatable(history, s)?.checksum !== s.checksum,
  );

  let count: number = 0;
  for (const s of [...pendingVersioned, ...pendingRepeatable]) {
    const ms: number = await runScript(conn, s);
    await recordHistory(conn, s, ms);
    await conn.commit();
    console.log(`  applied ${label(s)} (${ms} ms)`);
    count++;
  }

  // Callbacks run after every migrate, even when nothing was pending.
  for (const s of scripts.filter((x: Script): boolean => x.kind === "callback")) {
    await runScript(conn, s);
    await conn.commit();
    console.log(`  ran ${label(s)}`);
  }
  return count;
};

// DEVELOPMENT ONLY: drops every object in the logged-in schema, dependants first.
const DROP_ORDER: readonly string[] = [
  "MATERIALIZED VIEW", "VIEW", "TRIGGER", "TABLE", "SEQUENCE", "PACKAGE",
  "PROCEDURE", "FUNCTION", "SYNONYM", "TYPE",
];
// Object already gone (dropped together with another one).
const ALREADY_DROPPED: ReadonlySet<string> = new Set(["ORA-00942", "ORA-04043", "ORA-04080", "ORA-02289"]);

export const clean = async (conn: oracledb.Connection): Promise<number> => {
  let dropped: number = 0;
  for (const type of DROP_ORDER) {
    const result: oracledb.Result<{ OBJECT_NAME: string }> = await conn.execute<{ OBJECT_NAME: string }>(
      `SELECT object_name FROM user_objects
        WHERE object_type = :type AND object_name NOT LIKE 'BIN$%' AND generated = 'N'`,
      { type },
    );
    for (const { OBJECT_NAME: name } of result.rows ?? []) {
      const suffix: string = type === "TABLE" ? " CASCADE CONSTRAINTS PURGE" : type === "TYPE" ? " FORCE" : "";
      try {
        await conn.execute(`DROP ${type} "${name.replace(/"/g, "")}"${suffix}`);
        dropped++;
      } catch (err: unknown) {
        if (!ALREADY_DROPPED.has((err as { code?: string }).code ?? "")) throw err;
      }
    }
  }
  await conn.execute("PURGE RECYCLEBIN");
  return dropped;
};
