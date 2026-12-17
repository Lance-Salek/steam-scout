import { Router } from "express";
import { z } from "zod";
import type { HomeResponse, ReviewPage, SearchResponse } from "../../../shared/types.js";
import { config } from "../config.js";
import type { Repositories } from "../db/repositories.js";
import { MINUTE, cache } from "../lib/cache.js";
import { createLimiter } from "../lib/rateLimit.js";
import { appIdParam, parse } from "../middleware.js";
import {
  getBestDeals,
  getGameDetail,
  getMostPlayedGames,
  getPlayerHistory,
  getPriceHistory,
  getRelatedGames,
  searchGames,
} from "../services/games.js";
import { buildConsensus } from "../services/reviewConsensus.js";
import { getReviews, mapReview } from "../services/steam.js";

const CONSENSUS_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
const KEYWORD_RETRY_MS = 6 * 60 * 60 * 1000;

const SearchQuery = z.object({
  q: z.string().trim().min(1, "Enter a search term").max(100),
  extras: z.enum(["0", "1"]).default("0"),
});

const PlayersQuery = z.object({
  range: z.enum(["48h", "7d", "30d", "1y", "all"]).default("30d"),
});

const ReviewsQuery = z.object({
  sort: z.enum(["helpful", "recent"]).default("helpful"),
  filter: z.enum(["all", "positive", "negative"]).default("all"),
  cursor: z.string().max(200).default("*"),
});

export function gameRoutes(repos: Repositories) {
  const router = Router();

  // Summaries can call the Claude API, so cap how often one client can trigger new ones.
  const consensusLimiter = createLimiter(repos, "consensus", 10, 40);

  router.get("/home", async (_req, res) => {
    const [deals, mostPlayed] = await Promise.all([
      getBestDeals().catch((error) => {
        console.warn("[home] deals unavailable:", (error as Error).message);
        return [];
      }),
      getMostPlayedGames().catch((error) => {
        console.warn("[home] most played unavailable:", (error as Error).message);
        return [];
      }),
    ]);
    // Every price the home page shows becomes a data point in that game's price history.
    await repos.prices.recordMany(
      [...deals, ...mostPlayed].flatMap((game) => (game.price ? [{ appid: game.appid, price: game.price }] : [])),
    );
    const body: HomeResponse = { deals, mostPlayed };
    res.json(body);
  });

  router.get("/search", async (req, res) => {
    const { q, extras } = parse(SearchQuery, req.query);
    const body: SearchResponse = { query: q, results: await searchGames(q, { includeExtras: extras === "1" }) };
    res.json(body);
  });

  router.get("/games/:appid", async (req, res) => {
    const appid = parse(appIdParam, req.params.appid);
    const game = await getGameDetail(appid);
    await Promise.all([
      game.currentPlayers !== null ? repos.snapshots.record(appid, game.currentPlayers) : null,
      game.price ? repos.prices.record(appid, game.price) : null,
    ]);
    res.json(game);
  });

  router.get("/games/:appid/players", async (req, res) => {
    const appid = parse(appIdParam, req.params.appid);
    const { range } = parse(PlayersQuery, req.query);
    res.json(await getPlayerHistory(appid, range, await repos.snapshots.forApp(appid)));
  });

  router.get("/games/:appid/reviews", async (req, res) => {
    const appid = parse(appIdParam, req.params.appid);
    const { sort, filter, cursor } = parse(ReviewsQuery, req.query);
    const data = await getReviews(appid, { sort, filter, cursor, perPage: 10 });
    const reviews = (data.reviews ?? []).map(mapReview);
    // Steam keeps returning the same cursor once a list is exhausted.
    const next = data.cursor && data.cursor !== cursor && reviews.length > 0 ? data.cursor : null;
    const body: ReviewPage = { reviews, cursor: next };
    res.json(body);
  });

  router.get("/games/:appid/consensus", async (req, res, next) => {
    const appid = parse(appIdParam, req.params.appid);
    const cached = await repos.consensus.get(appid, CONSENSUS_MAX_AGE_MS);
    // A keyword summary is usually a fallback from a failed AI call, so retry those sooner.
    const fresh =
      cached &&
      (cached.source === "ai" || !config.anthropic.enabled || Date.now() - cached.generatedAt < KEYWORD_RETRY_MS);
    if (cached && fresh) {
      res.json(cached);
      return;
    }
    consensusLimiter(req, res, async () => {
      try {
        // Shares one in-flight generation between concurrent visitors to the same game.
        const consensus = await cache.wrap(`consensus:${appid}`, MINUTE, () => buildConsensus(appid));
        if (!consensus) {
          res.status(204).end();
          return;
        }
        await repos.consensus.save(consensus);
        res.json(consensus);
      } catch (error) {
        next(error);
      }
    });
  });

  router.get("/games/:appid/prices", async (req, res) => {
    const appid = parse(appIdParam, req.params.appid);
    const history = await getPriceHistory(appid, []);
    if (history.current) await repos.prices.record(appid, history.current);
    res.json({ ...history, points: await repos.prices.forApp(appid) });
  });

  router.get("/games/:appid/related", async (req, res) => {
    const appid = parse(appIdParam, req.params.appid);
    res.json(await getRelatedGames(appid));
  });

  return router;
}
