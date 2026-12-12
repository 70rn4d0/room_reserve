import type { Metadata } from "next";
import { RulesForm } from "@/components/staff/rules-form";
import { PageHeader } from "@/components/ui/card";
import { requirePageUser } from "@/lib/auth/guard";
import { getSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Booking rules" };

export default async function RulesPage() {
  await requirePageUser("ADMIN");
  return (
    <>
      <PageHeader title="Booking rules" description="The limits that keep the room fair for everyone." />
      <RulesForm initial={await getSettings()} />
    </>
  );
}
