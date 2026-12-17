// Checks every wishlisted game's price and sends a Discord alert when one goes on sale.

import type { Price } from "../../../shared/types.js";
import type { Repositories, UserRow } from "../db/repositories.js";
import { buildSaleMessage, formatCents } from "../services/discord.js";
import { deliver, deliveryChannel } from "../services/notifier.js";
import { getGameSummaries } from "../services/steam.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface SaleDecision {
  notify: boolean;
  /** The value to store in wishlist.notified_price_cents after this check. */
  nextNotifiedCents: number | null;
}

/**
 * The alert rule, kept pure so it can be unit tested:
 * - Not on sale: clear the marker so the next sale alerts again.
 * - On sale and never alerted for this sale: alert.
 * - On sale and the price fell below what we last alerted about: alert again.
 * - Otherwise (same sale, same or higher price): stay quiet.
 */
export function evaluateSale(notifiedCents: number | null, price: Price | null): SaleDecision {
  if (!price || price.discountPercent <= 0) return { notify: false, nextNotifiedCents: null };
  if (notifiedCents === null || price.finalCents < notifiedCents) {
    return { notify: true, nextNotifiedCents: price.finalCents };
  }
  return { notify: false, nextNotifiedCents: notifiedCents };
}

/** The marker to store when a game is added, so the sale the user is already looking at does not alert. */
export const initialNotifiedCents = (price: Price | null) =>
  price && price.discountPercent > 0 ? price.finalCents : null;

export async function runPriceCheck(repos: Repositories): Promise<{ checked: number; alerts: number }> {
  const rows = await repos.wishlist.all();
  if (rows.length === 0) return { checked: 0, alerts: 0 };

  const appids = [...new Set(rows.map((row) => row.appid))];
  const games = new Map((await getGameSummaries(appids)).map((game) => [game.appid, game]));
  await repos.prices.recordMany(
    [...games.values()].flatMap((game) => (game.price ? [{ appid: game.appid, price: game.price }] : [])),
  );
  const users = new Map<number, UserRow | undefined>();
  let alerts = 0;

  for (const row of rows) {
    const game = games.get(row.appid);
    if (!game) continue; // Lookup failed; keep the old state and try again next run.

    const decision = evaluateSale(row.notified_price_cents, game.price);
    if (!decision.notify) {
      if (decision.nextNotifiedCents !== row.notified_price_cents) {
        await repos.wishlist.setNotifiedPrice(row.user_id, row.appid, decision.nextNotifiedCents);
      }
      continue;
    }

    if (!users.has(row.user_id)) users.set(row.user_id, await repos.users.byId(row.user_id));
    const user = users.get(row.user_id);
    // Leave the marker untouched so the alert goes out once the user enables alerts or links Discord.
    if (!user || user.notify_on_sale !== 1 || !deliveryChannel(user)) continue;

    const price = game.price!;
    const summary = `${game.name}: ${price.discountPercent}% off, now ${formatCents(price.finalCents, price.currency)}`;
    try {
      await deliver(repos, user, buildSaleMessage(game, price));
      await repos.wishlist.setNotifiedPrice(row.user_id, row.appid, decision.nextNotifiedCents);
      await repos.notifications.record(user.id, row.appid, summary, true, null);
      alerts++;
    } catch (error) {
      // Retried on the next run. Log at most one failure per game per day.
      if (!(await repos.notifications.failedRecently(user.id, row.appid, DAY_MS))) {
        await repos.notifications.record(user.id, row.appid, summary, false, (error as Error).message.slice(0, 300));
      }
      console.warn(`[price-check] alert for user ${user.id}, app ${row.appid} failed:`, (error as Error).message);
    }
  }
  return { checked: appids.length, alerts };
}
