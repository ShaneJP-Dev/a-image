/*
 * Opens the database. DATABASE_URL picks the engine:
 *   postgres://user:pass@host:5432/db   real Postgres (RDS in production, Docker locally)
 *   pglite:                              in-memory Postgres inside Node (tests)
 *   pglite:./.data/db                    Postgres inside Node, saved to a folder (local dev, no Docker)
 */
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema.js";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface Database {
  db: Db;
  kind: "pglite" | "postgres";
  migrate(): Promise<void>;
  ping(): Promise<void>;
  close(): Promise<void>;
}

const MIGRATIONS = fileURLToPath(new URL("../migrations", import.meta.url));

export async function openDatabase(url: string): Promise<Database> {
  if (url.startsWith("pglite:")) {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    const dataDir = url.slice("pglite:".length);
    // PGlite won't create missing parent folders (e.g. ./.data on a first run).
    if (dataDir && !dataDir.includes("://")) mkdirSync(dataDir, { recursive: true });
    const client = new PGlite(dataDir || undefined);
    const db = drizzle(client, { schema });
    return {
      db: db as unknown as Db,
      kind: "pglite",
      migrate: () => migrate(db, { migrationsFolder: MIGRATIONS }),
      ping: async () => { await db.execute(sql`select 1`); },
      close: () => client.close(),
    };
  }

  const { default: pg } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const pool = new pg.Pool({ connectionString: url, max: Number(process.env.DB_POOL_MAX ?? 10) });
  const db = drizzle(pool, { schema });
  return {
    db: db as unknown as Db,
    kind: "postgres",
    migrate: () => migrate(db, { migrationsFolder: MIGRATIONS }),
    ping: async () => { await db.execute(sql`select 1`); },
    close: () => pool.end(),
  };
}
