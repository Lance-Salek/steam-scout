// Background work, shared by the in-process scheduler (self-hosting) and the
// /api/cron/run endpoint (Vercel Cron). Every task is safe to run more often than
// needed: price and player snapshots are upserts, and alerts track what was sent.

import type { Repositories } from "../db/repositories.js";
import { getBestDeals, getMostPlayedGames } from "../services/games.js";
import { getCurrentPlayers, getGameSummaries } from "../services/steam.js";
import { runPriceCheck } from "./priceAlerts.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const TRACKED_WINDOW_MS = 60 * DAY_MS;
const MAX_TRACKED_GAMES = 500;
const MAX_PLAYER_SNAPSHOTS = 100;

/** Runs `task` over `items` with at most `limit` running at once. */
export async function mapLimit<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * Records today's price for every game worth tracking: anything wishlisted, anything
 * someone looked at in the last 60 days, and the games on the home page. This is what
 * builds each game's price history, since Steam publishes none.
 */
export async function recordTrackedPrices(repos: Repositories): Promise<number> {
  const [wishlisted, recent, deals, mostPlayed] = await Promise.all([
    repos.wishlist.appIds(MAX_TRACKED_GAMES),
    repos.prices.trackedAppIds(TRACKED_WINDOW_MS, MAX_TRACKED_GAMES),
    getBestDeals().catch(() => []),
    getMostPlayedGames().catch(() => []),
  ]);
  const appids = [
    ...new Set([...wishlisted, ...deals.map((g) => g.appid), ...mostPlayed.map((g) => g.appid), ...recent]),
  ].slice(0, MAX_TRACKED_GAMES);

  const games = await getGameSummaries(appids);
  const entries = games.flatMap((game) => (game.price ? [{ appid: game.appid, price: game.price }] : []));
  await repos.prices.recordMany(entries);
  return entries.length;
}

/** Records player counts for the most wishlisted games, which backs the chart when SteamCharts has no data. */
export async function snapshotPlayers(repos: Repositories): Promise<number> {
  const appids = await repos.wishlist.appIds(MAX_PLAYER_SNAPSHOTS);
  const counts = await mapLimit(appids, 8, (appid) => getCurrentPlayers(appid));
  let recorded = 0;
  for (const [index, players] of counts.entries()) {
    if (players === null) continue;
    await repos.snapshots.record(appids[index]!, players);
    recorded++;
  }
  return recorded;
}

export async function cleanUp(repos: Repositories): Promise<void> {
  await Promise.all([
    repos.sessions.pruneExpired(),
    repos.rateLimits.pruneExpired(),
    repos.snapshots.pruneOlderThan(365 * DAY_MS),
  ]);
}

export interface TaskReport {
  [task: string]: string;
}

/** Runs every task, isolating failures so one broken data source doesn't stop the rest. */
export async function runScheduledTasks(repos: Repositories): Promise<TaskReport> {
  const report: TaskReport = {};
  const step = async (name: string, task: () => Promise<string>) => {
    const started = Date.now();
    try {
      report[name] = `${await task()} (${Date.now() - started}ms)`;
    } catch (error) {
      report[name] = `failed: ${(error as Error).message}`;
      console.error(`[tasks] ${name} failed:`, error);
    }
  };

  await step("priceCheck", async () => {
    const { checked, alerts } = await runPriceCheck(repos);
    return `${checked} wishlisted games checked, ${alerts} alerts sent`;
  });
  await step("prices", async () => `${await recordTrackedPrices(repos)} prices recorded`);
  await step("players", async () => `${await snapshotPlayers(repos)} player counts recorded`);
  await step("cleanup", async () => {
    await cleanUp(repos);
    return "done";
  });
  return report;
}
