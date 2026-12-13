// npm run db:migrate | db:info | db:reset. Connects as the schema owner from .env.migrate.
import type oracledb from "oracledb";
import { connectAsOwner, loadConfig, type MigrateConfig } from "./config";
import { clean, info, migrate, type InfoRow } from "./migrator";

type Command = (conn: oracledb.Connection, config: MigrateConfig) => Promise<void>;

const commands: Readonly<Record<string, Command>> = {
  migrate: async (conn: oracledb.Connection): Promise<void> => {
    const count: number = await migrate(conn);
    console.log(count === 0 ? "Database is up to date." : `${count} migration(s) applied.`);
  },

  info: async (conn: oracledb.Connection): Promise<void> => {
    const rows: InfoRow[] = await info(conn);
    console.table(
      rows.map((r: InfoRow): Record<string, string> => ({
        Version: r.version,
        Kind: r.kind,
        Description: r.description,
        State: r.state,
        "Installed on": r.installedOn?.toISOString() ?? "-",
      })),
    );
  },

  reset: async (conn: oracledb.Connection, config: MigrateConfig): Promise<void> => {
    if (config.isProduction) throw new Error("db:reset is disabled when NODE_ENV=production.");
    const dropped: number = await clean(conn);
    console.log(`Dropped ${dropped} object(s) in schema ${config.user.toUpperCase()}.`);
    const count: number = await migrate(conn);
    console.log(`${count} migration(s) applied. Database reset complete.`);
  },
};

const main = async (): Promise<void> => {
  const name: string = process.argv[2] ?? "";
  const command: Command | undefined = commands[name];
  if (command === undefined) {
    console.error(`Usage: tsx src/cli.ts <${Object.keys(commands).join("|")}>`);
    process.exitCode = 1;
    return;
  }

  const config: MigrateConfig = loadConfig();
  console.log(`${name}: ${config.user.toUpperCase()} @ ${config.connectString}`);
  const conn: oracledb.Connection = await connectAsOwner(config);
  try {
    await command(conn, config);
  } finally {
    await conn.close();
  }
};

main().catch((err: unknown): void => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
