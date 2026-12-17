import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from "express";
import { z } from "zod";
import { config } from "./config.js";
import type { Repositories, UserRow } from "./db/repositories.js";
import { HttpError, UpstreamError, badRequest, unauthorized } from "./lib/errors.js";
import { SESSION_COOKIE, hashToken } from "./services/auth.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: UserRow;
    }
  }
}

/** Resolves the session cookie to a user, if there is one. Never rejects the request. */
export function loadSession(repos: Repositories): RequestHandler {
  return async (req, _res, next) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    try {
      if (typeof token === "string" && token.length > 0) {
        req.user = await repos.sessions.user(hashToken(token));
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireUser(req: Request): UserRow {
  if (!req.user) throw unauthorized();
  return req.user;
}

export function setSessionCookie(res: Response, token: string) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.secureCookies,
    maxAge: config.sessionTtlMs,
    path: "/",
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: "lax", secure: config.secureCookies, path: "/" });
}

/**
 * CSRF defence for cookie-authenticated writes. SameSite=Lax already blocks most
 * cross-site POSTs; this also rejects any state-changing request whose Origin
 * header names a site other than this app. Same-host requests are always allowed,
 * so preview deployments on other URLs keep working.
 */
export function rejectCrossOriginWrites(): RequestHandler {
  const configured = new URL(config.publicUrl).origin;
  return (req, _res, next) => {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
    const origin = req.get("origin");
    if (!origin || origin === configured) return next();
    let originHost: string;
    try {
      originHost = new URL(origin).host;
    } catch {
      return next(new HttpError(403, "Cross-origin request rejected"));
    }
    if (originHost === req.get("host")) return next();
    next(new HttpError(403, "Cross-origin request rejected"));
  };
}

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue?.path.length ? `${issue.path.join(".")}: ` : "";
    throw badRequest(`${where}${issue?.message ?? "Invalid request"}`);
  }
  return result.data;
}

export const appIdParam = z.coerce
  .number({ error: "Invalid app id" })
  .int("Invalid app id")
  .positive("Invalid app id")
  .max(2 ** 31, "Invalid app id");

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next: NextFunction) => {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  if (error instanceof UpstreamError) {
    console.warn(`[upstream] ${error.message}`);
    res.status(502).json({ error: `Couldn't reach ${error.source}. Try again in a moment.` });
    return;
  }
  if (error && typeof error === "object" && "type" in error && error.type === "entity.parse.failed") {
    res.status(400).json({ error: "Malformed JSON body" });
    return;
  }
  console.error(error);
  res.status(500).json({ error: "Something went wrong" });
};
