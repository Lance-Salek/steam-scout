// Combines the individual data sources into the shapes the API returns.

import type {
  Deal,
  GameDetail,
  GameSummary,
  HomeResponse,
  PlayerHistory,
  PlayerPoint,
  PlayerRange,
  Price,
  PriceHistory,
  PricePoint,
  SearchResult,
} from "../../../shared/types.js";
import { HOUR, MINUTE, cache } from "../lib/cache.js";
import { notFound } from "../lib/errors.js";
import { decodeEntities, htmlToParagraphs, normalizeTitle } from "../lib/text.js";
import { type HistoricalLow, getAllTimeLowForSteamApp, getHistoricalLows, getSteamDeals } from "./cheapshark.js";
import {
  type AppDetails,
  type StoreItem,
  getAppDetails,
  getCurrentPlayers,
  getGameSummaries,
  getMoreLikeThis,
  getMostPlayed,
  getStoreItems,
  getTagNames,
  itemKind,
  searchStore,
  toGameSummary,
} from "./steam.js";
import { getSteamChartsHistory } from "./steamcharts.js";
import { searchTagsRelaxed } from "./tagSearch.js";

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

/** Pulls an app id out of input like "1145360" or "https://store.steampowered.com/app/1145360/Hades/". */
export function parseAppIdQuery(query: string): number | null {
  const trimmed = query.trim();
  const fromUrl = trimmed.match(/(?:store\.steampowered\.com|steamcommunity\.com)\/app\/(\d+)/i);
  const raw = fromUrl?.[1] ?? (/^\d{1,9}$/.test(trimmed) ? trimmed : null);
  const appid = raw ? Number(raw) : NaN;
  return Number.isSafeInteger(appid) && appid > 0 ? appid : null;
}

/**
 * Ranks Steam's results. Steam's own order is a good relevance signal but it often
 * puts soundtracks and DLC above the base game, so the score also rewards exact
 * title matches, real games, and popularity (review count, log scaled).
 */
export function rankSearchResults(query: string, results: SearchResult[]): SearchResult[] {
  const q = normalizeTitle(query);
  const scored = results.map((result, index) => {
    const name = normalizeTitle(result.name);
    let score = (results.length - index) * 1.0;
    if (name === q) score += 12;
    else if (name.startsWith(q)) score += 4;
    else if (q.length > 0 && name.includes(q)) score += 2;
    if (result.kind === "game") score += 6;
    score += Math.log10((result.reviews?.total ?? 0) + 1) * 1.5;
    return { result, score };
  });
  return scored.sort((a, b) => b.score - a.score).map((entry) => entry.result);
}

export async function searchGames(query: string, options: { includeExtras: boolean }): Promise<SearchResult[]> {
  const directId = parseAppIdQuery(query);

  let hits = await searchStore(query);
  // Steam's search is strict about the trailing word while someone is still typing it.
  if (hits.length === 0 && query.includes(" ")) {
    hits = await searchStore(query.slice(0, query.lastIndexOf(" ")));
  }

  const metascores = new Map(hits.map((hit) => [hit.id, hit.metascore ? Number(hit.metascore) || null : null]));
  const ids = directId ? [directId, ...hits.map((hit) => hit.id)] : hits.map((hit) => hit.id);
  const [items, tagNames] = await Promise.all([getStoreItems(ids), getTagNames()]);

  const results: SearchResult[] = [];
  for (const id of new Set(ids)) {
    const item = items.get(id);
    if (!item) continue;
    results.push({
      ...toGameSummary(item, tagNames),
      metascore: metascores.get(id) ?? null,
      kind: itemKind(item.type),
    });
  }

  const ranked = rankSearchResults(query, results);
  const filtered = options.includeExtras ? ranked : ranked.filter((result) => result.kind === "game");
  if (directId) {
    const direct = ranked.find((result) => result.appid === directId);
    if (direct) return [direct, ...filtered.filter((result) => result.appid !== directId)];
  }
  return filtered;
}

// ---------------------------------------------------------------------------
// Game detail
// ---------------------------------------------------------------------------

