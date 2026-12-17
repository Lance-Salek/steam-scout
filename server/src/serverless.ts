// Entry point for Vercel. Each function instance opens the database and builds the
// Express app once, on its first request, then reuses them while it stays warm.
// Background work runs through /api/cron/run (Vercel Cron) instead of timers.

import type { IncomingMessage, ServerResponse } from "node:http";
import type { Express } from "express";
import { createApp } from "./app.js";
import { config } from "./config.js";
import { openDatabase } from "./db/index.js";
import { createRepositories } from "./db/repositories.js";

let appPromise: Promise<Express> | null = null;

function getApp(): Promise<Express> {
  if (config.isVercel && config.database.url.startsWith("file:")) {
    // Vercel functions have no persistent disk: a SQLite file would be wiped on every cold start.
    return Promise.reject(new Error("Set DATABASE_URL to a hosted libSQL/Turso database (libsql://...) on Vercel"));
  }
  appPromise ??= openDatabase(config.database.url, config.database.authToken)
    .then((db) => createApp(createRepositories(db)))
    .catch((error: unknown) => {
      // Let the next request try again instead of caching the failure for the instance's lifetime.
      appPromise = null;
      throw error;
    });
  return appPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const app = await getApp();
    app(req, res);
  } catch (error) {
    console.error("[startup] failed:", error);
    res.statusCode = 503;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ error: "The server is starting up or misconfigured. Please try again shortly." }));
  }
}
