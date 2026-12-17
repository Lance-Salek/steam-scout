import type { PlayerPoint } from "../../../shared/types.js";
import { MINUTE, cache } from "../lib/cache.js";
import { getJson } from "../lib/http.js";

/**
 * SteamCharts publishes the series behind its charts as JSON: monthly averages for
 * a game's whole history, then daily points for recent months and hourly points
 * for the last couple of weeks. Steam itself only exposes the live count.
 */
export async function getSteamChartsHistory(appid: number): Promise<PlayerPoint[]> {
  return cache.wrap(`steamcharts:${appid}`, 30 * MINUTE, async () => {
    try {
      const rows = await getJson<[number, number | null][]>(`https://steamcharts.com/app/${appid}/chart-data.json`, {
        source: "SteamCharts",
        retries: 0,
      });
      return rows
        .filter((row): row is [number, number] => typeof row[0] === "number" && typeof row[1] === "number")
        .map(([t, players]) => ({ t, players }));
    } catch {
      return [];
    }
  });
}