function priceFromAppDetails(details: AppDetails): Price | null {
  const overview = details.price_overview;
  if (!overview) return null;
  return {
    currency: overview.currency,
    initialCents: overview.initial,
    finalCents: overview.final,
    discountPercent: overview.discount_percent,
    discountEndsAt: null,
  };
}

export function buildGameDetail(
  appid: number,
  details: AppDetails | null,
  summary: GameSummary | null,
  currentPlayers: number | null,
): GameDetail {
  const base: GameSummary = summary ?? {
    appid,
    name: details?.name ?? `App ${appid}`,
    capsuleImage: details?.capsule_image ?? "",
    headerImage: details?.header_image ?? "",
    isFree: details?.is_free ?? false,
    price: details ? priceFromAppDetails(details) : null,
    reviews: null,
    tags: [],
    releaseDate: null,
  };

  return {
    ...base,
    name: details?.name ?? base.name,
    headerImage: details?.header_image ?? base.headerImage,
    isFree: details?.is_free ?? base.isFree,
    // GetItems knows when a discount ends; appdetails is the fallback for apps it skips.
    price: base.price ?? (details ? priceFromAppDetails(details) : null),
    shortDescription: decodeEntities(details?.short_description ?? "").trim(),
    about: htmlToParagraphs(details?.about_the_game ?? ""),
    backgroundImage: details?.background_raw ?? null,
    developers: details?.developers ?? [],
    publishers: details?.publishers ?? [],
    genres: (details?.genres ?? []).map((genre) => genre.description),
    categories: (details?.categories ?? []).map((category) => category.description),
    releaseDateText: details?.release_date?.date ?? "",
    comingSoon: details?.release_date?.coming_soon ?? false,
    platforms: details?.platforms ?? { windows: true, mac: false, linux: false },
    metacritic: details?.metacritic ? { score: details.metacritic.score, url: details.metacritic.url ?? null } : null,
    screenshots: (details?.screenshots ?? []).slice(0, 10).map((shot) => ({
      thumbnail: shot.path_thumbnail,
      full: shot.path_full,
    })),
    website: details?.website || null,
    steamUrl: `https://store.steampowered.com/app/${appid}/`,
    currentPlayers,
  };
}

export async function getGameDetail(appid: number): Promise<GameDetail> {
  const [details, summaries, currentPlayers] = await Promise.all([
    getAppDetails(appid),
    getGameSummaries([appid]),
    getCurrentPlayers(appid),
  ]);
  const summary = summaries[0] ?? null;
  if (!details && !summary) throw notFound("Game");
  return buildGameDetail(appid, details, summary, currentPlayers);
}

// ---------------------------------------------------------------------------
// Player history
// ---------------------------------------------------------------------------

const RANGE_MS: Record<Exclude<PlayerRange, "all">, number> = {
  "48h": 48 * HOUR,
  "7d": 7 * 24 * HOUR,
  "30d": 30 * 24 * HOUR,
  "1y": 365 * 24 * HOUR,
};

export function filterRange(points: PlayerPoint[], range: PlayerRange, now = Date.now()): PlayerPoint[] {
  if (range === "all") return points;
  const since = now - RANGE_MS[range];
  return points.filter((point) => point.t >= since);
}

export async function getPlayerHistory(
  appid: number,
  range: PlayerRange,
  localPoints: PlayerPoint[],
): Promise<PlayerHistory> {
  const [remote, current] = await Promise.all([getSteamChartsHistory(appid), getCurrentPlayers(appid)]);
  const source = remote.length > 0 ? "steamcharts" : "local";
  const points = filterRange(source === "steamcharts" ? remote : localPoints, range);
  const peak = points.reduce<number | null>(
    (max, point) => (max === null || point.players > max ? point.players : max),
    null,
  );
  return { appid, range, current, peak, points, source };
}

// ---------------------------------------------------------------------------
// Related games
// ---------------------------------------------------------------------------

