import { Router } from "express";
import { z } from "zod";
import type { Repositories } from "../db/repositories.js";
import { createLimiter } from "../lib/rateLimit.js";
import { parse } from "../middleware.js";
import { recommend } from "../services/recommender.js";

const Answers = z.object({
  genres: z.array(z.string().max(40)).max(10),
  elements: z.array(z.string().max(40)).max(12),
  players: z.enum(["solo", "multiplayer", "either"]),
  pace: z.enum(["relaxed", "balanced", "intense", "any"]),
  maxPriceDollars: z.number().int().min(0).max(200).nullable(),
  likedGames: z.string().max(300),
});

const Message = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(2000),
});

const Body = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("guided"), answers: Answers }),
  z.object({
    mode: z.literal("chat"),
    messages: z
      .array(Message)
      .min(1)
      .max(20)
      .refine((messages) => messages[0]?.role === "user", "The conversation must start with a user message")
      .refine((messages) => messages.at(-1)?.role === "user", "The last message must be from the user"),
  }),
]);

export function advisorRoutes(repos: Repositories) {
  const router = Router();
  // Each request can call the Claude API, so cap how often one client can ask.
  const limiter = createLimiter(repos, "advisor", 10, 30);

  router.post("/advisor", limiter, async (req, res) => {
    res.json(await recommend(parse(Body, req.body)));
  });

  return router;
}
