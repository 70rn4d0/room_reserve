import "server-only";
import { env } from "@/lib/env";
import { DomainError } from "@/lib/errors";
import type { FtMe } from "@/lib/auth/campus";

// 42 Intra OAuth2 (Web Application Flow). https://api.intra.42.fr/apidoc/guides/web_application_flow
const FT_BASE = "https://api.intra.42.fr";
export const STATE_COOKIE = env.secureCookies ? "__Host-rr_oauth_state" : "rr_oauth_state";

export function redirectUri(): string {
  return `${env.appUrl}/api/auth/callback`;
}

export function authorizeUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: env.ftClientId,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: "public",
    state,
  });
  return `${FT_BASE}/oauth/authorize?${params}`;
}

export async function exchangeCode(code: string, state: string): Promise<string> {
  const res = await fetch(`${FT_BASE}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: env.ftClientId,
      client_secret: env.ftClientSecret,
      code,
      redirect_uri: redirectUri(),
      state,
    }),
    cache: "no-store",
  });
  if (!res.ok) throw new DomainError("42 sign-in failed. Please try again.", "FT_TOKEN");
  const body = (await res.json()) as { access_token?: string };
  if (!body.access_token) throw new DomainError("42 sign-in failed. Please try again.", "FT_TOKEN");
  return body.access_token;
}

export async function fetchMe(accessToken: string): Promise<FtMe> {
  const res = await fetch(`${FT_BASE}/v2/me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (!res.ok) throw new DomainError("Could not read your 42 profile. Please try again.", "FT_ME");
  return (await res.json()) as FtMe;
}
