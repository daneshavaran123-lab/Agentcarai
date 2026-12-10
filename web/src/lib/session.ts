// امضا و بررسی کوکی ورود مدیر (بدون وابستگی به next/headers تا در proxy هم قابل استفاده باشد)

import crypto from "node:crypto";

export const SESSION_COOKIE = "admin_session";
const MAX_AGE_SEC = 7 * 24 * 3600;

function secret(): string {
  return process.env.SESSION_SECRET || `pw:${process.env.ADMIN_PASSWORD ?? ""}`;
}

function sign(payload: string): string {
  return crypto.createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function createSessionToken(): string {
  const payload = `admin.${Date.now() + MAX_AGE_SEC * 1000}`;
  return `${payload}.${sign(payload)}`;
}

export function verifySessionToken(token: string | undefined | null): boolean {
  if (!token || !process.env.ADMIN_PASSWORD) return false;
  const i = token.lastIndexOf(".");
  if (i < 0) return false;
  const payload = token.slice(0, i);
  const sig = token.slice(i + 1);
  const expected = sign(payload);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  const exp = Number(payload.split(".")[1]);
  return Number.isFinite(exp) && exp > Date.now();
}

export function checkPassword(input: string): boolean {
  const expected = process.env.ADMIN_PASSWORD ?? "";
  if (!expected) return false;
  const a = crypto.createHash("sha256").update(input).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

export const SESSION_MAX_AGE = MAX_AGE_SEC;
