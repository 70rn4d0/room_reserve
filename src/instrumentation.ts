// Runs once when a Next.js server starts.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const [{ startScheduler }, { syncConfiguredRoles }] = await Promise.all([import("@/lib/scheduler"), import("@/lib/auth/users")]);
  startScheduler();
  // Not awaited: a database that is still starting must not block the server.
  syncConfiguredRoles()
    .then(({ promoted }) => promoted.length && console.info(`[room-reserve] Roles from configuration: ${promoted.join(", ")}`))
    .catch((error) => console.error("[room-reserve] Could not apply ADMIN_LOGINS / STAFF_LOGINS:", error));
}
