import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { isLocalRequest, isSameOrigin } from "@/lib/security";
import type { Role } from "@/generated/prisma/client";

const ROLES: Role[] = ["STUDENT", "STAFF", "ADMIN"];

/**
 * Development-only sign-in that skips 42, so the app can be tried before the
 * 42 application exists. Disabled unless DEV_AUTH=true, and always in production.
 */
export async function POST(request: NextRequest) {
  // Three fences: DEV_AUTH=true, not a production build, and only on this machine.
  if (!env.devAuth || !isLocalRequest(request)) return new NextResponse("Not found", { status: 404 });
  if (!isSameOrigin(request)) return new NextResponse("Forbidden", { status: 403 });

  const form = await request.formData();
  const login = String(form.get("login") ?? "").trim().toLowerCase();
  const role = String(form.get("role") ?? "STUDENT") as Role;
  if (!/^[a-z0-9-]{2,20}$/.test(login) || !ROLES.includes(role)) {
    return NextResponse.redirect(`${env.appUrl}/login?error=devinput`, { status: 303 });
  }
  // Negative ids can never collide with real 42 user ids.
  const ftId = -(parseInt(createHash("sha256").update(login).digest("hex").slice(0, 7), 16) + 1);
  const user = await db.user.upsert({
    where: { login },
    create: { ftId, login, displayName: login, role },
    update: { role, lastLoginAt: new Date() },
  });
  await createSession(user.id);
  return NextResponse.redirect(`${env.appUrl}/`, { status: 303 });
}
