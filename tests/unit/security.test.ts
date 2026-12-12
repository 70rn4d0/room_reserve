import { describe, expect, it } from "vitest";
import { loginErrorMessage } from "@/lib/auth/login-errors";
import { safeAvatarUrl } from "@/lib/auth/users";
import { clientIp, isLocalRequest, isSameOrigin, rateLimit, resetRateLimits } from "@/lib/security";

const req = (headers: Record<string, string>) => new Request("http://localhost:3000/api/x", { method: "POST", headers });

describe("rate limiting", () => {
  it("allows up to the limit, then blocks until the window passes", () => {
    resetRateLimits();
    const t0 = 1_000_000;
    for (let i = 0; i < 3; i++) expect(rateLimit("k", 3, 60_000, t0 + i).ok).toBe(true);
    const blocked = rateLimit("k", 3, 60_000, t0 + 10);
    expect(blocked).toEqual({ ok: false, retryAfterSeconds: 60 });
    expect(rateLimit("k", 3, 60_000, t0 + 60_001).ok).toBe(true);
    expect(rateLimit("other", 3, 60_000, t0 + 10).ok).toBe(true);
  });
});

describe("same-origin check (CSRF)", () => {
  it("accepts same-origin requests", () => {
    expect(isSameOrigin(req({ host: "localhost:3000", origin: "http://localhost:3000" }))).toBe(true);
    expect(isSameOrigin(req({ host: "localhost:3000", referer: "http://localhost:3000/staff" }))).toBe(true);
  });

  it("rejects cross-site and header-less requests", () => {
    expect(isSameOrigin(req({ host: "localhost:3000", origin: "https://evil.example" }))).toBe(false);
    expect(isSameOrigin(req({ host: "localhost:3000", referer: "https://evil.example/x" }))).toBe(false);
    expect(isSameOrigin(req({ host: "localhost:3000" }))).toBe(false);
    expect(isSameOrigin(req({ host: "localhost:3000", origin: "null" }))).toBe(false);
  });
});

describe("request helpers", () => {
  it("only trusts X-Forwarded-For behind a configured proxy", () => {
    const h = new Headers({ "x-forwarded-for": "1.2.3.4, 10.0.0.1" });
    delete process.env.TRUST_PROXY;
    expect(clientIp(h)).toBe("direct");
    process.env.TRUST_PROXY = "true";
    expect(clientIp(h)).toBe("1.2.3.4");
    delete process.env.TRUST_PROXY;
  });

  it("recognises local requests", () => {
    expect(isLocalRequest(req({ host: "localhost:3000" }))).toBe(true);
    expect(isLocalRequest(req({ host: "127.0.0.1:3000" }))).toBe(true);
    expect(isLocalRequest(req({ host: "room.1337.ma" }))).toBe(false);
  });
});

describe("untrusted input from 42 and URLs", () => {
  it("only keeps avatars from the 42 CDN over https", () => {
    expect(safeAvatarUrl("https://cdn.intra.42.fr/users/abc/medium_jdoe.jpg")).toBe("https://cdn.intra.42.fr/users/abc/medium_jdoe.jpg");
    expect(safeAvatarUrl("http://cdn.intra.42.fr/x.jpg")).toBeNull();
    expect(safeAvatarUrl("https://evil.example/x.jpg")).toBeNull();
    expect(safeAvatarUrl("javascript:alert(1)")).toBeNull();
    expect(safeAvatarUrl(null)).toBeNull();
  });

  it("never displays free text from the URL on the login page", () => {
    expect(loginErrorMessage("campus")).toMatch(/1337 Benguerir/);
    expect(loginErrorMessage("Your account is locked, call +212…")).toBeNull();
    expect(loginErrorMessage("__proto__")).toBeNull();
    expect(loginErrorMessage(["campus"])).toBeNull();
  });
});
