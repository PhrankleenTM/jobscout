// Applies db/migrations in order, recording each one. Safe to rerun.
// Usage: MIGRATE_DATABASE_URL=... npm run migrate
// First run on an existing database: add --baseline-through 0006_task_screenshot.sql
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Pool } from "pg";

const url = process.env.MIGRATE_DATABASE_URL ?? process.env.DATABASE_URL;
if (!url) throw new Error("Set MIGRATE_DATABASE_URL.");
const baseline = process.argv.includes("--baseline-through")
  ? process.argv[process.argv.indexOf("--baseline-through") + 1]
  : null;

const dir = join(process.cwd(), "db", "migrations");
const files = readdirSync(dir)
  .filter((name) => name.endsWith(".sql"))
  .sort();

const pool = new Pool({ connectionString: url, max: 1 });
try {
  await pool.query(`create table if not exists schema_migrations (
    name text primary key,
    applied_at timestamptz not null default now()
  )`);
  const done = new Set((await pool.query<{ name: string }>("select name from schema_migrations")).rows.map((row) => row.name));

  let applied = 0;
  for (const name of files) {
    if (done.has(name)) continue;
    if (baseline && name <= baseline) {
      await pool.query("insert into schema_migrations (name) values ($1) on conflict do nothing", [name]);
      console.log(`baseline ${name}`);
      continue;
    }
    const sql = readFileSync(join(dir, name), "utf8");
    const db = await pool.connect();
    try {
      await db.query("begin");
      await db.query(sql);
      await db.query("insert into schema_migrations (name) values ($1)", [name]);
      await db.query("commit");
      console.log(`applied ${name}`);
      applied++;
    } catch (error) {
      await db.query("rollback").catch(() => {});
      throw new Error(`${name} failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      db.release();
    }
  }
  console.log(applied ? `Done. ${applied} migration(s) applied.` : "Done. Nothing to apply.");
} finally {
  await pool.end();
}
