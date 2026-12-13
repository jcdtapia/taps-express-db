// Settings for the migration tool, read from .env.migrate (owner credentials only).
// The Express app never reads this file, and this tool never reads the app's .env.
import path from "node:path";
import oracledb from "oracledb";

export const MIGRATION_DIR: string = path.join(import.meta.dirname, "migration");
const ENV_FILE: string = path.resolve(import.meta.dirname, "..", ".env.migrate");

oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;

try {
  process.loadEnvFile(ENV_FILE);
} catch {
  // No .env.migrate: use real environment variables.
}

const required = (name: string): string => {
  const value: string | undefined = process.env[name];
  if (value === undefined || value === "") {
    throw new Error(`Missing ${name}. Copy .env.migrate.example to .env.migrate.`);
  }
  return value;
};

export type MigrateConfig = Readonly<{
  user: string;
  password: string;
  connectString: string;
  isProduction: boolean;
}>;

export const loadConfig = (): MigrateConfig => {
  const host: string = process.env.DB_HOST ?? "localhost";
  const port: number = Number(process.env.DB_PORT ?? 1521);
  if (!Number.isInteger(port) || port <= 0) throw new Error(`DB_PORT must be a port number, got "${process.env.DB_PORT}".`);
  return {
    user: required("DB_OWNER_USER"),
    password: required("DB_OWNER_PASSWORD"),
    connectString: `${host}:${port}/${required("DB_SERVICE")}`,
    isProduction: process.env.NODE_ENV === "production",
  };
};

export const connectAsOwner = async (config: MigrateConfig): Promise<oracledb.Connection> => {
  // reset drops every object in the schema it logs into, so never allow an admin account.
  if (["SYS", "SYSTEM"].includes(config.user.toUpperCase())) {
    throw new Error(`DB_OWNER_USER must be the schema owner (e.g. TAPS), not ${config.user}.`);
  }
  return oracledb.getConnection({
    user: config.user,
    password: config.password,
    connectString: config.connectString,
    connectTimeout: 5, // seconds
  });
};
