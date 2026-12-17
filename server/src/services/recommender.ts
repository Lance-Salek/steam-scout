// Game advisor. With an Anthropic key, Claude reads the user's preferences and
// names games; every title is then looked up on Steam so only real, linkable store
// pages come back. Without a key (or if the call fails) the picks come from Steam's
// own store search, filtered by the matching user tags.

import { z } from "zod";
import type {
  ChatMessage,
  GameSummary,
  GuidedAnswers,
  Recommendation,
  RecommendResponse,
} from "../../../shared/types.js";
import { describeAnswers } from "../../../shared/advisorOptions.js";
import { config } from "../config.js";
import { normalizeTitle } from "../lib/text.js";
import { generateStructured } from "./ai.js";
import { getGameSummaries, getStoreItems, getTagNames, itemKind, searchStore } from "./steam.js";
import { interleave, searchTagsRelaxed } from "./tagSearch.js";

const MAX_RESULTS = 8;

export type RecommendInput = { mode: "guided"; answers: GuidedAnswers } | { mode: "chat"; messages: ChatMessage[] };

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function withinBudget(game: GameSummary, maxPriceDollars: number | null): boolean {
  if (maxPriceDollars === null) return true;
  if (game.isFree) return true;
  if (maxPriceDollars === 0) return false;
  return game.price !== null && game.price.finalCents <= maxPriceDollars * 100;
}

// ---------------------------------------------------------------------------
// Claude path
// ---------------------------------------------------------------------------

const AdvisorSchema = z.object({
  reply: z.string().describe("One to three conversational sentences introducing the picks or asking a follow-up."),
  recommendations: z
    .array(
      z.object({
        title: z.string().describe("The game's exact title as listed on the Steam store."),
        reason: z.string().describe("One sentence on why it fits this user's stated preferences."),
      }),
    )
    .describe("Six to eight games, best fit first. Empty if the user is not asking for games."),
});

const SYSTEM_PROMPT = `You are the game advisor on Steam Scout, a site for browsing Steam games and deals.

Recommend PC games that are sold on Steam. Prefer well-reviewed games, mix well-known picks with a couple of lesser-known ones, and do not recommend games the user says they have already played. Give each pick a reason tied to what the user said, not a generic blurb.

Use the exact Steam store title so the game can be looked up. Do not invent games.

Respect stated budgets and multiplayer preferences. If the request is too vague to act on, still offer a varied set of picks and ask one short follow-up question in the reply. If the user asks about something other than games, say briefly that you can only help find games and return no recommendations.`;

async function resolveTitle(title: string): Promise<number | null> {
  const hits = await searchStore(title).catch(() => []);
  if (hits.length === 0) return null;
  const wanted = normalizeTitle(title);
  const exact = hits.find((hit) => normalizeTitle(hit.name) === wanted);
  return (exact ?? hits[0])!.id;
}

async function recommendWithClaude(input: RecommendInput): Promise<RecommendResponse> {
  const messages =
    input.mode === "guided"
      ? [{ role: "user" as const, content: `Recommend some games for me.\n\n${describeAnswers(input.answers)}` }]
      : input.messages.map((message) => ({ role: message.role, content: message.content }));

  const result = await generateStructured({ schema: AdvisorSchema, system: SYSTEM_PROMPT, messages, effort: "medium" });

  const picks = result.recommendations.slice(0, MAX_RESULTS + 2);
  const appids = await Promise.all(picks.map((pick) => resolveTitle(pick.title)));
  const items = await getStoreItems(appids.filter((id): id is number => id !== null));
  const summaries = new Map((await getGameSummaries([...items.keys()])).map((game) => [game.appid, game]));

  const maxPrice = input.mode === "guided" ? input.answers.maxPriceDollars : null;
  const seen = new Set<number>();
  const recommendations: Recommendation[] = [];
  picks.forEach((pick, index) => {
    const appid = appids[index];
    if (appid == null || seen.has(appid)) return;
    const game = summaries.get(appid);
    if (!game || itemKind(items.get(appid)?.type) !== "game" || !withinBudget(game, maxPrice)) return;
    seen.add(appid);
    recommendations.push({ game, reason: pick.reason });
  });

  return { reply: result.reply, recommendations: recommendations.slice(0, MAX_RESULTS), source: "ai" };
}

// ---------------------------------------------------------------------------
// Tag-matching path
// ---------------------------------------------------------------------------

const SYNONYMS: Record<string, string> = {
  cozy: "Cozy",
  comfy: "Cozy",
  chill: "Relaxing",
  relaxing: "Relaxing",
  scary: "Horror",
  spooky: "Horror",
  farm: "Farming Sim",
  coop: "Co-op",
  "co-op": "Co-op",
  friends: "Co-op",
  fps: "FPS",
  soulslike: "Souls-like",
  "souls like": "Souls-like",
  "rogue-lite": "Roguelite",
  "deck builder": "Deckbuilding",
  deckbuilder: "Deckbuilding",
  cards: "Card Game",
  space: "Space",
  pirates: "Pirates",
  zombies: "Zombies",
  story: "Story Rich",
  "open-world": "Open World",
  tactics: "Tactical",
  "turn based": "Turn-Based",
  "turn-based": "Turn-Based",
  hard: "Difficult",
  challenging: "Difficult",
};

