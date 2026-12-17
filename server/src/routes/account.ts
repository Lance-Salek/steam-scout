import { Router } from "express";
import { z } from "zod";
import { config } from "../config.js";
import { type Repositories, toPublicUser } from "../db/repositories.js";
import { HttpError } from "../lib/errors.js";
import { createLimiter } from "../lib/rateLimit.js";
import { clearSessionCookie, parse, requireUser, setSessionCookie } from "../middleware.js";
import {
  burnPasswordCheck,
  createSessionToken,
  hashPassword,
  hashToken,
  SESSION_COOKIE,
  verifyPassword,
} from "../services/auth.js";

const Email = z.email("Enter a valid email address").trim().toLowerCase().max(254);
const Password = z.string().min(8, "Password must be at least 8 characters").max(200);
const DisplayName = z.string().trim().min(1, "Enter a display name").max(40);

const RegisterBody = z.object({ email: Email, password: Password, displayName: DisplayName });
const LoginBody = z.object({ email: Email, password: z.string().min(1).max(200) });
const ProfileBody = z.object({ displayName: DisplayName, notifyOnSale: z.boolean() });

export function accountRoutes(repos: Repositories) {
  const router = Router();
  const authLimiter = createLimiter(repos, "auth", 15, 20);

  const startSession = async (res: Parameters<typeof setSessionCookie>[0], userId: number) => {
    const { token, tokenHash } = createSessionToken();
    await repos.sessions.create(tokenHash, userId, config.sessionTtlMs);
    setSessionCookie(res, token);
  };

  router.post("/auth/register", authLimiter, async (req, res) => {
    const body = parse(RegisterBody, req.body);
    const taken = () => new HttpError(409, "An account with that email already exists");
    if (await repos.users.byEmail(body.email)) throw taken();
    const passwordHash = await hashPassword(body.password);
    const user = await repos.users.create(body.email, passwordHash, body.displayName).catch((error: unknown) => {
      // Two sign-ups with the same email at the same moment: the UNIQUE constraint catches the second.
      if (error instanceof Error && /UNIQUE/i.test(error.message)) throw taken();
      throw error;
    });
    await startSession(res, user.id);
    res.status(201).json(toPublicUser(user));
  });

  router.post("/auth/login", authLimiter, async (req, res) => {
    const body = parse(LoginBody, req.body);
    const user = await repos.users.byEmail(body.email);
    const valid = user
      ? await verifyPassword(body.password, user.password_hash)
      : await burnPasswordCheck(body.password);
    if (!user || !valid) throw new HttpError(401, "Email or password is incorrect");
    await startSession(res, user.id);
    res.json(toPublicUser(user));
  });

  router.post("/auth/logout", async (req, res) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof token === "string") await repos.sessions.delete(hashToken(token));
    clearSessionCookie(res);
    res.status(204).end();
  });

  router.get("/auth/me", (req, res) => {
    res.json(req.user ? toPublicUser(req.user) : null);
  });

  router.patch("/account", async (req, res) => {
    const user = requireUser(req);
    const body = parse(ProfileBody, req.body);
    await repos.users.updateProfile(user.id, body.displayName, body.notifyOnSale);
    res.json(toPublicUser((await repos.users.byId(user.id))!));
  });

  router.delete("/account", async (req, res) => {
    const user = requireUser(req);
    await repos.users.delete(user.id); // Also removes sessions, wishlist and alert history.
    clearSessionCookie(res);
    res.status(204).end();
  });

  return router;
}
