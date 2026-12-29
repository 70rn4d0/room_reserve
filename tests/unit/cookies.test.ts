import { NextResponse } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("removing cookies", () => {
  it("keeps the attributes browsers require for __Host- cookies over HTTPS", async () => {
    vi.stubEnv("APP_URL", "https://room.example.org");
    vi.resetModules();
    const { expiredCookie, SESSION_COOKIE } = await import("@/lib/auth/session");
    const res = NextResponse.json({});
    res.cookies.set(expiredCookie(SESSION_COOKIE));
    const header = res.headers.get("set-cookie");
    expect(header).toMatch(/^__Host-rr_session=;/);
    expect(header).toMatch(/Path=\//);
    expect(header).toMatch(/Secure/);
    expect(header).toMatch(/Expires=Thu, 01 Jan 1970/);
  });
});
