import { HOUR, MINUTE, cache } from "../lib/cache.js";
import { buildUrl, getJson } from "../lib/http.js";

const BASE = "https://www.cheapshark.com/api/1.0";
const STEAM_STORE_ID = 1;

export interface CheapSharkDeal {
  title: string;
  gameID: string;
  steamAppID: string | null;
  salePrice: string;
  normalPrice: string;
  savings: string;
  metacriticScore: string;
  steamRatingPercent: string;
  steamRatingCount: string;
  dealRating: string;
}

interface CheapSharkGame {
  info: { title: string; steamAppID: string | null };
  cheapestPriceEver?: { price: string; date: number };
}

/** Current Steam discounts, best value first, according to CheapShark's deal rating. */
export async function getSteamDeals(): Promise<CheapSharkDeal[]> {
  return cache.wrap("cheapshark:deals", 20 * MINUTE, () => {
    const url = buildUrl(`${BASE}/deals`, {
      storeID: STEAM_STORE_ID,
      onSale: 1,
      sortBy: "Deal Rating",
      steamRating: 75,
      pageSize: 60,
    });
    return getJson<CheapSharkDeal[]>(url, { source: "CheapShark" });
  });
}

export interface HistoricalLow {
  cents: number;
  /** Unix milliseconds when CheapShark recorded the low. */
  t: number;
}

/** All-time lowest recorded price, keyed by CheapShark game id. */
export async function getHistoricalLows(gameIds: string[]): Promise<Map<string, HistoricalLow>> {
  const ids = [...new Set(gameIds)].slice(0, 25);
  if (ids.length === 0) return new Map();
  const key = `cheapshark:lows:${[...ids].sort().join(",")}`;
  return cache.wrap(key, 6 * HOUR, async () => {
    const data = await getJson<Record<string, CheapSharkGame>>(buildUrl(`${BASE}/games`, { ids: ids.join(",") }), {
      source: "CheapShark",
    });
    const lows = new Map<string, HistoricalLow>();
    for (const [id, game] of Object.entries(data)) {
      const price = Number(game.cheapestPriceEver?.price);
      const date = game.cheapestPriceEver?.date;
      if (Number.isFinite(price) && typeof date === "number")
        lows.set(id, { cents: Math.round(price * 100), t: date * 1000 });
    }
    return lows;
  });
}

/** The all-time low for a Steam app, or null if CheapShark doesn't list it. */
export async function getAllTimeLowForSteamApp(appid: number): Promise<HistoricalLow | null> {
  const gameId = await cache.wrap(`cheapshark:steam:${appid}`, 24 * HOUR, async () => {
    const matches = await getJson<{ gameID: string; steamAppID: string | null }[]>(
      buildUrl(`${BASE}/games`, { steamAppID: appid }),
      { source: "CheapShark" },
    );
    return matches.find((match) => match.steamAppID === String(appid))?.gameID ?? null;
  });
  if (!gameId) return null;
  return (await getHistoricalLows([gameId])).get(gameId) ?? null;
}
