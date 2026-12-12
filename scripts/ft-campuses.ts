// Lists 42 campuses so you can set FT_CAMPUS_ID exactly.
// Usage: npm run ft:campuses [search]     (default search: "1337|benguerir|ben guerir")
// Needs FT_CLIENT_ID and FT_CLIENT_SECRET in .env (client-credentials flow, public scope).
import "dotenv/config";

const BASE = "https://api.intra.42.fr";

async function main() {
  const id = process.env.FT_CLIENT_ID;
  const secret = process.env.FT_CLIENT_SECRET;
  if (!id || !secret) throw new Error("Set FT_CLIENT_ID and FT_CLIENT_SECRET in .env first.");

  const tokenRes = await fetch(`${BASE}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: id, client_secret: secret }),
  });
  if (!tokenRes.ok) throw new Error(`Token request failed: ${tokenRes.status}`);
  const { access_token } = (await tokenRes.json()) as { access_token: string };

  const pattern = new RegExp(process.argv[2] ?? "1337|benguerir|ben guerir", "i");
  const found: { id: number; name: string; city?: string; country?: string }[] = [];
  for (let page = 1; page <= 10; page++) {
    const res = await fetch(`${BASE}/v2/campus?page[size]=100&page[number]=${page}`, { headers: { Authorization: `Bearer ${access_token}` } });
    if (!res.ok) throw new Error(`Campus request failed: ${res.status}`);
    const batch = (await res.json()) as { id: number; name: string; city?: string; country?: string }[];
    found.push(...batch);
    if (batch.length < 100) break;
    await new Promise((r) => setTimeout(r, 600)); // stay under 2 requests/second
  }

  const matches = found.filter((c) => pattern.test(`${c.name} ${c.city ?? ""}`));
  console.table(matches.map((c) => ({ id: c.id, name: c.name, city: c.city, country: c.country })));
  console.log(`\nSet FT_CAMPUS_ID=<id> in .env to match the campus exactly (${found.length} campuses checked).`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
