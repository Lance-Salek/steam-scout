import type { Price, ReviewStats } from "../../../shared/types";

const currencyFormatters = new Map<string, Intl.NumberFormat>();

export function formatCents(cents: number, currency = "USD"): string {
  let formatter = currencyFormatters.get(currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat("en-US", { style: "currency", currency });
    currencyFormatters.set(currency, formatter);
  }
  return formatter.format(cents / 100);
}

export function formatPrice(price: Price | null, isFree: boolean): string {
  if (isFree) return "Free";
  if (!price) return "Not available";
  return formatCents(price.finalCents, price.currency);
}

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const full = new Intl.NumberFormat("en-US");

export const formatCompact = (value: number) => compact.format(value);
export const formatNumber = (value: number) => full.format(value);

export function formatDate(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

export function formatRelative(unixMs: number, now = Date.now()): string {
  const seconds = Math.round((unixMs - now) / 1000);
  const rtf = new Intl.RelativeTimeFormat("en-US", { numeric: "auto" });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31_536_000],
    ["month", 2_592_000],
    ["week", 604_800],
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
  ];
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

export type Tone = "positive" | "mixed" | "negative" | "neutral";

/** Mirrors Steam's colour bands: 70%+ positive, 40-69% mixed, below 40% negative. */
export function reviewTone(reviews: ReviewStats | null): Tone {
  if (!reviews) return "neutral";
  if (reviews.percentPositive >= 70) return "positive";
  if (reviews.percentPositive >= 40) return "mixed";
  return "negative";
}

/** Metacritic's bands: 75+ green, 50-74 yellow, below 50 red. */
export function metacriticTone(score: number): Tone {
  if (score >= 75) return "positive";
  if (score >= 50) return "mixed";
  return "negative";
}

export const isOnSale = (price: Price | null) => price !== null && price.discountPercent > 0;
