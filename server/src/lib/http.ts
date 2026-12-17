import { UpstreamError } from "./errors.js";

const USER_AGENT = "SteamScout/1.0 (+https://github.com/steam-scout)";

interface RequestOptions {
  source: string;
  timeoutMs?: number;
  retries?: number;
  headers?: Record<string, string>;
  init?: Omit<RequestInit, "headers" | "signal">;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isRetryable(status: number) {
  return status === 429 || status >= 500;
}

async function request(url: string, options: RequestOptions): Promise<Response> {
  const { source, timeoutMs = 10_000, retries = 1, headers = {}, init = {} } = options;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(400 * 2 ** (attempt - 1));
    try {
      const response = await fetch(url, {
        ...init,
        headers: { "User-Agent": USER_AGENT, Accept: "application/json", ...headers },
        signal: AbortSignal.timeout(timeoutMs),
        redirect: "follow",
      });
      if (response.ok) return response;
      lastError = new UpstreamError(source, `HTTP ${response.status}`, response.status);
      if (!isRetryable(response.status)) break;
    } catch (error) {
      lastError =
        error instanceof Error && error.name === "TimeoutError"
          ? new UpstreamError(source, `timed out after ${timeoutMs}ms`)
          : new UpstreamError(source, error instanceof Error ? error.message : String(error));
    }
  }
  throw lastError;
}

export async function getJson<T>(url: string, options: RequestOptions): Promise<T> {
  const response = await request(url, options);
  const text = await response.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new UpstreamError(options.source, "response was not JSON");
  }
}

export async function getText(url: string, options: RequestOptions): Promise<string> {
  const response = await request(url, { ...options, headers: { Accept: "text/html", ...options.headers } });
  return response.text();
}

export function buildUrl(base: string, params: Record<string, string | number | boolean | undefined>) {
  const url = new URL(base);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  return url.toString();
}

/**
 * Serializes calls so they start at least `intervalMs` apart. SteamSpy allows
 * roughly one request per second, so its client funnels everything through one.
 */
export function createRateLimiter(intervalMs: number) {
  let chain: Promise<unknown> = Promise.resolve();
  let lastStart = 0;

  return function schedule<T>(task: () => Promise<T>): Promise<T> {
    const run = chain.then(async () => {
      const wait = lastStart + intervalMs - Date.now();
      if (wait > 0) await sleep(wait);
      lastStart = Date.now();
      return task();
    });
    chain = run.catch(() => undefined);
    return run;
  };
}
