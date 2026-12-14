/* `npm run dev`: API + worker in one process, PGlite database in ./.data, no Docker needed. Works on Windows. */
import { existsSync } from "node:fs";

// Settings in a .env file (never committed) are read here. Anything already set in the terminal wins.
if (existsSync(".env")) process.loadEnvFile(".env");
process.env.RUN_WORKER ??= "true";
process.env.ADMIN_EMAILS ??= "admin@a-image.local";
await import("./main.js");
