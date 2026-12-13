// Splits an Oracle script into single statements (node-oracledb runs one per execute()):
//   * PL/SQL (DECLARE/BEGIN, CREATE [OR REPLACE] PACKAGE/PROCEDURE/FUNCTION/TRIGGER/TYPE) ends at a "/" line.
//   * Plain SQL ends at a line ending in ";", which is removed (Oracle rejects it).
//   * Blank and "--" comment lines between statements are skipped.
// Limitation: a plain SQL line ending in ";" inside a string literal ends the statement early.

const PLSQL_START: RegExp =
  /^(DECLARE|BEGIN|CREATE\s+(OR\s+REPLACE\s+)?((NON)?EDITIONABLE\s+)?(PACKAGE|PROCEDURE|FUNCTION|TRIGGER|TYPE)\b)/i;

export type Statement = Readonly<{
  sql: string;
  line: number; // 1-based start line, for error messages
}>;

// Expects text already normalized to LF without a BOM (see migrator.ts).
export const splitStatements = (script: string): Statement[] => {
  const statements: Statement[] = [];
  let buffer: string[] = [];
  let isPlsql: boolean = false;
  let startLine: number = 0;

  const flush = (): void => {
    let sql: string = buffer.join("\n").trim();
    if (!isPlsql) sql = sql.replace(/;\s*$/, "").trim();
    if (sql !== "") statements.push({ sql, line: startLine });
    buffer = [];
  };

  script.split("\n").forEach((line: string, index: number): void => {
    const trimmed: string = line.trim();

    if (buffer.length === 0) {
      if (trimmed === "" || trimmed === "/" || trimmed.startsWith("--")) return;
      isPlsql = PLSQL_START.test(trimmed);
      startLine = index + 1;
    }

    if (isPlsql) {
      if (trimmed === "/") flush();
      else buffer.push(line);
      return;
    }

    const code: string = line.replace(/\s*--.*$/, "");
    if (code.trim().endsWith(";")) {
      buffer.push(code);
      flush();
    } else {
      buffer.push(line);
    }
  });

  flush(); // last statement without a terminator
  return statements;
};
