import type {
  AppConfig,
  ChatMessage,
  GameDetail,
  GameSummary,
  GuidedAnswers,
  HomeResponse,
  PlayerHistory,
  PlayerRange,
  PriceHistory,
  RecommendResponse,
  ReviewConsensus,
  ReviewFilter,
  ReviewPage,
  ReviewSort,
  SearchResponse,
  User,
  WishlistItem,
} from "../../../shared/types";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method: init.method ?? "GET",
    credentials: "same-origin",
    headers: init.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });

  if (response.status === 204) return undefined as T;
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      data && typeof data === "object" && "error" in data && typeof data.error === "string"
        ? data.error
        : response.status >= 500
          ? "Steam Scout's server couldn't be reached. Please try again."
          : `Request failed (${response.status})`;
    throw new ApiError(response.status, message);
  }
  return data as T;
}

const query = (params: Record<string, string | undefined>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined) search.set(key, value);
  return search.toString();
};

export interface AlertRecord {
  id: number;
  appid: number;
  message: string;
  delivered: boolean;
  error: string | null;
  createdAt: number;
}

export const api = {
  config: () => request<AppConfig>("/config"),
  home: () => request<HomeResponse>("/home"),
  search: (q: string, includeExtras = false) =>
    request<SearchResponse>(`/search?${query({ q, extras: includeExtras ? "1" : undefined })}`),

  game: (appid: number) => request<GameDetail>(`/games/${appid}`),
  players: (appid: number, range: PlayerRange) => request<PlayerHistory>(`/games/${appid}/players?range=${range}`),
  prices: (appid: number) => request<PriceHistory>(`/games/${appid}/prices`),
  reviews: (appid: number, sort: ReviewSort, filter: ReviewFilter, cursor: string) =>
    request<ReviewPage>(`/games/${appid}/reviews?${query({ sort, filter, cursor })}`),
  /** Resolves to null when the game has too few reviews to summarize. */
  consensus: async (appid: number) => (await request<ReviewConsensus | undefined>(`/games/${appid}/consensus`)) ?? null,
  related: (appid: number) => request<GameSummary[]>(`/games/${appid}/related`),

  me: () => request<User | null>("/auth/me"),
  register: (body: { email: string; password: string; displayName: string }) =>
    request<User>("/auth/register", { method: "POST", body }),
  login: (body: { email: string; password: string }) => request<User>("/auth/login", { method: "POST", body }),
  logout: () => request<void>("/auth/logout", { method: "POST" }),
  updateProfile: (body: { displayName: string; notifyOnSale: boolean }) =>
    request<User>("/account", { method: "PATCH", body }),
  deleteAccount: () => request<void>("/account", { method: "DELETE" }),

  wishlist: () => request<WishlistItem[]>("/wishlist"),
  addToWishlist: (appid: number) => request<void>(`/wishlist/${appid}`, { method: "PUT" }),
  removeFromWishlist: (appid: number) => request<void>(`/wishlist/${appid}`, { method: "DELETE" }),

  unlinkDiscord: () => request<User>("/discord", { method: "DELETE" }),
  setWebhook: (url: string | null) => request<User>("/discord/webhook", { method: "PUT", body: { url } }),
  testDiscord: () => request<{ channel: "dm" | "webhook" }>("/discord/test", { method: "POST" }),
  alerts: () => request<AlertRecord[]>("/notifications"),

  advisorGuided: (answers: GuidedAnswers) =>
    request<RecommendResponse>("/advisor", { method: "POST", body: { mode: "guided", answers } }),
  advisorChat: (messages: ChatMessage[]) =>
    request<RecommendResponse>("/advisor", { method: "POST", body: { mode: "chat", messages } }),
};
