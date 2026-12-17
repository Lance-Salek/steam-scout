import { Router } from "express";
import { z } from "zod";
import { config } from "../config.js";
import { type Repositories, toPublicUser } from "../db/repositories.js";
import { HttpError } from "../lib/errors.js";
import { createLimiter } from "../lib/rateLimit.js";
import { parse, requireUser } from "../middleware.js";
import { randomState, safeEqual } from "../services/auth.js";
import {
  buildAuthorizeUrl,
  buildTestMessage,
  exchangeCode,
  fetchDiscordUser,
  isDiscordWebhookUrl,
  joinGuild,
} from "../services/discord.js";
import { deliver, deliveryChannel } from "../services/notifier.js";

const STATE_COOKIE = "ss_discord_state";

const WebhookBody = z.object({
  url: z
    .string()
    .trim()
    .max(300)
    .nullable()
    .refine((url) => url === null || url === "" || isDiscordWebhookUrl(url), "That isn't a Discord webhook URL"),
});

const CallbackQuery = z.object({
  code: z.string().optional(),
  state: z.string().optional(),
  error: z.string().optional(),
});

export function discordRoutes(repos: Repositories) {
  const router = Router();
  const testLimiter = createLimiter(repos, "discord-test", 10, 5);
  const accountPage = (status: string) => `${config.publicUrl}/account?discord=${status}`;

  router.get("/discord/connect", (req, res) => {
    if (!req.user) return res.redirect(`${config.publicUrl}/account`);
    if (!config.discord.oauthEnabled) throw new HttpError(503, "Discord linking is not configured on this server");
    const state = randomState();
    res.cookie(STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: "lax",
      secure: config.secureCookies,
      maxAge: 10 * 60_000,
      path: "/api/discord",
    });
    res.redirect(buildAuthorizeUrl(state));
  });

  router.get("/discord/callback", async (req, res) => {
    const query = parse(CallbackQuery, req.query);
    const expected: unknown = req.cookies?.[STATE_COOKIE];
    res.clearCookie(STATE_COOKIE, { path: "/api/discord" });

    if (!req.user) return res.redirect(accountPage("signed-out"));
    if (query.error) return res.redirect(accountPage("cancelled"));
    if (!query.code || !query.state || typeof expected !== "string" || !safeEqual(query.state, expected)) {
      return res.redirect(accountPage("invalid-state"));
    }

    try {
      const accessToken = await exchangeCode(query.code);
      const discordUser = await fetchDiscordUser(accessToken);
      await repos.users.linkDiscord(req.user.id, discordUser.id, discordUser.global_name ?? discordUser.username);
      await joinGuild(discordUser.id, accessToken).catch((error) => {
        // Linking still succeeded; DMs fail later if the user shares no server with the bot.
        console.warn("[discord] could not add user to guild:", (error as Error).message);
      });
      res.redirect(accountPage("linked"));
    } catch (error) {
      console.warn("[discord] OAuth callback failed:", (error as Error).message);
      res.redirect(accountPage("error"));
    }
  });

  router.delete("/discord", async (req, res) => {
    const user = requireUser(req);
    await repos.users.unlinkDiscord(user.id);
    res.json(toPublicUser((await repos.users.byId(user.id))!));
  });

  router.put("/discord/webhook", async (req, res) => {
    const user = requireUser(req);
    const { url } = parse(WebhookBody, req.body);
    await repos.users.setWebhook(user.id, url ? url : null);
    res.json(toPublicUser((await repos.users.byId(user.id))!));
  });

  router.post("/discord/test", testLimiter, async (req, res) => {
    const user = requireUser(req);
    if (!deliveryChannel(user)) {
      throw new HttpError(400, "Link your Discord account or add a webhook first");
    }
    try {
      const channel = await deliver(repos, user, buildTestMessage(user.display_name));
      res.json({ channel });
    } catch (error) {
      throw new HttpError(502, `Discord rejected the message: ${(error as Error).message}`);
    }
  });

  router.get("/notifications", async (req, res) => {
    const user = requireUser(req);
    res.json(
      (await repos.notifications.recent(user.id)).map((row) => ({
        id: row.id,
        appid: row.appid,
        message: row.message,
        delivered: row.delivered === 1,
        error: row.error,
        createdAt: row.created_at,
      })),
    );
  });

  return router;
}
