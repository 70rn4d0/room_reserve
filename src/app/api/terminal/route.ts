import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth/session";
import { isSameOrigin, LIMITS, rateLimit } from "@/lib/security";
import { runCommand } from "@/lib/terminal/commands";

const Body = z.object({ line: z.string().max(200) });

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Your session has expired. Please sign in again." }, { status: 401 });
  const rl = rateLimit(`terminal:${user.id}`, LIMITS.terminal.limit, LIMITS.terminal.windowMs);
  if (!rl.ok) return NextResponse.json({ error: `Slow down — try again in ${rl.retryAfterSeconds}s.` }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid command." }, { status: 400 });
  return NextResponse.json(await runCommand(user, parsed.data.line));
}
