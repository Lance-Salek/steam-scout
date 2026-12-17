import { config } from "../config.js";
import type { Repositories, UserRow } from "../db/repositories.js";
import { type DiscordMessage, openDmChannel, sendChannelMessage, sendWebhookMessage } from "./discord.js";

export type DeliveryChannel = "dm" | "webhook";

/** Where a user's alerts go: a bot DM if their account is linked, otherwise their webhook. */
export function deliveryChannel(user: UserRow): DeliveryChannel | null {
  if (user.discord_user_id && config.discord.botEnabled) return "dm";
  if (user.discord_webhook_url) return "webhook";
  return null;
}

export async function deliver(repos: Repositories, user: UserRow, message: DiscordMessage): Promise<DeliveryChannel> {
  const channel = deliveryChannel(user);
  if (channel === "dm") {
    let channelId = user.discord_dm_channel_id;
    if (!channelId) {
      channelId = await openDmChannel(user.discord_user_id!);
      await repos.users.setDmChannel(user.id, channelId);
    }
    await sendChannelMessage(channelId, message);
    return "dm";
  }
  if (channel === "webhook") {
    await sendWebhookMessage(user.discord_webhook_url!, message);
    return "webhook";
  }
  throw new Error("No Discord delivery method is set up for this account");
}
