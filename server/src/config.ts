import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

/**
 * The server package's root folder. This file runs from src/ under tsx and from
 * dist/server/src/ once compiled, so walk up to the nearest package.json instead
 * of assuming a fixed depth. Inside a serverless bundle there may be none; the
 * folder is only used for local defaults there, so fall back to this file's folder.
 */
function findServerRoot(): string {
  const start = path.dirname(fileURLToPath(import.meta.url));
  let dir = start;
  while (!fs.existsSync(path.join(dir, "package.json"))) {
    const parent = path.dirname(dir);
    if (parent === dir) return start;
    dir = parent;
  }
  return dir;
}

const serverRoot = findServerRoot();

const optional = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value ? value : undefined));

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  // Hosting platforms set PORT in production. In development the Vite proxy expects
  // 4000, and PORT is often already set for the front-end dev server, so it's ignored.
  PORT: z.coerce.number().int().positive().optional(),
  API_PORT: z.coerce.number().int().positive().optional(),
  PUBLIC_URL: z.url().optional(),

  // A local SQLite file by default. Point it at a Turso database (libsql://...) to deploy.
  DATABASE_URL: optional,
  DATABASE_AUTH_TOKEN: optional,
  // The names Turso's Vercel integration sets, accepted as alternatives.
  TURSO_DATABASE_URL: optional,
  TURSO_AUTH_TOKEN: optional,

  // Set by Vercel itself on every deployment.
  VERCEL: optional,
  VERCEL_PROJECT_PRODUCTION_URL: optional,
  // Vercel sends this as a bearer token on scheduled (cron) requests.
  CRON_SECRET: optional,

  ANTHROPIC_API_KEY: optional,
  ANTHROPIC_MODEL: z.string().default("claude-opus-5-5"),

  DISCORD_CLIENT_ID: optional,
  DISCORD_CLIENT_SECRET: optional,
  DISCORD_BOT_TOKEN: optional,
  DISCORD_GUILD_ID: optional,

  PRICE_CHECK_INTERVAL_MINUTES: z.coerce.number().int().min(5).default(60),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).default(30),
});

const env = EnvSchema.parse(process.env);
const isVercel = Boolean(env.VERCEL);

const publicUrl = (
  env.PUBLIC_URL ??
  (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:5173")
).replace(/\/$/, "");

export const config = {
  env: env.NODE_ENV,
  isProduction: env.NODE_ENV === "production",
  isVercel,
  /** Cookies get the Secure flag whenever the site is served over HTTPS. */
  secureCookies: publicUrl.startsWith("https://"),
  port: env.API_PORT ?? (env.NODE_ENV === "production" ? env.PORT : undefined) ?? 4000,
  publicUrl,
  database: {
    url:
      env.DATABASE_URL ??
      env.TURSO_DATABASE_URL ??
      `file:${path.join(serverRoot, "data", "steam-scout.db").replaceAll("\\", "/")}`,
    authToken: env.DATABASE_AUTH_TOKEN ?? env.TURSO_AUTH_TOKEN,
  },
  clientDistPath: path.resolve(serverRoot, "..", "client", "dist"),
  cronSecret: env.CRON_SECRET,

  /** The store region every price is fetched for. CheapShark only reports USD, so this is fixed. */
  store: { countryCode: "US", currency: "USD", language: "english" },

  anthropic: {
    apiKey: env.ANTHROPIC_API_KEY,
    model: env.ANTHROPIC_MODEL,
    enabled: Boolean(env.ANTHROPIC_API_KEY),
  },

  discord: {
    clientId: env.DISCORD_CLIENT_ID,
    clientSecret: env.DISCORD_CLIENT_SECRET,
    botToken: env.DISCORD_BOT_TOKEN,
    guildId: env.DISCORD_GUILD_ID,
    oauthEnabled: Boolean(env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET),
    botEnabled: Boolean(env.DISCORD_BOT_TOKEN),
    redirectUri: `${publicUrl}/api/discord/callback`,
  },

  jobs: {
    priceCheckMs: env.PRICE_CHECK_INTERVAL_MINUTES * 60_000,
  },

  sessionTtlMs: env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000,
} as const;

export type Config = typeof config;
