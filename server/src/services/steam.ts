// Client for Steam's public storefront and Web API endpoints. None of these need an API key.

import type { GameSummary, Price, ReviewFilter, ReviewSort, ReviewStats, SearchResult } from "../../../shared/types.js";
import { config } from "../config.js";
import { HOUR, MINUTE, cache } from "../lib/cache.js";
import { buildUrl, getJson, getText } from "../lib/http.js";
import { decodeEntities, stripBbcode } from "../lib/text.js";

const STORE = "https://store.steampowered.com";
const WEB_API = "https://api.steampowered.com";
const ASSET_BASE = "https://shared.akamai.steamstatic.com/store_item_assets/";
const { countryCode, language } = config.store;

// ---------------------------------------------------------------------------
// Raw response shapes (only the fields this app reads)
// ---------------------------------------------------------------------------

interface StoreSearchItem {
  type: string;
  name: string;
  id: number;
  metascore?: string;
}

export interface StoreItem {
  id: number;
  success: number;
  name?: string;
  type?: number;
  is_free?: boolean;
  tagids?: number[];
  reviews?: {
    summary_filtered?: {
      review_count: number;
      percent_positive: number;
      review_score: number;
      review_score_label: string;
    };
  };
  assets?: {
    asset_url_format?: string;
    header?: string;
    small_capsule?: string;
    main_capsule?: string;
  };
  release?: { steam_release_date?: number; original_steam_release_date?: number };
  best_purchase_option?: {
    final_price_in_cents?: string;
    original_price_in_cents?: string;
    discount_pct?: number;
    active_discounts?: { discount_end_date?: number }[];
  };
}

export interface AppDetails {
  type: string;
  name: string;
  steam_appid: number;
  is_free: boolean;
  short_description?: string;
  about_the_game?: string;
  header_image?: string;
  capsule_image?: string;
  background_raw?: string;
  website?: string | null;
  developers?: string[];
  publishers?: string[];
  genres?: { id: string; description: string }[];
  categories?: { id: number; description: string }[];
  release_date?: { coming_soon: boolean; date: string };
  platforms?: { windows: boolean; mac: boolean; linux: boolean };
  metacritic?: { score: number; url?: string };
  screenshots?: { path_thumbnail: string; path_full: string }[];
  price_overview?: { currency: string; initial: number; final: number; discount_percent: number };
}

interface RawReview {
  recommendationid: string;
  author: {
    personaname?: string;
    avatar?: string;
    profile_url?: string;
    num_reviews?: number;
    playtime_forever?: number;
    playtime_at_review?: number;
  };
  review: string;
  timestamp_created: number;
  voted_up: boolean;
  votes_up: number;
  votes_funny: number;
  written_during_early_access: boolean;
  primarily_steam_deck?: boolean;
}

export interface ReviewsResponse {
  success: number;
  cursor?: string;
  reviews?: RawReview[];
}

// ---------------------------------------------------------------------------
// Mapping helpers (pure, unit tested)
// ---------------------------------------------------------------------------

/** Steam's EStoreAppType values, collapsed into the buckets the UI cares about. */
export function itemKind(type: number | undefined): SearchResult["kind"] {
  switch (type) {
    case 0:
      return "game";
    case 1:
      return "demo";
    case 4:
      return "dlc";
    case 6:
    case 13:
      return "software";
    case 11:
      return "soundtrack";
    default:
      return "other";
  }
}

function assetUrl(item: StoreItem, file: string | undefined, fallback: string): string {
  const format = item.assets?.asset_url_format;
  if (!format || !file) return `${ASSET_BASE}steam/apps/${item.id}/${fallback}`;
  return ASSET_BASE + format.replace("${FILENAME}", file);
}

export function priceFromStoreItem(item: StoreItem): Price | null {
  const option = item.best_purchase_option;
  if (!option?.final_price_in_cents) return null;
  const finalCents = Number(option.final_price_in_cents);
  const initialCents = Number(option.original_price_in_cents ?? option.final_price_in_cents);
  if (!Number.isFinite(finalCents) || !Number.isFinite(initialCents)) return null;
  const discountPercent = option.discount_pct ?? 0;
  return {
    currency: config.store.currency,
    initialCents,
    finalCents,
    discountPercent,
    discountEndsAt: discountPercent > 0 ? (option.active_discounts?.[0]?.discount_end_date ?? null) : null,
  };
}

export function reviewStatsFromStoreItem(item: StoreItem): ReviewStats | null {
  const summary = item.reviews?.summary_filtered;
  if (!summary || summary.review_count === 0) return null;
  return {
    label: summary.review_score_label,
    score: summary.review_score,
    percentPositive: summary.percent_positive,
    total: summary.review_count,
  };
}

