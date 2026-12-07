/*
 * A job queue in a Postgres table, for local development and tests. Production uses SQS,
 * which has the same behaviour: a received job is hidden for a while; ack deletes it;
 * if the worker dies without acking, it reappears after the lock expires.
 */
import type { GenerationJob, JobQueue, ReceivedJob } from "@a-image/core";
import { sql } from "drizzle-orm";
import type { Db } from "./client.js";
import { jobs } from "./schema.js";

interface Row { id: string; payload: GenerationJob; attempts: number }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class PostgresJobQueue implements JobQueue {
  readonly name = "postgres";

  constructor(private readonly db: Db, private readonly opts: { lockMs?: number; pollMs?: number } = {}) {}

  async enqueue(job: GenerationJob): Promise<void> {
    await this.db.insert(jobs).values({ payload: job });
  }

  async receive({ waitMs }: { waitMs: number }): Promise<ReceivedJob | undefined> {
    const lockMs = this.opts.lockMs ?? 5 * 60_000;
    const pollMs = this.opts.pollMs ?? 250;
    const deadline = Date.now() + waitMs;
    for (;;) {
      const res = await this.db.execute(sql`
        update ${jobs}
           set locked_until = now() + (${lockMs} * interval '1 millisecond'),
               attempts = attempts + 1
         where id = (
           select id from ${jobs}
            where available_at <= now() and (locked_until is null or locked_until < now())
            order by available_at, created_at
            for update skip locked
            limit 1)
        returning id, payload, attempts`);
      const row = (res as unknown as { rows: Row[] }).rows[0];
      if (row) return this.wrap(row);
      const left = deadline - Date.now();
      if (left <= 0) return undefined;
      await sleep(Math.min(pollMs, left));
    }
  }

  private wrap(row: Row): ReceivedJob {
    return {
      job: row.payload,
      attempt: row.attempts,
      ack: async () => { await this.db.execute(sql`delete from ${jobs} where id = ${row.id}`); },
      retry: async (delayMs) => {
        await this.db.execute(sql`
          update ${jobs} set locked_until = null,
                 available_at = now() + (${delayMs} * interval '1 millisecond')
           where id = ${row.id}`);
      },
    };
  }

  /** Jobs waiting or in flight, for metrics. */
  async depth(): Promise<number> {
    const res = await this.db.execute(sql`select count(*)::int as n from ${jobs}`);
    return (res as unknown as { rows: { n: number }[] }).rows[0]?.n ?? 0;
  }
}
