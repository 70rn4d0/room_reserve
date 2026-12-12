import { db } from "@/lib/db";
import { schedulerStatus } from "@/lib/scheduler";

// Liveness check for Docker / uptime monitors. Says only "ok" or "unavailable":
// no versions, errors or data are exposed.
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503 });
  }
  // A job that has not succeeded for 5 minutes means no-shows are not being released.
  const { healthy } = schedulerStatus();
  return Response.json({ status: healthy ? "ok" : "degraded" }, { status: healthy ? 200 : 503 });
}
