import { describe, expect, it } from "vitest";
import type { GameSummary, Price, SearchResult, UserReview } from "../../shared/types.js";
import { evaluateSale, initialNotifiedCents } from "../src/jobs/priceAlerts.js";
import { TtlCache } from "../src/lib/cache.js";
import { decodeEntities, htmlToParagraphs, normalizeTitle, stripBbcode } from "../src/lib/text.js";
import { isDiscordWebhookUrl } from "../src/services/discord.js";
import { filterRange, parseAppIdQuery, rankSearchResults } from "../src/services/games.js";
import { extractTags, guidedTagQueries, qualityScore } from "../src/services/recommender.js";
import { keywordConsensus, verdictFor } from "../src/services/reviewConsensus.js";
import { itemKind, priceFromStoreItem } from "../src/services/steam.js";
import { interleave } from "../src/services/tagSearch.js";

const price = (finalCents: number, discountPercent: number): Price => ({
  currency: "USD",
  initialCents: 2000,
  finalCents,
  discountPercent,
  discountEndsAt: null,
});

describe("evaluateSale", () => {
  it("alerts on a new sale", () => {
    expect(evaluateSale(null, price(1000, 50))).toEqual({ notify: true, nextNotifiedCents: 1000 });
  });

  it("stays quiet for the same sale", () => {
    expect(evaluateSale(1000, price(1000, 50))).toEqual({ notify: false, nextNotifiedCents: 1000 });
  });

  it("alerts again when the sale price drops further", () => {
    expect(evaluateSale(1000, price(500, 75))).toEqual({ notify: true, nextNotifiedCents: 500 });
  });

  it("does not alert when a discount shrinks", () => {
    expect(evaluateSale(500, price(1000, 50))).toEqual({ notify: false, nextNotifiedCents: 500 });
  });

  it("resets once the sale ends so the next one alerts", () => {
    expect(evaluateSale(1000, price(2000, 0))).toEqual({ notify: false, nextNotifiedCents: null });
    expect(evaluateSale(1000, null)).toEqual({ notify: false, nextNotifiedCents: null });
  });

  it("marks a sale as already seen when the game is added during it", () => {
    expect(initialNotifiedCents(price(1000, 50))).toBe(1000);
    expect(initialNotifiedCents(price(2000, 0))).toBeNull();
  });
});

describe("search helpers", () => {
  it("reads app ids from numbers and store URLs", () => {
    expect(parseAppIdQuery("1145360")).toBe(1145360);
    expect(parseAppIdQuery("https://store.steampowered.com/app/620/Portal_2/")).toBe(620);
    expect(parseAppIdQuery("portal 2")).toBeNull();
    expect(parseAppIdQuery("0")).toBeNull();
  });

  const result = (appid: number, name: string, kind: SearchResult["kind"], reviews = 0): SearchResult => ({
    appid,
    name,
    kind,
    capsuleImage: "",
    headerImage: "",
    isFree: false,
    price: null,
    reviews: reviews ? { label: "", score: 8, percentPositive: 90, total: reviews } : null,
    tags: [],
    releaseDate: null,
    metascore: null,
  });

  it("puts the base game above its soundtrack", () => {
    const ranked = rankSearchResults("hades", [
      result(1, "Hades Original Soundtrack", "soundtrack"),
      result(2, "Hades", "game", 200_000),
    ]);
    expect(ranked.map((r) => r.appid)).toEqual([2, 1]);
  });

  it("prefers popular games when titles match equally", () => {
    const ranked = rankSearchResults("witcher", [
      result(1, "The Witcher Fan Game", "game", 10),
      result(2, "The Witcher 3", "game", 700_000),
    ]);
    expect(ranked[0]!.appid).toBe(2);
  });

  it("normalizes titles for comparison", () => {
    expect(normalizeTitle("DARK SOULS™ III")).toBe("dark souls iii");
    expect(normalizeTitle("Ratchet & Clank")).toBe("ratchet and clank");
  });
});

describe("Steam mapping", () => {
  it("maps store item types", () => {
    expect(itemKind(0)).toBe("game");
    expect(itemKind(4)).toBe("dlc");
    expect(itemKind(11)).toBe("soundtrack");
    expect(itemKind(undefined)).toBe("other");
  });

  it("reads prices and discount end dates from GetItems", () => {
    const parsed = priceFromStoreItem({
      id: 1,
      success: 1,
      best_purchase_option: {
        final_price_in_cents: "624",
        original_price_in_cents: "2499",
        discount_pct: 75,
        active_discounts: [{ discount_end_date: 1796148000 }],
      },
    });
    expect(parsed).toEqual({
      currency: "USD",
      initialCents: 2499,
      finalCents: 624,
      discountPercent: 75,
      discountEndsAt: 1796148000,
    });
    expect(priceFromStoreItem({ id: 2, success: 1 })).toBeNull();
  });
});

