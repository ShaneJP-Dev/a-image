/*
 * The worker service: pulls generation jobs off the queue and processes them.
 * Exposes /metrics (Prometheus) and /healthz (Kubernetes) on METRICS_PORT.
 */
import { createServer } from "node:http";
import { createServices, describeServices, runWorker, servicesConfigFromEnv } from "@a-image/app";
import client from "prom-client";

const env = process.env;
const databaseUrl = env.DATABASE_URL;
if (!databaseUrl || databaseUrl.startsWith("pglite:")) {
  console.error("The worker needs a shared Postgres (DATABASE_URL=postgres://...). For PGlite, run `npm run dev`, which runs the worker inside the API.");
  process.exit(1);
}
const concurrency = Number(env.WORKER_CONCURRENCY ?? 2);
const port = Number(env.METRICS_PORT ?? 9091);

const log = (level: string, msg: string, extra: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ time: new Date().toISOString(), level, msg, ...extra }));

const servicesConfig = servicesConfigFromEnv(env, { migrate: false });
const { services, database } = await createServices(servicesConfig);

const registry = new client.Registry();
client.collectDefaultMetrics({ register: registry });
const processed = new client.Counter({ name: "aimage_jobs_processed_total", help: "Generation jobs by outcome", labelNames: ["outcome"], registers: [registry] });
const duration = new client.Histogram({
  name: "aimage_job_duration_seconds", help: "Time to process a generation job", labelNames: ["outcome"],
  buckets: [0.5, 1, 2, 5, 10, 20, 30, 60, 120], registers: [registry],
});

const worker = runWorker(services, {
  concurrency,
  waitMs: Number(env.QUEUE_WAIT_MS ?? 5_000),
  onOutcome: (o, ms) => {
    processed.inc({ outcome: o.kind });
    duration.observe({ outcome: o.kind }, ms / 1000);
    log(o.kind === "failed" ? "warn" : "info", `job ${o.kind}`, { ...o, ms });
  },
  onError: (e) => log("error", "worker loop error", { error: (e as Error).message }),
});
new client.Gauge({ name: "aimage_worker_busy", help: "Jobs in progress", registers: [registry], collect() { this.set(worker.busy()); } });

const server = createServer(async (req, res) => {
  if (req.url === "/healthz") { res.writeHead(200).end("ok"); return; }
  if (req.url === "/metrics") { res.writeHead(200, { "Content-Type": registry.contentType }).end(await registry.metrics()); return; }
  res.writeHead(404).end();
}).listen(port, () => log("info", "worker started", { concurrency, metricsPort: port, services: describeServices(servicesConfig) }));

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, async () => {
    log("info", "draining", { signal, busy: worker.busy() });
    await worker.stop();
    server.close();
    await database.close();
    process.exit(0);
  });
}
