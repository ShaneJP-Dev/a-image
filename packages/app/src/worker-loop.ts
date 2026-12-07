/*
 * The worker loop: receive a job, process it, ack or retry. Runs `concurrency` loops in parallel.
 * stop() lets in-flight jobs finish (Kubernetes gives pods time to drain on SIGTERM);
 * a job that's interrupted anyway is redelivered by the queue.
 */
import type { JobOutcome, Services } from "./use-cases.js";
import { processGeneration } from "./use-cases.js";

export interface WorkerOptions {
  concurrency?: number;
  /** How long one receive call waits for a job (SQS long polling). */
  waitMs?: number;
  maxAttempts?: number;
  /** Override retry delays (tests); defaults to the outcome's exponential backoff. */
  retryDelayMs?: (attempt: number) => number;
  onOutcome?: (outcome: JobOutcome, durationMs: number) => void;
  onError?: (error: unknown) => void;
}

export interface RunningWorker {
  /** Jobs being processed right now. */
  busy(): number;
  stop(): Promise<void>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function runWorker(s: Services, o: WorkerOptions = {}): RunningWorker {
  let stopping = false;
  let busy = 0;

  async function loop(): Promise<void> {
    while (!stopping) {
      try {
        const got = await s.queue.receive({ waitMs: o.waitMs ?? 5_000 });
        if (!got) continue;
        busy++;
        const started = Date.now();
        try {
          const outcome = await processGeneration(s, got.job, got.attempt, { maxAttempts: o.maxAttempts });
          if (outcome.kind === "retry") await got.retry(o.retryDelayMs?.(got.attempt) ?? outcome.delayMs);
          else await got.ack();
          o.onOutcome?.(outcome, Date.now() - started);
        } finally {
          busy--;
        }
      } catch (e) {
        // A database or queue hiccup: don't ack (the job comes back), pause briefly, keep going.
        o.onError?.(e);
        await sleep(1_000);
      }
    }
  }

  const loops = Array.from({ length: Math.max(1, o.concurrency ?? 2) }, () => loop());
  return {
    busy: () => busy,
    async stop() {
      stopping = true;
      await Promise.all(loops);
    },
  };
}
