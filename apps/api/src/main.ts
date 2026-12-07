/* Starts the API. Kubernetes sends SIGTERM before stopping a pod: finish requests, then exit. */
import { createServices, describeServices, runWorker, servicesConfigFromEnv, type RunningWorker } from "@a-image/app";
import { devAuthenticator, jwksAuthenticator } from "./auth.js";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createMetrics } from "./metrics.js";

const config = loadConfig();
const servicesConfig = servicesConfigFromEnv(process.env, {
  databaseUrl: config.DATABASE_URL,
  storageDir: config.STORAGE_DIR,
  webhookSecret: config.WEBHOOK_SECRET,
  migrate: config.DB_MIGRATE,
});
const { services, database } = await createServices(servicesConfig);
const auth = config.AUTH_MODE === "jwks"
  ? jwksAuthenticator({ jwksUrl: config.AUTH_JWKS_URL!, issuer: config.AUTH_ISSUER!, audience: config.AUTH_AUDIENCE! })
  : await devAuthenticator();

const app = await buildApp({ services, config, auth, metrics: createMetrics(), ping: () => database.ping() });

let worker: RunningWorker | undefined;
if (config.RUN_WORKER) {
  worker = runWorker(services, {
    waitMs: 1_000,
    onOutcome: (o, ms) => app.log.info({ outcome: o, ms }, `job ${o.kind}`),
    onError: (e) => app.log.error({ err: e }, "worker loop error"),
  });
  app.log.info("worker running inside the API (RUN_WORKER=true)");
}

let stopping = false;
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, async () => {
    if (stopping) return;
    stopping = true;
    app.log.info({ signal }, "shutting down");
    await app.close();
    await worker?.stop();
    await database.close();
    process.exit(0);
  });
}

await app.listen({ host: config.HOST, port: config.PORT });
app.log.info({ services: describeServices(servicesConfig) }, `API docs at ${config.PUBLIC_API_URL}/docs`);
