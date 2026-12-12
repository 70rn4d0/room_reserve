"use client";

import { Save } from "lucide-react";
import { useState } from "react";
import { updateSettingsAction } from "@/app/actions";
import { useAction } from "@/components/use-action";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { SETTING_LIMITS, type BookingSettings, type SettingGroup } from "@/lib/settings-defaults";

const GROUPS: { id: SettingGroup; title: string; help: string }[] = [
  {
    id: "booking",
    title: "Booking limits",
    help: "How long and how often students can book.",
  },
  {
    id: "fairness",
    title: "Key pickup and fairness",
    help: "A no-show or a late key return gives a strike and can block booking right away; too many strikes also block it.",
  },
];

export function RulesForm({ initial }: { initial: BookingSettings }) {
  const { run, isBusy } = useAction();
  const [values, setValues] = useState(initial);
  const keys = Object.keys(SETTING_LIMITS) as (keyof BookingSettings)[];

  return (
    <Card>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run("save", () => updateSettingsAction(values));
        }}
      >
        {GROUPS.map((g) => (
          <div key={g.id}>
            <div className="border-b border-line px-5 py-4">
              <h2 className="font-semibold tracking-tight">{g.title}</h2>
              <p className="text-sm text-muted">{g.help}</p>
            </div>
            <div className="grid gap-px border-b border-line bg-line sm:grid-cols-2">
              {keys
                .filter((k) => (SETTING_LIMITS[k].group ?? "booking") === g.id)
                .map((k, i, all) => {
                  const l = SETTING_LIMITS[k];
                  // An odd last item spans the full row instead of leaving an empty cell.
                  const wide = i === all.length - 1 && all.length % 2 === 1;
                  return (
                    <label key={k} className={cn("flex items-center justify-between gap-4 bg-surface p-5", wide && "sm:col-span-2")}>
                      <span>
                        <span className="block font-medium">{l.label}</span>
                        <span className="text-sm text-muted">{l.help}</span>
                      </span>
                      <input
                        type="number"
                        min={l.min}
                        max={l.max}
                        required
                        value={values[k]}
                        onChange={(e) => setValues({ ...values, [k]: Number(e.target.value) })}
                        className="h-10 w-20 shrink-0 rounded-lg border border-line bg-surface-2 px-2 text-right font-mono outline-none focus:border-brand"
                      />
                    </label>
                  );
                })}
            </div>
          </div>
        ))}
        <div className="flex items-center justify-between gap-4 p-5">
          <p className="text-sm text-muted">Booking limits apply to new bookings only. Every change is recorded in the activity log.</p>
          <Button type="submit" icon={<Save className="size-4" />} loading={isBusy("save")}>
            Save rules
          </Button>
        </div>
      </form>
    </Card>
  );
}
