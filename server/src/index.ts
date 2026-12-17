// Entry point for running the server as a long-lived process: local development
// and self-hosting. Vercel uses serverless.ts instead.

import { createApp } from "./app.js";
import { config } from "./config.js";
import { openDatabase } from "./db/index.js";
import { createRepositories } from "./db/repositories.js";
import { startScheduler } from "./jobs/scheduler.js";
import { getBestDeals, getMostPlayedGames } from "./services/games.js";

const db = await openDatabase(config.database.url, config.database.authToken);
const repos = createRepositories(db);
const app = createApp(repos);

const server = app.listen(config.port, () => {
  console.log(`Steam Scout API listening on http://localhost:${config.port}`);
  console.log(
    `AI features: ${config.anthropic.enabled ? `on (${config.anthropic.model})` : "off, set ANTHROPIC_API_KEY to enable"}`,
  );
  console.log(
    `Discord: OAuth ${config.discord.oauthEnabled ? "on" : "off"}, bot DMs ${config.discord.botEnabled ? "on" : "off"}`,
  );
});

const stopScheduler = startScheduler(repos);

// The home page fans out to several APIs; load it once so the first visitor isn't the one waiting.
Promise.allSettled([getBestDeals(), getMostPlayedGames()]).then(() => console.log("Home page data cached"));

function shutdown(signal: string) {
  console.log(`${signal} received, shutting down`);
  stopScheduler();
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
