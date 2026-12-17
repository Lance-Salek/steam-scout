import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GameSummary, Price } from "../../shared/types.js";
import { createApp } from "../src/app.js";
import { openDatabase } from "../src/db/index.js";
import { createRepositories, type Repositories } from "../src/db/repositories.js";
import { runPriceCheck } from "../src/jobs/priceAlerts.js";

// Replace network calls with an in-memory catalogue the tests control.
const catalogue = new Map<number, GameSummary>();
vi.mock("../src/services/steam.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/services/steam.js")>()),
  getGameSummaries: vi.fn(async (appids: number[]) =>
    appids.flatMap((appid) => (catalogue.has(appid) ? [catalogue.get(appid)!] : [])),
  ),
}));

// CheapShark's all-time low, fixed for the price history tests.
vi.mock("../src/services/cheapshark.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/services/cheapshark.js")>()),
  getAllTimeLowForSteamApp: vi.fn(async () => ({ cents: 499, t: Date.UTC(2025, 5, 1) })),
}));

const delivered: unknown[] = [];
vi.mock("../src/services/notifier.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/services/notifier.js")>()),
  deliver: vi.fn(async (_repos: unknown, _user: unknown, message: unknown) => {
    delivered.push(message);
    return "webhook";
  }),
}));

function setGame(appid: number, price: Price | null) {
  catalogue.set(appid, {
    appid,
    name: `Game ${appid}`,
    capsuleImage: "",
    headerImage: "",
    isFree: false,
    price,
    reviews: null,
    tags: [],
    releaseDate: null,
  });
}

const onSale = (finalCents: number): Price => ({
  currency: "USD",
  initialCents: 2000,
  finalCents,
  discountPercent: Math.round((1 - finalCents / 2000) * 100),
  discountEndsAt: null,
});
const fullPrice: Price = {
  currency: "USD",
  initialCents: 2000,
  finalCents: 2000,
  discountPercent: 0,
  discountEndsAt: null,
};

let repos: Repositories;
let agent: ReturnType<typeof request.agent>;

beforeEach(async () => {
  catalogue.clear();
  delivered.length = 0;
  repos = createRepositories(await openDatabase(":memory:"));
  agent = request.agent(createApp(repos));
});

async function signUp() {
  const response = await agent
    .post("/api/auth/register")
    .send({ email: "player@example.com", password: "correct horse", displayName: "Player" });
  expect(response.status).toBe(201);
  return response.body as { id: number };
}

describe("accounts and wishlist", () => {
  it("requires a session for the wishlist", async () => {
    await agent.get("/api/wishlist").expect(401);
  });

  it("registers, signs out and signs back in", async () => {
    await signUp();
    expect((await agent.get("/api/auth/me")).body.displayName).toBe("Player");
    await agent.post("/api/auth/logout").expect(204);
    expect((await agent.get("/api/auth/me")).body).toBeNull();
    await agent.post("/api/auth/login").send({ email: "PLAYER@example.com", password: "wrong pass" }).expect(401);
    await agent.post("/api/auth/login").send({ email: "PLAYER@example.com", password: "correct horse" }).expect(200);
  });

  it("adds, lists and removes wishlist games", async () => {
    await signUp();
    setGame(10, fullPrice);
    await agent.put("/api/wishlist/10").expect(201);
    await agent.put("/api/wishlist/10").expect(204);
    await agent.put("/api/wishlist/999").expect(404);

    const list = await agent.get("/api/wishlist").expect(200);
    expect(list.body.map((item: { appid: number }) => item.appid)).toEqual([10]);

    await agent.delete("/api/wishlist/10").expect(204);
    expect((await agent.get("/api/wishlist")).body).toEqual([]);
  });

  it("rejects writes from other origins", async () => {
    await signUp();
    setGame(10, fullPrice);
    await agent.put("/api/wishlist/10").set("Origin", "https://evil.example").expect(403);
  });

  it("only stores Discord webhook URLs", async () => {
    await signUp();
    await agent.put("/api/discord/webhook").send({ url: "https://example.com/hook" }).expect(400);
    const ok = await agent.put("/api/discord/webhook").send({ url: "https://discord.com/api/webhooks/1/abc" });
    expect(ok.body.discord.webhookConfigured).toBe(true);
  });
});

describe("sale alerts", () => {
  it("alerts once per sale, again on a deeper discount, and resets after the sale", async () => {
    const user = await signUp();
    await agent.put("/api/discord/webhook").send({ url: "https://discord.com/api/webhooks/1/abc" });
    setGame(10, fullPrice);
    await agent.put("/api/wishlist/10").expect(201);

    await runPriceCheck(repos);
    expect(delivered).toHaveLength(0);

    setGame(10, onSale(1000));
    await runPriceCheck(repos);
    await runPriceCheck(repos);
    expect(delivered).toHaveLength(1);

    setGame(10, onSale(500));
    await runPriceCheck(repos);
    expect(delivered).toHaveLength(2);

    setGame(10, fullPrice);
    await runPriceCheck(repos);
    setGame(10, onSale(1000));
    await runPriceCheck(repos);
    expect(delivered).toHaveLength(3);

    expect(await repos.notifications.recent(user.id)).toHaveLength(3);
  });

  it("does not alert for a sale that was running when the game was added", async () => {
    await signUp();
    await agent.put("/api/discord/webhook").send({ url: "https://discord.com/api/webhooks/1/abc" });
    setGame(10, onSale(1000));
    await agent.put("/api/wishlist/10").expect(201);
    await runPriceCheck(repos);
    expect(delivered).toHaveLength(0);
  });

  it("holds alerts until the user has somewhere to receive them", async () => {
    await signUp();
    setGame(10, fullPrice);
    await agent.put("/api/wishlist/10").expect(201);
    setGame(10, onSale(1000));
    await runPriceCheck(repos);
    expect(delivered).toHaveLength(0);

    await agent.put("/api/discord/webhook").send({ url: "https://discord.com/api/webhooks/1/abc" });
    await runPriceCheck(repos);
    expect(delivered).toHaveLength(1);
  });
});

describe("price history", () => {
  const DAY = 24 * 60 * 60 * 1000;

  it("keeps the lowest price seen each day", async () => {
    const day = Date.UTC(2026, 10, 1);
    await repos.prices.record(10, fullPrice, day + 1000);
    await repos.prices.record(10, onSale(1000), day + 2000);
    await repos.prices.record(10, fullPrice, day + 3000);
    await repos.prices.record(10, fullPrice, day + DAY);
    expect(await repos.prices.forApp(10)).toEqual([
      { t: day, finalCents: 1000, initialCents: 2000, discountPercent: 50 },
      { t: day + DAY, finalCents: 2000, initialCents: 2000, discountPercent: 0 },
    ]);
  });

  it("records today's price when the history is requested", async () => {
    setGame(10, onSale(1500));
    const response = await agent.get("/api/games/10/prices").expect(200);
    expect(response.body.points).toHaveLength(1);
    expect(response.body.points[0].finalCents).toBe(1500);
    expect(response.body.current.finalCents).toBe(1500);
    expect(response.body.allTimeLow).toEqual({ cents: 499, t: Date.UTC(2025, 5, 1) });
    await agent.get("/api/games/999/prices").expect(404);
  });

  it("records the price of every wishlisted game during the price check", async () => {
    await signUp();
    setGame(10, fullPrice);
    await agent.put("/api/wishlist/10").expect(201);
    await runPriceCheck(repos);
    expect((await repos.prices.forApp(10)).map((point) => point.finalCents)).toEqual([2000]);
  });
});
