/* A full A-Image with no cloud services: used by tests. */
import type { Database } from "@a-image/db";
import { createServices } from "./services-factory.js";
import type { Services } from "./use-cases.js";

export interface LocalServicesOptions {
  databaseUrl: string;
  storageDir: string;
  webhookSecret?: string;
  generatorDelayMs?: number;
  migrate?: boolean;
}

export function createLocalServices(o: LocalServicesOptions): Promise<{ services: Services; database: Database }> {
  return createServices({
    databaseUrl: o.databaseUrl,
    migrate: o.migrate,
    awsRegion: "eu-north-1",
    storage: { kind: "disk", dir: o.storageDir },
    queue: { kind: "postgres" },
    generator: { kind: "placeholder", delayMs: o.generatorDelayMs },
    moderator: { kind: "local" },
    webhookSecret: o.webhookSecret ?? "dev-webhook-secret",
  });
}
