// Response shapes shared by the API server and the React client.
// Prices are always integer cents so the client never does float math on money.

export interface Price {
  currency: string;
  initialCents: number;
  finalCents: number;
  discountPercent: number;
  /** Unix seconds. Present when Steam publishes an end date for the discount. */
  discountEndsAt: number | null;
}

export interface ReviewStats {
  /** Steam's label, e.g. "Very Positive". */
  label: string;
  /** Steam's 0-9 review score bucket. */
  score: number;
  percentPositive: number;
  total: number;
}

/** Compact game record used by cards, lists and search results. */
export interface GameSummary {
  appid: number;
  name: string;
  capsuleImage: string;
  headerImage: string;
  isFree: boolean;
  price: Price | null;
  reviews: ReviewStats | null;
  tags: string[];
  releaseDate: number | null;
}

export interface SearchResult extends GameSummary {
  metascore: number | null;
  kind: "game" | "dlc" | "demo" | "soundtrack" | "software" | "other";
}

export interface SearchResponse {
  query: string;
  results: SearchResult[];
}

export interface Metacritic {
  score: number;
  url: string | null;
}

export interface Screenshot {
  thumbnail: string;
  full: string;
}

export interface GameDetail extends GameSummary {
  shortDescription: string;
  /** The store page's "About this game" section as plain-text paragraphs. */
  about: string[];
  backgroundImage: string | null;
  developers: string[];
  publishers: string[];
  genres: string[];
  categories: string[];
  releaseDateText: string;
  comingSoon: boolean;
  platforms: { windows: boolean; mac: boolean; linux: boolean };
  metacritic: Metacritic | null;
  screenshots: Screenshot[];
  website: string | null;
  steamUrl: string;
  currentPlayers: number | null;
}

export interface PlayerPoint {
  /** Unix milliseconds. */
  t: number;
  players: number;
}

export type PlayerRange = "48h" | "7d" | "30d" | "1y" | "all";

export interface PlayerHistory {
  appid: number;
  range: PlayerRange;
  current: number | null;
  peak: number | null;
  points: PlayerPoint[];
  source: "steamcharts" | "local";
}

export interface PricePoint {
  /** Unix milliseconds (midnight UTC of the day recorded). */
  t: number;
  finalCents: number;
  initialCents: number;
  discountPercent: number;
}

export interface PriceHistory {
  appid: number;
  currency: string;
  isFree: boolean;
  current: Price | null;
  /** Daily prices recorded by Steam Scout, oldest first. */
  points: PricePoint[];
  /** Lowest price CheapShark has ever recorded for the game, across the stores it tracks. */
  allTimeLow: { cents: number; t: number } | null;
}

export interface UserReview {
  id: string;
  authorName: string;
  authorAvatar: string | null;
  authorProfileUrl: string | null;
  authorReviewCount: number;
  playtimeHours: number;
  playtimeAtReviewHours: number;
  votedUp: boolean;
  text: string;
  createdAt: number;
  helpfulVotes: number;
  funnyVotes: number;
  earlyAccess: boolean;
  steamDeck: boolean;
}

export type ReviewSort = "helpful" | "recent";
export type ReviewFilter = "all" | "positive" | "negative";

export interface ReviewPage {
  reviews: UserReview[];
  /** Pass back to load the next page; null when there are no more. */
  cursor: string | null;
}

export interface ReviewConsensus {
  appid: number;
  source: "ai" | "keywords";
  verdict: string;
  pros: string[];
  cons: string[];
  sampleSize: number;
  generatedAt: number;
}

export interface Deal extends GameSummary {
  metascore: number | null;
  /** Lowest price CheapShark has recorded for this game, in cents. */
  historicalLowCents: number | null;
}

export interface HomeResponse {
  deals: Deal[];
  mostPlayed: (GameSummary & { currentPlayers: number | null; rank: number })[];
}

export interface User {
  id: number;
  email: string;
  displayName: string;
  discord: {
    linked: boolean;
    username: string | null;
    webhookConfigured: boolean;
  };
  notifyOnSale: boolean;
}

export interface WishlistItem {
  appid: number;
  addedAt: number;
  game: GameSummary | null;
}

export interface AppConfig {
  aiEnabled: boolean;
  discordOAuthEnabled: boolean;
  discordBotEnabled: boolean;
}

export interface GuidedAnswers {
  genres: string[];
  elements: string[];
  players: "solo" | "multiplayer" | "either";
  pace: "relaxed" | "balanced" | "intense" | "any";
  maxPriceDollars: number | null;
  likedGames: string;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface Recommendation {
  game: GameSummary;
  reason: string;
}

export interface RecommendResponse {
  reply: string;
  recommendations: Recommendation[];
  source: "ai" | "tags";
}
