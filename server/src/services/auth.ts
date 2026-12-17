import crypto from "node:crypto";
import bcrypt from "bcryptjs";

const BCRYPT_ROUNDS = 12;

export const SESSION_COOKIE = "ss_session";

export const hashPassword = (password: string) => bcrypt.hash(password, BCRYPT_ROUNDS);
export const verifyPassword = (password: string, hash: string) => bcrypt.compare(password, hash);

/**
 * A precomputed hash to compare against when an email is unknown, so a failed
 * login takes the same time whether or not the account exists.
 */
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", BCRYPT_ROUNDS);
export const burnPasswordCheck = (password: string) => bcrypt.compare(password, DUMMY_HASH);

/** The raw token lives only in the user's cookie; the database stores its SHA-256. */
export function createSessionToken(): { token: string; tokenHash: string } {
  const token = crypto.randomBytes(32).toString("base64url");
  return { token, tokenHash: hashToken(token) };
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function randomState(): string {
  return crypto.randomBytes(24).toString("base64url");
}

/** Constant-time string comparison for OAuth state values. */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}
