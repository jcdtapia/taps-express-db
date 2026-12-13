# taps-express-db

Oracle 12c+ schema and PL/SQL for the Taps Notes app (`taps-express`). No Java: the migrations run
on Node.js with `oracledb`.

The app never creates anything. It logs in as `TAPS_APP` and only `EXECUTE`s `notes_pkg` and
`users_pkg`; the schema owner (`TAPS`) is used only by the commands below.

## Requirements

- Node.js **22+**
- Oracle Database 12c+ (XE / Free work)

## Setup (once)

1. Run [`src/setup/00_create_new_user.sql`](src/setup/00_create_new_user.sql) as SYSTEM in SQL Developer
   (**Run Script, F5**), connected to the pluggable database. Answer the prompts:

   | Prompt | Value |
   | --- | --- |
   | `p_schema_owner` | `TAPS` (owns the tables and packages) |
   | `p_schema_owner_tablespace` | `USERS` |
   | `p_schema_owner_temp_tablespace` | `TEMP` |
   | `p_app_user` | `TAPS_APP` (what the app logs in as) |
   | `p_schema_owner_password`, `p_app_user_password` | two different passwords |

2. Create the migration config and fill in your service name and the **TAPS** password:

   ```powershell
   Copy-Item .env.migrate.example .env.migrate
   ```

3. Install and migrate:

   ```powershell
   npm install
   npm run db:migrate
   ```

The Express app points at the same database through its own `backend/.env` (`DB_USER=TAPS_APP`).
Run `db:migrate` at least once before starting it, so the packages and grants exist.

## Commands

| Script | What it does |
| --- | --- |
| `npm run db:migrate` | Apply pending migrations, then re-apply the `TAPS_APP` grants |
| `npm run db:info` | List migrations and their state (also a connection test) |
| `npm run db:reset` | **Drop every object in the owner schema**, then migrate (dev only) |
| `npm run typecheck` | TypeScript check |

`db:reset` refuses to run when `NODE_ENV=production` or when the owner is `SYS`/`SYSTEM`.

## Migrations

[`src/migration/scripts.json`](src/migration/scripts.json) lists every `.sql` file with its `file`,
`kind` and `description` (plus `version` for versioned ones). File names and folders are free: the
manifest is what counts.

| `kind` | Runs |
| --- | --- |
| `"versioned"` + `"version"` | **once**, in version order (`1.2` before `1.10`). Never edit one that ran: add a new version. |
| `"repeatable"` | after the versioned ones, in `description` order, and **again whenever the file changes** |
| `"callback"` | after **every** migrate, in manifest order (re-applies the `TAPS_APP` grants) |

What ran is recorded in `SCHEMA_HISTORY`, with a SHA-256 checksum per file. `db:migrate` fails if a
versioned file changed after it ran, if a new version is lower than one already applied, or if the
manifest and the `.sql` files disagree (missing, unlisted, duplicate, wrong `kind`/`version`).

Not supported: placeholders, undo migrations, out-of-order versions, or two migrate runs at once.

## Layout

```
src/                  the migration CLI (cli.ts, migrator.ts, config.ts, sql-splitter.ts)
src/migration/        scripts.json + every .sql file it lists
src/setup/            one-time user creation (run by hand as SYSTEM)
```
