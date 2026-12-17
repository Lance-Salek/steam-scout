import type { InValue } from "@libsql/client";
import type { PlayerPoint, Price, PricePoint, ReviewConsensus, User } from "../../../shared/types.js";
import type { DB } from "./index.js";

export interface UserRow {
  id: number;
  email: string;
  password_hash: string;
  display_name: string;
  notify_on_sale: number;
  discord_user_id: string | null;
  discord_username: string | null;
  discord_dm_channel_id: string | null;
  discord_webhook_url: string | null;
  created_at: number;
}

export interface WishlistRow {
  user_id: number;
  appid: number;
  added_at: number;
  notified_price_cents: number | null;
}

export interface NotificationRow {
  id: number;
  user_id: number;
  appid: number;
  message: string;
  delivered: number;
  error: string | null;
  created_at: number;
}

export function toPublicUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    notifyOnSale: row.notify_on_sale === 1,
    discord: {
      linked: row.discord_user_id !== null,
      username: row.discord_username,
      webhookConfigured: row.discord_webhook_url !== null,
    },
  };
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

const UPSERT_PRICE = `
  INSERT INTO price_snapshots (appid, day, final_cents, initial_cents, discount_percent) VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(appid, day) DO UPDATE SET
    initial_cents = CASE WHEN excluded.final_cents < final_cents THEN excluded.initial_cents ELSE initial_cents END,
    discount_percent = CASE WHEN excluded.final_cents < final_cents THEN excluded.discount_percent ELSE discount_percent END,
    final_cents = MIN(final_cents, excluded.final_cents)`;

