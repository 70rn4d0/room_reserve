// Seeds the room, its key, and default opening hours (Mon–Fri 09:00–18:00).
// Safe to run more than once.
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function main() {
  let room = await db.room.findFirst();
  if (!room) {
    room = await db.room.create({
      data: {
        name: "Meeting Room",
        location: "Next to the Bocal",
        keys: { create: { label: "Key 1" } },
        rules: {
          create: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startMin: 9 * 60, endMin: 18 * 60 })),
        },
      },
    });
    console.log(`Created room "${room.name}" with one key and Mon–Fri 09:00–18:00 hours.`);
  } else {
    console.log(`Room "${room.name}" already exists — nothing to do.`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