export function toGameSummary(item: StoreItem, tagNames: Map<number, string>): GameSummary {
  return {
    appid: item.id,
    name: item.name ?? `App ${item.id}`,
    capsuleImage: assetUrl(item, item.assets?.small_capsule, "capsule_231x87.jpg"),
    headerImage: assetUrl(item, item.assets?.header, "header.jpg"),
    isFree: item.is_free ?? false,
    price: priceFromStoreItem(item),
    reviews: reviewStatsFromStoreItem(item),
    tags: (item.tagids ?? [])
      .map((id) => tagNames.get(id))
      .filter((name): name is string => Boolean(name))
      .slice(0, 6),
    releaseDate: item.release?.original_steam_release_date ?? item.release?.steam_release_date ?? null,
  };
}

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

export async function searchStore(term: string): Promise<StoreSearchItem[]> {
  const key = `steam:search:${term.toLowerCase()}`;
  return cache.wrap(key, 10 * MINUTE, async () => {
    const url = buildUrl(`${STORE}/api/storesearch/`, { term, cc: countryCode, l: language });
    const data = await getJson<{ items?: StoreSearchItem[] }>(url, { source: "Steam search" });
    return (data.items ?? []).filter((item) => item.type === "app");
  });
}

/** Maps tag ids to names using Steam's public list of popular user tags. */
export async function getTagNames(): Promise<Map<number, string>> {
  return cache.wrap("steam:tags", 24 * HOUR, async () => {
    const tags = await getJson<{ tagid: number; name: string }[]>(`${STORE}/tagdata/populartags/english`, {
      source: "Steam tags",
    });
    return new Map(tags.map((tag) => [tag.tagid, tag.name]));
  });
}

const ITEM_TTL = 15 * MINUTE;
const ITEM_BATCH = 50;

/**
 * Batch lookup through IStoreBrowseService/GetItems: names, artwork, price, review
 * summary and tags for many apps in one request. Each app is cached on its own so
 * overlapping batches (home page, related games, wishlists) reuse each other's work.
 */
export async function getStoreItems(appids: number[]): Promise<Map<number, StoreItem>> {
  const result = new Map<number, StoreItem>();
  const missing: number[] = [];

  for (const appid of new Set(appids)) {
    const hit = cache.get<StoreItem | null>(`steam:item:${appid}`);
    if (hit === undefined) missing.push(appid);
    else if (hit) result.set(appid, hit);
  }

  for (let i = 0; i < missing.length; i += ITEM_BATCH) {
    const batch = missing.slice(i, i + ITEM_BATCH);
    const input = {
      ids: batch.map((appid) => ({ appid })),
      context: { language, country_code: countryCode },
      data_request: {
        include_assets: true,
        include_reviews: true,
        include_basic_info: false,
        include_tag_count: 12,
        include_release: true,
      },
    };
    const url = buildUrl(`${WEB_API}/IStoreBrowseService/GetItems/v1/`, { input_json: JSON.stringify(input) });
    const data = await getJson<{ response?: { store_items?: StoreItem[] } }>(url, { source: "Steam store" });
    const returned = new Map((data.response?.store_items ?? []).map((item) => [item.id, item]));

    for (const appid of batch) {
      const item = returned.get(appid);
      const valid = item && item.success === 1 && item.name ? item : null;
      cache.set(`steam:item:${appid}`, valid, ITEM_TTL);
      if (valid) result.set(appid, valid);
    }
  }
  return result;
}

/** Convenience wrapper that returns `GameSummary` records in the order requested. */
export async function getGameSummaries(appids: number[]): Promise<GameSummary[]> {
  const [items, tagNames] = await Promise.all([getStoreItems(appids), getTagNames()]);
  return appids.flatMap((appid) => {
    const item = items.get(appid);
    return item ? [toGameSummary(item, tagNames)] : [];
  });
}

export async function getAppDetails(appid: number): Promise<AppDetails | null> {
  return cache.wrap(`steam:details:${appid}`, 30 * MINUTE, async () => {
    const url = buildUrl(`${STORE}/api/appdetails`, { appids: appid, cc: countryCode, l: language });
    const data = await getJson<Record<string, { success: boolean; data?: AppDetails }>>(url, {
      source: "Steam app details",
    });
    const entry = data[String(appid)];
    return entry?.success && entry.data ? entry.data : null;
  });
}

export async function getCurrentPlayers(appid: number): Promise<number | null> {
  return cache.wrap(`steam:players:${appid}`, 5 * MINUTE, async () => {
    const url = buildUrl(`${WEB_API}/ISteamUserStats/GetNumberOfCurrentPlayers/v1/`, { appid });
    try {
      const data = await getJson<{ response?: { result: number; player_count?: number } }>(url, {
        source: "Steam player count",
        retries: 0,
      });
      return data.response?.result === 1 ? (data.response.player_count ?? null) : null;
    } catch {
      // Steam answers 404 for apps it does not track (unreleased games, software).
      return null;
    }
  });
}