/** All SQL lives here, behind typed async functions. */
export function createRepositories(db: DB) {
  const all = async <T>(sql: string, args: InValue[] = []): Promise<T[]> =>
    (await db.execute({ sql, args })).rows as unknown as T[];
  const get = async <T>(sql: string, args: InValue[] = []): Promise<T | undefined> => (await all<T>(sql, args))[0];
  const run = (sql: string, args: InValue[] = []) => db.execute({ sql, args });

  /**
   * Stores today's price for each game in one round trip. Each row keeps the lowest
   * price seen that day, so a sale that starts mid-day is not lost.
   */
  const recordPrices = async (entries: { appid: number; price: Price }[], at = Date.now()) => {
    if (entries.length === 0) return;
    const day = Math.floor(at / DAY_MS) * DAY_MS;
    await db.batch(
      entries.map(({ appid, price }) => ({
        sql: UPSERT_PRICE,
        args: [appid, day, price.finalCents, price.initialCents, price.discountPercent],
      })),
      "write",
    );
  };

  return {
    users: {
      byId: (id: number) => get<UserRow>("SELECT * FROM users WHERE id = ?", [id]),
      byEmail: (email: string) => get<UserRow>("SELECT * FROM users WHERE email = ?", [email]),
      async create(email: string, passwordHash: string, displayName: string): Promise<UserRow> {
        const row = await get<UserRow>(
          "INSERT INTO users (email, password_hash, display_name, created_at) VALUES (?, ?, ?, ?) RETURNING *",
          [email, passwordHash, displayName, Date.now()],
        );
        return row!;
      },
      updateProfile: (id: number, displayName: string, notifyOnSale: boolean) =>
        run("UPDATE users SET display_name = ?, notify_on_sale = ? WHERE id = ?", [
          displayName,
          notifyOnSale ? 1 : 0,
          id,
        ]),
      /** Links a Discord account, detaching it from any other local account in the same batch. */
      linkDiscord: (id: number, discordUserId: string, username: string) =>
        db.batch(
          [
            {
              sql: "UPDATE users SET discord_user_id = NULL, discord_username = NULL, discord_dm_channel_id = NULL WHERE discord_user_id = ? AND id != ?",
              args: [discordUserId, id],
            },
            {
              sql: "UPDATE users SET discord_user_id = ?, discord_username = ?, discord_dm_channel_id = NULL WHERE id = ?",
              args: [discordUserId, username, id],
            },
          ],
          "write",
        ),
      unlinkDiscord: (id: number) =>
        run(
          "UPDATE users SET discord_user_id = NULL, discord_username = NULL, discord_dm_channel_id = NULL WHERE id = ?",
          [id],
        ),
      setDmChannel: (id: number, channelId: string) =>
        run("UPDATE users SET discord_dm_channel_id = ? WHERE id = ?", [channelId, id]),
      setWebhook: (id: number, url: string | null) =>
        run("UPDATE users SET discord_webhook_url = ? WHERE id = ?", [url, id]),
      /** Deletes the account and everything that belongs to it. Explicit, so it doesn't depend on foreign-key settings. */
      delete: (id: number) =>
        db.batch(
          ["sessions", "wishlist", "notifications"]
            .map((table) => ({ sql: `DELETE FROM ${table} WHERE user_id = ?`, args: [id] }))
            .concat({ sql: "DELETE FROM users WHERE id = ?", args: [id] }),
          "write",
        ),
    },

    sessions: {
      create: (tokenHash: string, userId: number, ttlMs: number) => {
        const now = Date.now();
        return run("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)", [
          tokenHash,
          userId,
          now,
          now + ttlMs,
        ]);
      },
      user: (tokenHash: string) =>
        get<UserRow>(
          "SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ? AND sessions.expires_at > ?",
          [tokenHash, Date.now()],
        ),
      delete: (tokenHash: string) => run("DELETE FROM sessions WHERE token_hash = ?", [tokenHash]),
      pruneExpired: () => run("DELETE FROM sessions WHERE expires_at <= ?", [Date.now()]),
    },

    wishlist: {
      forUser: (userId: number) =>
        all<WishlistRow>("SELECT * FROM wishlist WHERE user_id = ? ORDER BY added_at DESC", [userId]),
      entry: (userId: number, appid: number) =>
        get<WishlistRow>("SELECT * FROM wishlist WHERE user_id = ? AND appid = ?", [userId, appid]),
      count: async (userId: number) =>
        (await get<{ count: number }>("SELECT COUNT(*) AS count FROM wishlist WHERE user_id = ?", [userId]))!.count,
      add: async (userId: number, appid: number, notifiedPriceCents: number | null) =>
        (
          await run(
            "INSERT OR IGNORE INTO wishlist (user_id, appid, added_at, notified_price_cents) VALUES (?, ?, ?, ?)",
            [userId, appid, Date.now(), notifiedPriceCents],
          )
        ).rowsAffected > 0,
      remove: async (userId: number, appid: number) =>
        (await run("DELETE FROM wishlist WHERE user_id = ? AND appid = ?", [userId, appid])).rowsAffected > 0,
      all: () => all<WishlistRow>("SELECT * FROM wishlist"),
      /** Distinct wishlisted games, most wishlisted first. */
      appIds: async (limit: number) =>
        (
          await all<{ appid: number }>("SELECT appid FROM wishlist GROUP BY appid ORDER BY COUNT(*) DESC LIMIT ?", [
            limit,
          ])
        ).map((row) => row.appid),
      setNotifiedPrice: (userId: number, appid: number, cents: number | null) =>
        run("UPDATE wishlist SET notified_price_cents = ? WHERE user_id = ? AND appid = ?", [cents, userId, appid]),
    },

    notifications: {
      record: (userId: number, appid: number, message: string, delivered: boolean, error: string | null) =>
        run(
          "INSERT INTO notifications (user_id, appid, message, delivered, error, created_at) VALUES (?, ?, ?, ?, ?, ?)",
          [userId, appid, message, delivered ? 1 : 0, error, Date.now()],
        ),
      recent: (userId: number, limit = 20) =>
        all<NotificationRow>("SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ?", [
          userId,
          limit,
        ]),
      failedRecently: async (userId: number, appid: number, withinMs: number) =>
        (await get(
          "SELECT id FROM notifications WHERE user_id = ? AND appid = ? AND delivered = 0 AND created_at > ? LIMIT 1",
          [userId, appid, Date.now() - withinMs],
        )) !== undefined,
    },

    consensus: {
      async get(appid: number, maxAgeMs: number): Promise<ReviewConsensus | null> {
        const row = await get<{ payload: string }>(
          "SELECT payload FROM review_summaries WHERE appid = ? AND created_at > ?",
          [appid, Date.now() - maxAgeMs],
        );
        return row ? (JSON.parse(row.payload) as ReviewConsensus) : null;
      },
      save: (consensus: ReviewConsensus) =>
        run(
          "INSERT INTO review_summaries (appid, payload, created_at) VALUES (?, ?, ?) ON CONFLICT(appid) DO UPDATE SET payload = excluded.payload, created_at = excluded.created_at",
          [consensus.appid, JSON.stringify(consensus), consensus.generatedAt],
        ),
    },

    snapshots: {
      record: (appid: number, players: number, at = Date.now()) =>
        run(
          "INSERT INTO player_snapshots (appid, hour, players) VALUES (?, ?, ?) ON CONFLICT(appid, hour) DO UPDATE SET players = MAX(players, excluded.players)",
          [appid, Math.floor(at / HOUR_MS) * HOUR_MS, players],
        ),
      forApp: async (appid: number): Promise<PlayerPoint[]> =>
        (
          await all<{ hour: number; players: number }>(
            "SELECT hour, players FROM player_snapshots WHERE appid = ? ORDER BY hour",
            [appid],
          )
        ).map((row) => ({ t: row.hour, players: row.players })),
      pruneOlderThan: (ms: number) => run("DELETE FROM player_snapshots WHERE hour < ?", [Date.now() - ms]),
    },

    prices: {
      recordMany: recordPrices,
      record: (appid: number, price: Price, at = Date.now()) => recordPrices([{ appid, price }], at),
      forApp: async (appid: number): Promise<PricePoint[]> =>
        (
          await all<{ day: number; final_cents: number; initial_cents: number; discount_percent: number }>(
            "SELECT day, final_cents, initial_cents, discount_percent FROM price_snapshots WHERE appid = ? ORDER BY day",
            [appid],
          )
        ).map((row) => ({
          t: row.day,
          finalCents: row.final_cents,
          initialCents: row.initial_cents,
          discountPercent: row.discount_percent,
        })),
      /** Games whose price was recorded recently: anything viewed, wishlisted or featured in that window. */
      trackedAppIds: async (sinceMs: number, limit: number) =>
        (
          await all<{ appid: number }>(
            "SELECT appid FROM price_snapshots WHERE day >= ? GROUP BY appid ORDER BY MAX(day) DESC LIMIT ?",
            [Date.now() - sinceMs, limit],
          )
        ).map((row) => row.appid),
    },

    rateLimits: {
      /** Counts one hit in a fixed window and returns the window's total. */
      async hit(key: string, windowMs: number): Promise<{ hits: number; resetAt: number }> {
        const now = Date.now();
        const row = await get<{ hits: number; reset_at: number }>(
          `INSERT INTO rate_limits (key, hits, reset_at) VALUES (?, 1, ?)
           ON CONFLICT(key) DO UPDATE SET
             hits = CASE WHEN reset_at <= ? THEN 1 ELSE hits + 1 END,
             reset_at = CASE WHEN reset_at <= ? THEN excluded.reset_at ELSE reset_at END
           RETURNING hits, reset_at`,
          [key, now + windowMs, now, now],
        );
        return { hits: row!.hits, resetAt: row!.reset_at };
      },
      undo: (key: string) => run("UPDATE rate_limits SET hits = MAX(hits - 1, 0) WHERE key = ?", [key]),
      reset: (key: string) => run("DELETE FROM rate_limits WHERE key = ?", [key]),
      pruneExpired: () => run("DELETE FROM rate_limits WHERE reset_at <= ?", [Date.now()]),
    },
  };
}

export type Repositories = ReturnType<typeof createRepositories>;
