// Discord account linking (OAuth2) and message delivery (bot DM or incoming webhook).

import type { GameSummary, Price } from "../../../shared/types.js";
import { config } from "../config.js";
import { UpstreamError } from "../lib/errors.js";

const API = "https://discord.com/api/v10";
const BRAND_COLOR = 0x3d8bfd;

export interface DiscordMessage {
  content?: string;
  embeds?: Record<string, unknown>[];
}

async function discordFetch<T>(path: string, init: RequestInit & { auth?: string }): Promise<T> {
  const { auth, ...rest } = init;
  const response = await fetch(path.startsWith("http") ? path : `${API}${path}`, {
    ...rest,
    headers: {
      "Content-Type": "application/json",
      ...(auth ? { Authorization: auth } : {}),
      ...rest.headers,
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new UpstreamError("Discord", `HTTP ${response.status} ${body.slice(0, 200)}`, response.status);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

// ---------------------------------------------------------------------------
// OAuth2
// ---------------------------------------------------------------------------

export function oauthScopes(): string[] {
  // guilds.join lets the bot add the user to its server, which Discord requires
  // before a bot may open a DM with them.
  return config.discord.guildId && config.discord.botToken ? ["identify", "guilds.join"] : ["identify"];
}

export function buildAuthorizeUrl(state: string): string {
  const url = new URL("https://discord.com/oauth2/authorize");
  url.searchParams.set("client_id", config.discord.clientId ?? "");
  url.searchParams.set("redirect_uri", config.discord.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", oauthScopes().join(" "));
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "none");
  return url.toString();
}

export async function exchangeCode(code: string): Promise<string> {
  const response = await fetch(`${API}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: config.discord.clientId ?? "",
      client_secret: config.discord.clientSecret ?? "",
      grant_type: "authorization_code",
      code,
      redirect_uri: config.discord.redirectUri,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok)
    throw new UpstreamError("Discord", `token exchange failed (HTTP ${response.status})`, response.status);
  const data = (await response.json()) as { access_token: string };
  return data.access_token;
}

export interface DiscordUser {
  id: string;
  username: string;
  global_name: string | null;
}

export const fetchDiscordUser = (accessToken: string) =>
  discordFetch<DiscordUser>("/users/@me", { auth: `Bearer ${accessToken}` });

/** Adds the user to the configured server. Discord returns 204 if they are already a member. */
export async function joinGuild(discordUserId: string, accessToken: string): Promise<void> {
  if (!config.discord.guildId || !config.discord.botToken) return;
  await discordFetch(`/guilds/${config.discord.guildId}/members/${discordUserId}`, {
    method: "PUT",
    auth: `Bot ${config.discord.botToken}`,
    body: JSON.stringify({ access_token: accessToken }),
  });
}

// ---------------------------------------------------------------------------
// Delivery
// ---------------------------------------------------------------------------

const WEBHOOK_PATTERN = /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;

/** Only Discord's own webhook URLs are accepted, so the server never posts to arbitrary hosts. */
export function isDiscordWebhookUrl(url: string): boolean {
  return WEBHOOK_PATTERN.test(url.trim());
}

export async function openDmChannel(discordUserId: string): Promise<string> {
  const channel = await discordFetch<{ id: string }>("/users/@me/channels", {
    method: "POST",
    auth: `Bot ${config.discord.botToken}`,
    body: JSON.stringify({ recipient_id: discordUserId }),
  });
  return channel.id;
}

export async function sendChannelMessage(channelId: string, message: DiscordMessage): Promise<void> {
  await discordFetch(`/channels/${channelId}/messages`, {
    method: "POST",
    auth: `Bot ${config.discord.botToken}`,
    body: JSON.stringify(message),
  });
}

export async function sendWebhookMessage(webhookUrl: string, message: DiscordMessage): Promise<void> {
  if (!isDiscordWebhookUrl(webhookUrl)) throw new Error("Not a Discord webhook URL");
  await discordFetch(`${webhookUrl}?wait=true`, {
    method: "POST",
    body: JSON.stringify({ username: "Steam Scout", ...message }),
  });
}

// ---------------------------------------------------------------------------
// Message builders
// ---------------------------------------------------------------------------

export function formatCents(cents: number, currency = "USD"): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
}

export function buildSaleMessage(game: GameSummary, price: Price): DiscordMessage {
  const fields = [
    {
      name: "Price",
      value: `~~${formatCents(price.initialCents, price.currency)}~~ **${formatCents(price.finalCents, price.currency)}**`,
      inline: true,
    },
    { name: "Discount", value: `${price.discountPercent}% off`, inline: true },
  ];
  if (price.discountEndsAt) {
    // Discord renders <t:unix:R> as a live relative time in the reader's locale.
    fields.push({ name: "Sale ends", value: `<t:${price.discountEndsAt}:R>`, inline: true });
  }
  if (game.reviews) {
    fields.push({
      name: "Steam reviews",
      value: `${game.reviews.label} (${game.reviews.percentPositive}%)`,
      inline: true,
    });
  }

  return {
    embeds: [
      {
        title: `${game.name} is on sale`,
        url: `${config.publicUrl}/app/${game.appid}`,
        description: `A game on your wishlist just dropped to ${formatCents(price.finalCents, price.currency)}. [Open on Steam](https://store.steampowered.com/app/${game.appid}/)`,
        color: BRAND_COLOR,
        fields,
        image: { url: game.headerImage },
        footer: { text: "Steam Scout wishlist alert" },
        timestamp: new Date().toISOString(),
      },
    ],
  };
}

export function buildTestMessage(displayName: string): DiscordMessage {
  return {
    embeds: [
      {
        title: "Discord alerts are working",
        description: `Hi ${displayName}, this is a test from Steam Scout. You'll get a message here when a game on your wishlist goes on sale.`,
        color: BRAND_COLOR,
        url: `${config.publicUrl}/wishlist`,
        footer: { text: "Steam Scout" },
        timestamp: new Date().toISOString(),
      },
    ],
  };
}
