"use client";

import { Ban, ShieldCheck, ShieldPlus, Undo2, UserCog, X } from "lucide-react";
import { useState } from "react";
import { addStrikeAction, liftSuspensionAction, removeStrikeAction, setRoleAction, suspendAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { useAction } from "@/components/use-action";

const input = "h-9 rounded-lg border border-line bg-surface-2 px-2.5 text-sm outline-none focus:border-brand";
type Role = "STUDENT" | "STAFF" | "ADMIN";

export function UserActions({
  login,
  role,
  suspendedLabel,
  canManage,
  isAdmin,
  maxSuspensionDays,
}: {
  login: string;
  role: Role;
  /** Pre-formatted on the server; null when not suspended. */
  suspendedLabel: string | null;
  canManage: boolean;
  isAdmin: boolean;
  maxSuspensionDays: number;
}) {
  const { run, isBusy } = useAction();
  const [strikeNote, setStrikeNote] = useState("");
  const [suspend, setSuspend] = useState({ days: 3, reason: "" });
  const [newRole, setNewRole] = useState<Role>(role);

  if (!canManage) {
    return <p className="p-5 text-sm text-muted">Only admins can manage staff accounts, and nobody can change their own account.</p>;
  }

  return (
    <div className="divide-y divide-line">
      <form
        className="space-y-2.5 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          run("strike", () => addStrikeAction({ login, note: strikeNote }), () => setStrikeNote(""));
        }}
      >
        <p className="flex items-center gap-2 font-medium">
          <ShieldPlus className="size-4 text-reserved" /> Add a strike
        </p>
        <div className="flex gap-2">
          <input required minLength={2} maxLength={200} placeholder="Reason, e.g. left the room messy" value={strikeNote} onChange={(e) => setStrikeNote(e.target.value)} className={cn(input, "min-w-0 flex-1")} />
          <Button type="submit" variant="secondary" size="sm" className="h-9" loading={isBusy("strike")}>
            Add
          </Button>
        </div>
      </form>

      <div className="space-y-2.5 p-5">
        <p className="flex items-center gap-2 font-medium">
          <Ban className="size-4 text-overdue" /> Booking access
        </p>
        {suspendedLabel ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-overdue">Suspended until {suspendedLabel}</p>
            <Button variant="success" size="sm" icon={<ShieldCheck className="size-4" />} loading={isBusy("lift")} onClick={() => run("lift", () => liftSuspensionAction(login))}>
              Lift suspension
            </Button>
          </div>
        ) : (
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              run("suspend", () => suspendAction({ login, days: suspend.days, reason: suspend.reason }), () => setSuspend({ days: 3, reason: "" }));
            }}
          >
            <label className="flex items-center gap-1.5 text-sm text-muted">
              <input
                type="number"
                required
                min={1}
                max={maxSuspensionDays}
                value={suspend.days}
                onChange={(e) => setSuspend({ ...suspend, days: Number(e.target.value) })}
                className={cn(input, "w-16 text-right font-mono")}
                aria-label="Days"
              />
              days
            </label>
            <input required minLength={2} maxLength={200} placeholder="Reason" value={suspend.reason} onChange={(e) => setSuspend({ ...suspend, reason: e.target.value })} className={cn(input, "min-w-0 flex-1")} />
            <Button type="submit" variant="danger" size="sm" className="h-9" loading={isBusy("suspend")}>
              Suspend
            </Button>
          </form>
        )}
        <p className="text-xs text-faint">Suspending also releases their reserved bookings in that period.</p>
      </div>

      {isAdmin && (
        <form
          className="space-y-2.5 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            run("role", () => setRoleAction({ login, role: newRole }));
          }}
        >
          <p className="flex items-center gap-2 font-medium">
            <UserCog className="size-4 text-brand" /> Role
          </p>
          <div className="flex gap-2">
            <select value={newRole} onChange={(e) => setNewRole(e.target.value as Role)} className={cn(input, "flex-1 [color-scheme:dark]")} aria-label="Role">
              <option value="STUDENT">Student</option>
              <option value="STAFF">Bocal staff</option>
              <option value="ADMIN">Admin</option>
            </select>
            <Button type="submit" variant="secondary" size="sm" className="h-9" disabled={newRole === role} loading={isBusy("role")}>
              Save
            </Button>
          </div>
          <p className="text-xs text-faint">Logins listed in ADMIN_LOGINS / STAFF_LOGINS get that role back when they sign in.</p>
        </form>
      )}
    </div>
  );
}

export function RemoveStrikeButton({ id }: { id: number }) {
  const { run, isBusy } = useAction();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");

  if (!open) {
    return (
      <Button variant="ghost" size="sm" icon={<Undo2 className="size-3.5" />} onClick={() => setOpen(true)}>
        Remove
      </Button>
    );
  }
  return (
    <form
      className="flex w-full gap-2 sm:w-auto"
      onSubmit={(e) => {
        e.preventDefault();
        run(`rm-${id}`, () => removeStrikeAction({ id, note }));
      }}
    >
      <input autoFocus required minLength={2} maxLength={200} placeholder="Why? e.g. valid excuse" value={note} onChange={(e) => setNote(e.target.value)} className={cn(input, "h-8 min-w-0 flex-1")} />
      <Button type="submit" variant="secondary" size="sm" loading={isBusy(`rm-${id}`)}>
        Remove
      </Button>
      <Button type="button" variant="ghost" size="sm" aria-label="Cancel" onClick={() => setOpen(false)}>
        <X className="size-4" />
      </Button>
    </form>
  );
}
