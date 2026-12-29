import "server-only";
import { env } from "@/lib/env";

// ---------------------------------------------------------------------------
// Rate limiting — sliding window, kept in memory.
// Good for one app instance (the Docker setup). If you run several instances,
// move this to a shared store such as Redis.
// ---------------------------------------------------------------------------

const hits = new Map<string, number[]>();
let lastSweep = Date.now();

export type RateResult = { ok: true } | { ok: false; retryAfterSeconds: number };

export function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()): RateResult {
  if (now - lastSweep > 60_000) {
    for (const [k, times] of hits) if (!times.length || now - times[times.length - 1] > 10 * 60_000) hits.delete(k);
    lastSweep = now;
  }
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000)) };
  }
  recent.push(now);
  hits.set(key, recent);
  return { ok: true };
}

/** Test helper. */
export function resetRateLimits() {
  hits.clear();
}

export const LIMITS = {
  /** Terminal commands per user. */
  terminal: { limit: 40, windowMs: 60_000 },
  /** Data-changing actions (book, cancel, lock…) per user. */
  action: { limit: 30, windowMs: 60_000 },
  // Generous on purpose: a whole campus often shares one public IP.
  /** Redirects to 42 per IP (cheap: nothing is stored or fetched). */
  authStart: { limit: 300, windowMs: 5 * 60_000 },
  /** Sign-ins completed with 42 per IP (each one calls the 42 API). */
  auth: { limit: 100, windowMs: 5 * 60_000 },
} as const;

/**
 * Client IP. X-Forwarded-For is only trusted when TRUST_PROXY=true (the app is
 * behind a reverse proxy that sets it); otherwise anyone could spoof it.
 */
export function clientIp(headers: Headers): string {
  if (process.env.TRUST_PROXY === "true") {
    const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (forwarded) return forwarded;
    const real = headers.get("x-real-ip")?.trim();
    if (real) return real;
  }
  return "direct";
}

// ---------------------------------------------------------------------------
// CSRF — state-changing route handlers only accept same-origin requests.
// (Server Actions already get this check from Next.js. The session cookie is
// also SameSite=Lax, so this is a second layer.)
// ---------------------------------------------------------------------------

export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const allowed = new Set<string>([new URL(env.appUrl).origin]);
  if (host) {
    allowed.add(`http://${host}`);
    allowed.add(`https://${host}`);
  }
  if (origin) return allowed.has(origin);
  // Some browsers omit Origin on same-origin form posts; fall back to Referer.
  const referer = request.headers.get("referer");
  if (!referer) return false;
  try {
    return allowed.has(new URL(referer).origin);
  } catch {
    return false;
  }
}

/**
 * True only for requests addressed to this machine (used to fence the dev sign-in).
 * The Host header is chosen by the client, so this alone does not stop someone on the
 * same network: `npm run dev` also listens on 127.0.0.1 only.
 */
export function isLocalRequest(request: Request): boolean {
  const host = (request.headers.get("host") ?? "").replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}
