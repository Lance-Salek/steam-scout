import { Router } from "express";
import type { GameSummary, WishlistItem } from "../../../shared/types.js";
import type { Repositories } from "../db/repositories.js";
import { initialNotifiedCents } from "../jobs/priceAlerts.js";
import { HttpError, notFound } from "../lib/errors.js";
import { appIdParam, parse, requireUser } from "../middleware.js";
import { getGameSummaries } from "../services/steam.js";

const MAX_WISHLIST = 500;

/** Every price the wishlist shows becomes a point in that game's price history. */
const pricesOf = (games: GameSummary[]) =>
  games.flatMap((game) => (game.price ? [{ appid: game.appid, price: game.price }] : []));

export function wishlistRoutes(repos: Repositories) {
  const router = Router();

  router.get("/wishlist", async (req, res) => {
    const user = requireUser(req);
    const rows = await repos.wishlist.forUser(user.id);
    const summaries = await getGameSummaries(rows.map((row) => row.appid));
    await repos.prices.recordMany(pricesOf(summaries));
    const games = new Map(summaries.map((game) => [game.appid, game]));
    const body: WishlistItem[] = rows.map((row) => ({
      appid: row.appid,
      addedAt: row.added_at,
      game: games.get(row.appid) ?? null,
    }));
    res.json(body);
  });

  router.put("/wishlist/:appid", async (req, res) => {
    const user = requireUser(req);
    const appid = parse(appIdParam, req.params.appid);
    if (await repos.wishlist.entry(user.id, appid)) {
      res.status(204).end();
      return;
    }
    if ((await repos.wishlist.count(user.id)) >= MAX_WISHLIST) {
      throw new HttpError(400, `Wishlists are limited to ${MAX_WISHLIST} games`);
    }
    const [game] = await getGameSummaries([appid]);
    if (!game) throw notFound("Game");
    await repos.wishlist.add(user.id, appid, initialNotifiedCents(game.price));
    await repos.prices.recordMany(pricesOf([game]));
    res.status(201).json({ appid });
  });

  router.delete("/wishlist/:appid", async (req, res) => {
    const user = requireUser(req);
    const appid = parse(appIdParam, req.params.appid);
    await repos.wishlist.remove(user.id, appid);
    res.status(204).end();
  });

  return router;
}