export interface ReviewQuery {
  sort: ReviewSort;
  filter: ReviewFilter;
  cursor: string;
  perPage: number;
}

/**
 * Steam retired the documented /appreviews endpoint in favour of /ajaxappreviews,
 * which the store's own review widget calls. It takes the same parameters.
 */
export async function getReviews(appid: number, query: ReviewQuery): Promise<ReviewsResponse> {
  const key = `steam:reviews:${appid}:${query.sort}:${query.filter}:${query.perPage}:${query.cursor}`;
  return cache.wrap(key, 5 * MINUTE, () => {
    const url = buildUrl(`${STORE}/ajaxappreviews/${appid}`, {
      cursor: query.cursor,
      language,
      filter: query.sort === "recent" ? "recent" : "all",
      review_type: query.filter,
      purchase_type: "all",
      num_per_page: query.perPage,
      filter_offtopic_activity: 1,
      use_review_quality: 1,
    });
    return getJson<ReviewsResponse>(url, { source: "Steam reviews" });
  });
}

export function mapReview(raw: RawReview) {
  return {
    id: raw.recommendationid,
    authorName: decodeEntities(raw.author.personaname ?? "Steam user"),
    authorAvatar: raw.author.avatar ? `https://avatars.steamstatic.com/${raw.author.avatar}_medium.jpg` : null,
    authorProfileUrl: raw.author.profile_url ?? null,
    authorReviewCount: raw.author.num_reviews ?? 0,
    playtimeHours: Math.round((raw.author.playtime_forever ?? 0) / 6) / 10,
    playtimeAtReviewHours: Math.round((raw.author.playtime_at_review ?? 0) / 6) / 10,
    votedUp: raw.voted_up,
    text: stripBbcode(raw.review),
    createdAt: raw.timestamp_created,
    helpfulVotes: raw.votes_up,
    funnyVotes: raw.votes_funny,
    earlyAccess: raw.written_during_early_access,
    steamDeck: raw.primarily_steam_deck ?? false,
  };
}

/** App ids from the store's "More like this" panel, which is Steam's own similarity model. */
export async function getMoreLikeThis(appid: number): Promise<number[]> {
  return cache.wrap(`steam:morelike:${appid}`, 6 * HOUR, async () => {
    const html = await getText(`${STORE}/recommended/morelike/app/${appid}/`, {
      source: "Steam recommendations",
      headers: { Cookie: "birthtime=470682001; wants_mature_content=1" },
    });
    const ids = [...html.matchAll(/data-ds-appid="(\d+)"/g)].map((match) => Number(match[1]));
    return [...new Set(ids)].filter((id) => id !== appid);
  });
}

/** Resolves user-tag names (as shown on the store) to Steam's numeric tag ids. Unknown names are skipped. */
export async function tagIdsFor(names: string[]): Promise<number[]> {
  const byName = new Map([...(await getTagNames())].map(([id, name]) => [name.toLowerCase(), id]));
  return names.map((name) => byName.get(name.toLowerCase())).filter((id): id is number => id !== undefined);
}

/**
 * Store search filtered to games carrying every given tag, in Steam's relevance
 * order (which leans on sales and reviews). Returns app ids only.
 */
export async function searchByTags(
  tagIds: number[],
  options: { maxPriceDollars?: number | null } = {},
): Promise<number[]> {
  const maxprice = options.maxPriceDollars === 0 ? "free" : (options.maxPriceDollars ?? undefined);
  const key = `steam:tagsearch:${tagIds.join(",")}:${maxprice ?? ""}`;
  return cache.wrap(key, 6 * HOUR, async () => {
    const url = buildUrl(`${STORE}/search/results/`, {
      tags: tagIds.join(","),
      category1: 998, // games only
      maxprice,
      infinite: 1,
      start: 0,
      count: 50,
      cc: countryCode,
      l: language,
      ndl: 1,
    });
    const data = await getJson<{ results_html?: string }>(url, { source: "Steam search" });
    const ids = [...(data.results_html ?? "").matchAll(/data-ds-appid="(\d+)"/g)].map((match) => Number(match[1]));
    return [...new Set(ids)];
  });
}

export async function getMostPlayed(): Promise<{ rank: number; appid: number }[]> {
  return cache.wrap("steam:mostplayed", 30 * MINUTE, async () => {
    const data = await getJson<{ response?: { ranks?: { rank: number; appid: number }[] } }>(
      `${WEB_API}/ISteamChartsService/GetMostPlayedGames/v1/`,
      { source: "Steam charts" },
    );
    return (data.response?.ranks ?? []).map(({ rank, appid }) => ({ rank, appid }));
  });
}
