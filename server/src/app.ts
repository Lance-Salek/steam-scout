import fs from "node:fs";
import path from "node:path";
import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import type { AppConfig } from "../../shared/types.js";
import { config } from "./config.js";
import type { Repositories } from "./db/repositories.js";
import { errorHandler, loadSession, rejectCrossOriginWrites } from "./middleware.js";
import { accountRoutes } from "./routes/account.js";
import { advisorRoutes } from "./routes/advisor.js";
import { cronRoutes } from "./routes/cron.js";
import { discordRoutes } from "./routes/discord.js";
import { gameRoutes } from "./routes/games.js";
import { wishlistRoutes } from "./routes/wishlist.js";

export function createApp(repos: Repositories) {
  const app = express();
  app.disable("x-powered-by");
  // Vercel's edge proxy sets X-Forwarded-For; locally only the Vite dev proxy sits in front.
  app.set("trust proxy", config.isVercel ? 1 : "loopback");

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          "img-src": ["'self'", "data:", "https://*.steamstatic.com", "https://*.akamaihd.net"],
          "style-src": ["'self'", "'unsafe-inline'"],
          // Only meaningful (and only safe) when the site itself is served over HTTPS.
          "upgrade-insecure-requests": config.secureCookies ? [] : null,
        },
      },
    }),
  );
  app.use(express.json({ limit: "50kb" }));
  app.use(cookieParser());
  app.use(loadSession(repos));

  const api = express.Router();
  api.use(rejectCrossOriginWrites());
  api.get("/config", (_req, res) => {
    const body: AppConfig = {
      aiEnabled: config.anthropic.enabled,
      discordOAuthEnabled: config.discord.oauthEnabled,
      discordBotEnabled: config.discord.botEnabled,
    };
    res.json(body);
  });
  api.use(gameRoutes(repos));
  api.use(accountRoutes(repos));
  api.use(wishlistRoutes(repos));
  api.use(discordRoutes(repos));
  api.use(advisorRoutes(repos));
  api.use(cronRoutes(repos));
  api.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });
  app.use("/api", api);

  // When self-hosted, the API server also serves the built React app. (On Vercel the
  // static files are served by Vercel's CDN and never reach this function.)
  const indexHtml = path.join(config.clientDistPath, "index.html");
  if (fs.existsSync(indexHtml)) {
    app.use(express.static(config.clientDistPath, { index: false, maxAge: "1h" }));
    app.get(/.*/, (_req, res) => res.sendFile(indexHtml));
  }

  app.use(errorHandler);
  return app;
}
