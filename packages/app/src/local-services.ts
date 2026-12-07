/* Wires the local implementations together: a full A-Image with no cloud services. */
import { DiskStorage, FakePayments, LocalModerator, PlaceholderGenerator } from "@a-image/adapters";
import { openDatabase, PostgresJobQueue, Repo, type Database } from "@a-image/db";
import type { Services } from "./use-cases.js";

export interface LocalServicesOptions {
  databaseUrl: string;
  storageDir: string;
  webhookSecret?: string;
  generatorDelayMs?: number;
  migrate?: boolean;
}

export async function createLocalServices(o: LocalServicesOptions): Promise<{ services: Services; database: Database }> {
  const database = await openDatabase(o.databaseUrl);
  if (o.migrate !== false) await database.migrate();
  const services: Services = {
    repo: new Repo(database.db),
    queue: new PostgresJobQueue(database.db),
    storage: new DiskStorage(o.storageDir),
    generator: new PlaceholderGenerator({ delayMs: o.generatorDelayMs }),
    moderator: new LocalModerator(),
    payments: new FakePayments({ secret: o.webhookSecret ?? "dev-webhook-secret" }),
    now: () => new Date(),
  };
  return { services, database };
}
