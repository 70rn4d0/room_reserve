import { execSync } from "node:child_process";

/** Applies migrations to the test database (started by `docker compose up -d db`). */
export default function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgresql://room_reserve:room_reserve@127.0.0.1:5432/room_reserve_test";
  try {
    execSync("npx prisma migrate deploy", { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
  } catch (error) {
    const out = (error as { stdout?: Buffer; stderr?: Buffer }).stderr?.toString() ?? "";
    throw new Error(`Could not migrate the test database. Is Postgres running? (npm run db:up)\n${out}`);
  }
}
