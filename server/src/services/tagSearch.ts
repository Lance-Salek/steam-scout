import { getTagNames, searchByTags } from "./steam.js";

const ENOUGH_RESULTS = 8;

export interface TagSearchResult {
  appids: number[];
  /** The tags the final query actually used, after any were dropped. */
  usedTags: string[];
}

/**
 * Searches for games carrying all of `tags` (ordered most to least important).
 * Steam ANDs tag filters, so when a combination is too narrow the last tag is
 * dropped and the search retried until enough games come back.
 */
export async function searchTagsRelaxed(
  tags: string[],
  maxPriceDollars: number | null = null,
): Promise<TagSearchResult> {
  const idByName = new Map([...(await getTagNames())].map(([id, name]) => [name.toLowerCase(), id]));
  let used = [...new Set(tags)].filter((tag) => idByName.has(tag.toLowerCase()));

  let best: TagSearchResult = { appids: [], usedTags: [] };
  while (used.length > 0) {
    const appids = await searchByTags(
      used.map((tag) => idByName.get(tag.toLowerCase())!),
      { maxPriceDollars },
    );
    if (appids.length > best.appids.length) best = { appids, usedTags: used };
    if (appids.length >= ENOUGH_RESULTS) return { appids, usedTags: used };
    used = used.slice(0, -1);
  }
  return best;
}

/** Round-robin merge that keeps each list's order and drops duplicates. */
export function interleave<T>(lists: T[][]): T[] {
  const seen = new Set<T>();
  const out: T[] = [];
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let i = 0; i < longest; i++) {
    for (const list of lists) {
      const value = list[i];
      if (value !== undefined && !seen.has(value)) {
        seen.add(value);
        out.push(value);
      }
    }
  }
  return out;
}