async function relatedByTag(appid: number, item: StoreItem | undefined): Promise<number[]> {
  const tagNames = await getTagNames();
  const topTags = (item?.tagids ?? [])
    .map((id) => tagNames.get(id))
    .filter((name): name is string => Boolean(name))
    .slice(0, 3);
  if (topTags.length === 0) return [];
  const { appids } = await searchTagsRelaxed(topTags);
  return appids.filter((id) => id !== appid);
}

export async function getRelatedGames(appid: number, limit = 12): Promise<GameSummary[]> {
  let candidates: number[] = [];
  try {
    candidates = await getMoreLikeThis(appid);
  } catch {
    // Fall through to the tag-based fallback.
  }
  if (candidates.length === 0) {
    const self = await getStoreItems([appid]);
    candidates = await relatedByTag(appid, self.get(appid));
  }

  const [items, tagNames] = await Promise.all([getStoreItems(candidates.slice(0, limit + 8)), getTagNames()]);
  return candidates
    .map((id) => items.get(id))
    .filter((item): item is StoreItem => item !== undefined && itemKind(item.type) === "game")
    .slice(0, limit)
    .map((item) => toGameSummary(item, tagNames));
}

// ---------------------------------------------------------------------------
// Home page
// ---------------------------------------------------------------------------

/** Steam games with enough reviews to count as "popular" for the deals rail. */
const MIN_RATING_COUNT = 2000;

export async function getBestDeals(limit = 12): Promise<Deal[]> {
  return cache.wrap(`home:deals:${limit}`, 20 * MINUTE, async () => {
    const deals = (await getSteamDeals()).filter(
      (deal) => deal.steamAppID && Number(deal.steamRatingCount) >= MIN_RATING_COUNT,
    );
    const shortlist = deals.slice(0, limit * 2);
    const appids = shortlist.map((deal) => Number(deal.steamAppID));
    const [summaries, lows] = await Promise.all([
      getGameSummaries(appids),
      getHistoricalLows(shortlist.map((deal) => deal.gameID)).catch(() => new Map<string, HistoricalLow>()),
    ]);
    const byAppId = new Map(summaries.map((summary) => [summary.appid, summary]));

    const result: Deal[] = [];
    for (const deal of shortlist) {
      const summary = byAppId.get(Number(deal.steamAppID));
      // CheapShark can lag behind Steam by a few hours; trust Steam's live price.
      if (!summary?.price || summary.price.discountPercent <= 0) continue;
      result.push({
        ...summary,
        metascore: Number(deal.metacriticScore) || null,
        historicalLowCents: lows.get(deal.gameID)?.cents ?? null,
      });
      if (result.length === limit) break;
    }
    return result;
  });
}

export async function getMostPlayedGames(limit = 10): Promise<HomeResponse["mostPlayed"]> {
  const ranks = (await getMostPlayed()).slice(0, limit);
  const [summaries, counts] = await Promise.all([
    getGameSummaries(ranks.map((rank) => rank.appid)),
    Promise.all(ranks.map((rank) => getCurrentPlayers(rank.appid))),
  ]);
  const byAppId = new Map(summaries.map((summary) => [summary.appid, summary]));
  return ranks.flatMap((rank, index) => {
    const summary = byAppId.get(rank.appid);
    return summary ? [{ ...summary, rank: rank.rank, currentPlayers: counts[index] ?? null }] : [];
  });
}

// ---------------------------------------------------------------------------
// Price history
// ---------------------------------------------------------------------------

/**
 * Prices Steam Scout has recorded for a game, plus CheapShark's all-time low as
 * a reference. Steam publishes no price history, so the series starts on the
 * first day anyone viewed or wishlisted the game here.
 */
export async function getPriceHistory(appid: number, recorded: PricePoint[]): Promise<PriceHistory> {
  const [[summary], allTimeLow] = await Promise.all([
    getGameSummaries([appid]),
    getAllTimeLowForSteamApp(appid).catch(() => null),
  ]);
  if (!summary) throw notFound("Game");
  return {
    appid,
    currency: summary.price?.currency ?? "USD",
    isFree: summary.isFree,
    current: summary.price,
    points: recorded,
    allTimeLow,
  };
}
