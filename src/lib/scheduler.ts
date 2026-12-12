import "server-only";
import { runMaintenance } from "@/lib/maintenance";

const INTERVAL_MS = 60_000;

type SchedulerState = { timer?: NodeJS.Timeout; running: boolean; startedAt: Date; lastRunAt?: Date; lastError?: string };
const g = globalThis as unknown as { roomReserveScheduler?: SchedulerState };

/**
 * Runs the maintenance job every minute inside the app server. The job is
 * idempotent, so several app instances can safely run it at the same time.
 */
export function startScheduler(): void {
  if (g.roomReserveScheduler || process.env.SCHEDULER === "off") return;
  const state: SchedulerState = { running: false, startedAt: new Date() };
  g.roomReserveScheduler = state;

  const tick = async () => {
    if (state.running) return; // never overlap a slow run
    state.running = true;
    try {
      const r = await runMaintenance();
      state.lastRunAt = new Date();
      state.lastError = undefined;
      if (r.noShows) console.info(`[room-reserve] ${r.noShows} booking(s) marked as no-show, ${r.suspensions} suspension(s).`);
    } catch (error) {
      state.lastError = error instanceof Error ? error.message : String(error);
      console.error("[room-reserve] maintenance job failed:", error);
    } finally {
      state.running = false;
    }
  };

  state.timer = setInterval(tick, INTERVAL_MS);
  state.timer.unref(); // never keep the process alive just for this
  setTimeout(tick, 5_000).unref();
}

/** For the health check and the admin page. */
export function schedulerStatus(now = new Date()): { enabled: boolean; healthy: boolean; lastRunAt: Date | null } {
  const s = g.roomReserveScheduler;
  if (!s) return { enabled: false, healthy: true, lastRunAt: null };
  // Unhealthy when no run has succeeded for 5 minutes (or since start).
  const lastGood = s.lastRunAt ?? s.startedAt;
  return { enabled: true, healthy: now.getTime() - lastGood.getTime() < 5 * 60_000, lastRunAt: s.lastRunAt ?? null };
}