describe("text helpers", () => {
  it("decodes HTML entities", () => {
    expect(decodeEntities("Tom &amp; Jerry &#8212; &quot;hi&quot; &#x2122;")).toBe('Tom & Jerry — "hi" ™');
  });

  it("strips review BBCode", () => {
    expect(
      stripBbcode("[h1]Verdict[/h1]\n[b]Great[/b] game, [url=https://x.y]see here[/url] [spoiler]ending[/spoiler]"),
    ).toBe("Verdict\nGreat game, see here ending");
    expect(stripBbcode("[list][*]Fast[*]Fun[/list]")).toBe("• Fast• Fun");
  });

  it("turns store HTML into plain paragraphs", () => {
    const html = `<h2 class="bb_tag">About</h2><p>First <strong>line</strong>.<br>Second line.</p><ul><li>One</li><li>Two</li></ul><script>alert(1)</script>`;
    expect(htmlToParagraphs(html)).toEqual(["About", "First line.\nSecond line.", "• One", "• Two"]);
    // Steam often puts a heading straight after inline text with no wrapping paragraph.
    expect(
      htmlToParagraphs(`of <strong>Pyre</strong>.<h2 class="bb_tag" >BATTLE OUT OF HELL</h2>As the Prince`),
    ).toEqual(["of Pyre.", "BATTLE OUT OF HELL", "As the Prince"]);
  });
});

describe("review consensus fallback", () => {
  const review = (votedUp: boolean, text: string): UserReview => ({
    id: Math.random().toString(),
    authorName: "",
    authorAvatar: null,
    authorProfileUrl: null,
    authorReviewCount: 1,
    playtimeHours: 10,
    playtimeAtReviewHours: 10,
    votedUp,
    text,
    createdAt: 0,
    helpfulVotes: 0,
    funnyVotes: 0,
    earlyAccess: false,
    steamDeck: false,
  });

  it("describes the overall rating", () => {
    expect(verdictFor({ label: "", score: 9, percentPositive: 97, total: 1000 })).toMatch(/overwhelmingly/);
    expect(verdictFor({ label: "", score: 5, percentPositive: 55, total: 1000 })).toMatch(/split/);
  });

  it("separates praised aspects from complaints", () => {
    const reviews = [
      ...Array.from({ length: 5 }, () => review(true, "The combat is incredible and the soundtrack slaps")),
      ...Array.from({ length: 5 }, () => review(false, "Constant crashes and bugs, terrible performance")),
    ];
    const result = keywordConsensus(1, { label: "", score: 6, percentPositive: 75, total: 500 }, reviews);
    expect(result.pros).toContain("Combat");
    expect(result.pros).toContain("Music and sound");
    expect(result.cons).toContain("Bugs and crashes");
    expect(result.cons).toContain("Performance");
  });
});

describe("advisor tag matching", () => {
  const known = ["Roguelike", "Roguelike Deckbuilder", "Farming", "Farming Sim", "Co-op", "Cozy", "Horror", "RPG"];

  it("finds tags and synonyms in free text", () => {
    expect(extractTags("a scary game", known)).toEqual(["Horror"]);
    expect(extractTags("cozy farming with coop", known)).toEqual(
      expect.arrayContaining(["Cozy", "Farming Sim", "Co-op"]),
    );
  });

  it("prefers the longer tag over one it contains", () => {
    expect(extractTags("any good roguelike deckbuilder?", known)).toEqual(["Roguelike Deckbuilder"]);
  });

  it("builds one query per genre with low-priority tags last", () => {
    const queries = guidedTagQueries({
      genres: ["RPG", "Strategy"],
      elements: ["Open World"],
      players: "solo",
      pace: "any",
      maxPriceDollars: null,
      likedGames: "",
    });
    expect(queries).toEqual([
      ["RPG", "Open World", "Singleplayer"],
      ["Strategy", "Open World", "Singleplayer"],
    ]);
  });

  it("ranks by rating weighted by volume", () => {
    const game = (percentPositive: number, total: number) =>
      ({ reviews: { label: "", score: 8, percentPositive, total } }) as GameSummary;
    expect(qualityScore(game(98, 500_000))).toBeGreaterThan(qualityScore(game(100, 60)));
    expect(qualityScore(game(100, 12))).toBe(0);
  });

  it("interleaves result lists without duplicates", () => {
    expect(interleave([[1, 2, 3], [4, 2], [5]])).toEqual([1, 4, 5, 2, 3]);
  });
});

describe("misc", () => {
  it("only accepts Discord webhook URLs", () => {
    expect(isDiscordWebhookUrl("https://discord.com/api/webhooks/123/abc_DEF-1")).toBe(true);
    expect(isDiscordWebhookUrl("https://canary.discord.com/api/webhooks/123/abc")).toBe(true);
    expect(isDiscordWebhookUrl("https://discord.com.evil.io/api/webhooks/123/abc")).toBe(false);
    expect(isDiscordWebhookUrl("http://discord.com/api/webhooks/123/abc")).toBe(false);
  });

  it("filters player history by range", () => {
    const now = 10 * 24 * 3_600_000;
    const points = [0, 5, 9].map((day) => ({ t: day * 24 * 3_600_000, players: day }));
    expect(filterRange(points, "48h", now).map((p) => p.players)).toEqual([9]);
    expect(filterRange(points, "7d", now).map((p) => p.players)).toEqual([5, 9]);
    expect(filterRange(points, "all", now)).toHaveLength(3);
  });

  it("caches values and shares in-flight loads", async () => {
    const cache = new TtlCache(2);
    let calls = 0;
    const load = async () => {
      calls++;
      return "value";
    };
    const [a, b] = await Promise.all([cache.wrap("k", 1000, load), cache.wrap("k", 1000, load)]);
    expect([a, b, calls]).toEqual(["value", "value", 1]);

    cache.set("x", 1, 1000);
    cache.set("y", 2, 1000);
    expect(cache.get("k")).toBeUndefined(); // evicted as least recently used
  });
});
