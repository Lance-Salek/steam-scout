import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GameSummary, Price } from "../../shared/types.js";

// Pretend an API key is configured so the Claude path runs.
vi.mock("../src/config.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/config.js")>();
  return { config: { ...original.config, anthropic: { ...original.config.anthropic, enabled: true } } };
});

const generateStructured = vi.fn();
vi.mock("../src/services/ai.js", () => ({ generateStructured: (...args: unknown[]) => generateStructured(...args) }));

// A tiny fake Steam catalogue: title -> app, with types and prices.
const apps = [
  { id: 1, name: "Hollow Knight", type: 0, cents: 1499 },
  { id: 2, name: "Hollow Knight Soundtrack", type: 11, cents: 999 },
  { id: 3, name: "Expensive Epic", type: 0, cents: 6999 },
  { id: 4, name: "Celeste", type: 0, cents: 1999 },
];
const price = (cents: number): Price => ({
  currency: "USD",
  initialCents: cents,
  finalCents: cents,
  discountPercent: 0,
  discountEndsAt: null,
});
const summary = (app: (typeof apps)[number]): GameSummary => ({
  appid: app.id,
  name: app.name,
  capsuleImage: "",
  headerImage: "",
  isFree: false,
  price: price(app.cents),
  reviews: { label: "Very Positive", score: 8, percentPositive: 95, total: 1000 },
  tags: [],
  releaseDate: null,
});

vi.mock("../src/services/steam.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/services/steam.js")>()),
  searchStore: vi.fn(async (term: string) =>
    apps
      .filter((app) => app.name.toLowerCase().includes(term.toLowerCase()))
      .map((app) => ({ type: "app", id: app.id, name: app.name })),
  ),
  getStoreItems: vi.fn(async (ids: number[]) => {
    const found = apps.filter((app) => ids.includes(app.id));
    return new Map(found.map((app) => [app.id, { id: app.id, success: 1, name: app.name, type: app.type }]));
  }),
  getGameSummaries: vi.fn(async (ids: number[]) => apps.filter((app) => ids.includes(app.id)).map(summary)),
}));

const { recommend } = await import("../src/services/recommender.js");

beforeEach(() => generateStructured.mockReset());

describe("Claude advisor path", () => {
  it("resolves titles to real Steam games and keeps the model's reasons", async () => {
    generateStructured.mockResolvedValue({
      reply: "Here are some tough platformers.",
      recommendations: [
        { title: "Celeste", reason: "Precise platforming with a great story." },
        { title: "Hollow Knight", reason: "A deep metroidvania." },
        { title: "A Game That Does Not Exist", reason: "Made up." },
      ],
    });

    const result = await recommend({ mode: "chat", messages: [{ role: "user", content: "hard platformers" }] });

    expect(result.source).toBe("ai");
    expect(result.reply).toBe("Here are some tough platformers.");
    expect(result.recommendations.map((rec) => [rec.game.name, rec.reason])).toEqual([
      ["Celeste", "Precise platforming with a great story."],
      ["Hollow Knight", "A deep metroidvania."],
    ]);
  });

  it("prefers the exact title match over a soundtrack and drops non-games", async () => {
    generateStructured.mockResolvedValue({
      reply: "Try these.",
      recommendations: [
        { title: "Hollow Knight", reason: "Base game." },
        { title: "Hollow Knight Soundtrack", reason: "Should be dropped." },
      ],
    });
    const result = await recommend({ mode: "chat", messages: [{ role: "user", content: "metroidvania" }] });
    expect(result.recommendations.map((rec) => rec.game.appid)).toEqual([1]);
  });

  it("enforces the guided budget even if the model ignores it", async () => {
    generateStructured.mockResolvedValue({
      reply: "Picks.",
      recommendations: [
        { title: "Expensive Epic", reason: "Too pricey." },
        { title: "Celeste", reason: "Fits." },
      ],
    });
    const result = await recommend({
      mode: "guided",
      answers: {
        genres: ["Platformer"],
        elements: [],
        players: "solo",
        pace: "any",
        maxPriceDollars: 20,
        likedGames: "",
      },
    });
    expect(result.recommendations.map((rec) => rec.game.name)).toEqual(["Celeste"]);
    // The guided answers are sent to the model as a plain-language request.
    const request = generateStructured.mock.calls[0]![0] as { messages: { content: string }[] };
    expect(request.messages[0]!.content).toContain("My budget is under $20.");
  });
});
