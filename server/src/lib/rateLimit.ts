import rateLimit, { type Options, type Store } from "express-rate-limit";
import type { Repositories } from "../db/repositories.js";

/**
 * Keeps rate-limit counters in the database instead of process memory. On a
 * serverless host every request can land on a different instance, so in-memory
 * counters would barely limit anything.
 */
class DatabaseStore implements Store {
  readonly localKeys = false;
  private windowMs = 60_000;

  constructor(
    private readonly repos: Repositories,
    readonly prefix: string,
  ) {}

  init(options: Options) {
    this.windowMs = options.windowMs;
  }

  async increment(key: string) {
    const { hits, resetAt } = await this.repos.rateLimits.hit(this.prefix + key, this.windowMs);
    return { totalHits: hits, resetTime: new Date(resetAt) };
  }

  async decrement(key: string) {
    await this.repos.rateLimits.undo(this.prefix + key);
  }

  async resetKey(key: string) {
    await this.repos.rateLimits.reset(this.prefix + key);
  }
}

export function createLimiter(repos: Repositories, name: string, windowMinutes: number, limit: number) {
  return rateLimit({
    windowMs: windowMinutes * 60_000,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many requests. Please wait a few minutes and try again." },
    store: new DatabaseStore(repos, `${name}:`),
    // If the database is briefly unreachable, let the request through rather than failing it.
    passOnStoreError: true,
  });
}
