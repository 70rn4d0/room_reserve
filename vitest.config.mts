import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://room_reserve:room_reserve@127.0.0.1:5432/room_reserve_test";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // `server-only` throws outside the Next.js server bundle; tests run on the server anyway.
      "server-only": fileURLToPath(new URL("./tests/support/empty.ts", import.meta.url)),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    globalSetup: ["tests/support/global-setup.ts"],
    // Tests use a zone whose rules never change (always UTC+1), so results do not depend on the
    // tz data shipped with Node. Morocco itself changed offset in 2026.
    env: { DATABASE_URL: TEST_DATABASE_URL, APP_TIMEZONE: "Africa/Lagos", NODE_ENV: "test" },
    // Integration tests share one database.
    fileParallelism: false,
  },
});
