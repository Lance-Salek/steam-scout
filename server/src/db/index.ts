import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Client } from "@libsql/client";
import { migrations } from "./migrations.js";

export type DB = Client;

const isLocal = (url: string) => url === ":memory:" || url.startsWith("file:");

/**
 * Opens the database and brings its schema up to date. A `file:` URL is a local
 * SQLite file (development and self-hosting). A `libsql://` or `https://` URL is
 * a hosted Turso database, reached over HTTP so no native module is needed in
 * serverless functions.
 */
export async function openDatabase(url: string, authToken?: string): Promise<DB> {
  let db: DB;
  if (isLocal(url)) {
    const filePath = url.startsWith("file:") ? url.slice("file:".length) : "";
    if (filePath && !filePath.startsWith(":memory:")) {
      fs.mkdirSync(path.dirname(filePath.startsWith("//") ? fileURLToPath(url) : filePath), { recursive: true });
    }
    const { createClient } = await import("@libsql/client");
    db = createClient({ url, intMode: "number" });
    await db.execute("PRAGMA foreign_keys = ON");
  } else {
    const { createClient } = await import("@libsql/client/web");
    db = createClient({ url, authToken, intMode: "number" });
  }
  await migrate(db);
  return db;
}

async function appliedVersions(db: DB): Promise<Set<number>> {
  await db.execute(
    "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL)",
  );
  const applied = new Set(
    (await db.execute("SELECT version FROM schema_migrations")).rows.map((row) => Number(row.version)),
  );

  // Databases created before this table existed tracked their version in PRAGMA user_version.
  if (applied.size === 0) {
    const legacy = Number((await db.execute("PRAGMA user_version")).rows[0]?.[0] ?? 0);
    for (let version = 1; version <= legacy; version++) {
      await db.execute({
        sql: "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)",
        args: [version, Date.now()],
      });
      applied.add(version);
    }
  }
  return applied;
}

/** Runs each pending migration as one write batch, so a failed migration leaves nothing half applied. */
async function migrate(db: DB) {
  const applied = await appliedVersions(db);
  for (const [index, statements] of migrations.entries()) {
    const version = index + 1;
    if (applied.has(version)) continue;
    await db.batch(
      [
        ...statements,
        {
          sql: "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)",
          args: [version, Date.now()],
        },
      ],
      "write",
    );
  }
}