/** Niche tags that match common words, mapped to the tag most games actually use. */
const PREFERRED_TAG: Record<string, string> = {
  Farming: "Farming Sim",
  Zombie: "Zombies",
  Cute: "Cozy",
};

export function extractTags(text: string, knownTags: string[]): string[] {
  const lower = ` ${text.toLowerCase().replace(/[^a-z0-9+\- ]+/g, " ")} `;
  const found: string[] = [];
  const add = (raw: string) => {
    const tag = PREFERRED_TAG[raw] ?? raw;
    if (!found.includes(tag)) found.push(tag);
  };

  // Longest first, so "Roguelike Deckbuilder" is found and the plain "Roguelike" inside it is skipped.
  for (const tag of [...knownTags].sort((a, b) => b.length - a.length)) {
    const needle = tag.toLowerCase();
    if (needle.length < 3 || !lower.includes(` ${needle} `)) continue;
    if (found.some((longer) => longer.toLowerCase().includes(needle))) continue;
    add(tag);
  }
  for (const [phrase, tag] of Object.entries(SYNONYMS)) {
    if (!lower.includes(` ${phrase} `)) continue;
    if (found.some((matched) => matched.toLowerCase().includes(phrase))) continue;
    add(tag);
  }
  return found;
}

/** Builds the tag queries for guided answers: one per chosen genre, each ANDed with the gameplay picks. */
export function guidedTagQueries(answers: GuidedAnswers): string[][] {
  const extras: string[] = [];
  if (answers.players === "solo") extras.push("Singleplayer");
  if (answers.players === "multiplayer") extras.push("Multiplayer");
  if (answers.pace === "relaxed") extras.push("Relaxing");
  if (answers.pace === "intense") extras.push("Difficult");

  // Order matters: searchTagsRelaxed drops tags from the end, so the preferences
  // least likely to matter (solo, pace) go last and the genre goes first.
  const elements = answers.elements.slice(0, 3);
  const genres = answers.genres.slice(0, 3);
  if (genres.length === 0) return [[...elements, ...extras]];
  return genres.map((genre) => [genre, ...elements, ...extras]);
}

/**
 * Steam's relevance order for a pure tag search is noisy, so candidates are
 * re-ranked by rating weighted by review volume. A 98% game with 500k reviews
 * beats a 100% game with 12.
 */
export function qualityScore(game: GameSummary): number {
  if (!game.reviews || game.reviews.total < 50 || game.reviews.percentPositive < 70) return 0;
  return (game.reviews.percentPositive / 100) * Math.log10(game.reviews.total + 1);
}

async function recommendByTagQueries(queries: string[][], maxPrice: number | null): Promise<RecommendResponse> {
  const searches = await Promise.all(queries.map((tags) => searchTagsRelaxed(tags, maxPrice)));
  const usedTags = new Map<number, string[]>();
  searches.forEach((search) => search.appids.forEach((id) => usedTags.has(id) || usedTags.set(id, search.usedTags)));

  const candidates = interleave(searches.map((search) => search.appids)).slice(0, 60);
  const games = (await getGameSummaries(candidates)).filter((game) => withinBudget(game, maxPrice));
  const ordered = games
    .map((game, index) => ({ game, index, score: qualityScore(game) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.game);

  const recommendations: Recommendation[] = ordered.slice(0, MAX_RESULTS).map((game) => {
    return { game, reason: `Tagged ${(usedTags.get(game.appid) ?? []).join(", ")}` };
  });

  const allUsed = [...new Set(searches.flatMap((search) => search.usedTags))];
  const reply = recommendations.length
    ? `Popular, well-reviewed Steam games tagged ${allUsed.join(", ")}.`
    : "Nothing on Steam matched that combination. Try fewer picks or a higher budget.";
  return { reply, recommendations, source: "tags" };
}

async function recommendWithTags(input: RecommendInput): Promise<RecommendResponse> {
  if (input.mode === "guided") {
    const queries = guidedTagQueries(input.answers).filter((query) => query.length > 0);
    if (queries.length === 0) {
      return {
        reply: "Pick at least one genre or gameplay style and I'll find some games.",
        recommendations: [],
        source: "tags",
      };
    }
    return recommendByTagQueries(queries, input.answers.maxPriceDollars);
  }

  const lastUser = [...input.messages].reverse().find((message) => message.role === "user");
  const knownTags = [...(await getTagNames()).values()];
  const tags = extractTags(lastUser?.content ?? "", knownTags).slice(0, 4);
  if (tags.length === 0) {
    return {
      reply:
        'I couldn\'t pick out any genres or features from that. Try naming a few, like "open world RPG" or "cozy farming game with co-op".',
      recommendations: [],
      source: "tags",
    };
  }
  return recommendByTagQueries([tags], null);
}

export async function recommend(input: RecommendInput): Promise<RecommendResponse> {
  if (config.anthropic.enabled) {
    try {
      return await recommendWithClaude(input);
    } catch (error) {
      console.warn("[advisor] Claude request failed, using tag matching:", (error as Error).message);
    }
  }
  return recommendWithTags(input);
}
