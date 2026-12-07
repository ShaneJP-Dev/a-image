/* `npm run dev`: API + worker in one process, PGlite database in ./.data, no Docker needed. Works on Windows. */
process.env.RUN_WORKER ??= "true";
process.env.ADMIN_EMAILS ??= "admin@a-image.local";
await import("./main.js");
