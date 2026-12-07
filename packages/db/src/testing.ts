/*
 * Test databases. By default each test file gets an in-memory PGlite.
 * With TEST_DATABASE_URL set (CI does this), each file gets its own fresh database on that
 * real Postgres server, dropped afterwards, so tests in parallel never see each other's data.
 */
import { randomBytes } from "node:crypto";

export interface TestDatabase { url: string; drop(): Promise<void> }

export async function createTestDatabase(): Promise<TestDatabase> {
  const admin = process.env.TEST_DATABASE_URL;
  if (!admin) return { url: "pglite:", drop: async () => {} };

  const { default: pg } = await import("pg");
  const name = `aimage_test_${randomBytes(6).toString("hex")}`;
  const client = new pg.Client({ connectionString: admin });
  await client.connect();
  await client.query(`create database ${name}`);
  await client.end();

  const url = new URL(admin);
  url.pathname = `/${name}`;
  return {
    url: url.toString(),
    async drop() {
      const c = new pg.Client({ connectionString: admin });
      await c.connect();
      await c.query(`drop database if exists ${name} with (force)`);
      await c.end();
    },
  };
}
