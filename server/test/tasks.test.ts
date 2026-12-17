import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GameSummary, Price } from "../../shared/types.js";
import { openDatabase } from "../src/db/index.js";
import { createRepositories, type Repositories } from "../src/db/repositories.js";
import { createLimiter } from "../src/lib/rateLimit.js";

const SECRET = "test-cron-secret";
vi.mock("../src/config.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/config.js")>();
  return { config: { ...original.config, cronSecret: SECRET } };
});

const price = (finalCents: number): Price => ({
  currency: "USD",
  initialCents: 2000,
  finalCents,
  discountPercent: finalCents < 2000 ? 50 : 0,
  discountEndsAt: null,
});
const game = (appid: number, cents: number | null): GameSummary => ({
  appid,
  name: `Game ${appid}`,
  capsuleImage: "",
  headerImage: "",
  isFree: cents === null,
  price: cents === null ? null : price(cents),
  reviews: null,
  tags: [],
  releaseDate: null,
});

// Home-page games and live prices come from fakes instead of Steam and CheapShark.
vi.mock("../src/services/games.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/services/games.js")>()),
  getBestDeals: vi.fn(async () => [{ ...game(30, 1000), metascore: null, historicalLowCents: null }]),
  getMostPlayedGames: vi.fn(async () => [{ ...game(40, null), rank: 1, currentPlayers: 5 }]),
}));
vi.mock("../src/services/steam.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/services/steam.js")>()),
  getGameSummaries: vi.fn(async (appids: number[]) => appids.map((appid) => game(appid, appid === 40 ? null : 1500))),
  getCurrentPlayers: vi.fn(async (appid: number) => appid * 10),
}));

const { mapLimit, recordTrackedPrices, runScheduledTasks } = await import("../src/jobs/tasks.js");
const { createApp } = await import("../src/app.js");

let repos: Repositories;
beforeEach(async () => {
  repos = createRepositories(await openDatabase(":memory:"));
});

describe("scheduled tasks", () => {
  it("records prices for wishlisted, recently viewed and home-page games", async () => {
    const user = await repos.users.create("a@example.com", "hash", "A");
    await repos.wishlist.add(user.id, 10, null);
    await repos.prices.record(20, price(1999), Date.now() - 5 * 24 * 3_600_000); // viewed five days ago

    expect(await recordTrackedPrices(repos)).toBe(3); // 10, 20 and 30; game 40 is free
    for (const appid of [10, 20, 30]) {
      expect((await repos.prices.forApp(appid)).at(-1)?.finalCents).toBe(1500);
    }
    expect(await repos.prices.forApp(40)).toEqual([]);
  });

  it("reports each task separately", async () => {
    const report = await runScheduledTasks(repos);
    expect(Object.keys(report)).toEqual(["priceCheck", "prices", "players", "cleanup"]);
    expect(Object.values(report).some((result) => result.startsWith("failed"))).toBe(false);
  });

  it("limits concurrency and keeps result order", async () => {
    let running = 0;
    let peak = 0;
    const results = await mapLimit([5, 1, 3, 2, 4], 2, async (n) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, n));
      running--;
      return n * 2;
    });
    expect(results).toEqual([10, 2, 6, 4, 8]);
    expect(peak).toBe(2);
  });
});

describe("cron endpoint", () => {
  it("only runs with the right bearer token", async () => {
    const app = createApp(repos);
    await request(app).get("/api/cron/run").expect(401);
    await request(app).get("/api/cron/run").set("Authorization", "Bearer wrong").expect(401);
    const response = await request(app).get("/api/cron/run").set("Authorization", `Bearer ${SECRET}`).expect(200);
    expect(response.body).toHaveProperty("prices");
  });
});

describe("database-backed rate limiting", () => {
  it("shares counts between separate app instances", async () => {
    // Two apps on one database stand in for two serverless instances.
    const makeApp = () => {
      const app = express();
      app.get("/", createLimiter(repos, "test", 1, 2), (_req, res) => res.send("ok"));
      return app;
    };
    await request(makeApp()).get("/").expect(200);
    await request(makeApp()).get("/").expect(200);
    const blocked = await request(makeApp()).get("/").expect(429);
    expect(blocked.body.error).toMatch(/Too many requests/);
  });
});
