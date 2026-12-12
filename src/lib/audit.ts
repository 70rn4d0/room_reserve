import "server-only";
// Append-only record of management actions (roles, suspensions, strikes, rules,
// opening hours). A DB trigger refuses UPDATE and DELETE on this table.

import { db, type Tx } from "@/lib/db";
import type { AuditAction } from "@/generated/prisma/enums";

export type AuditInput = {
  action: AuditAction;
  /** null = done automatically by the system. */
  actorId?: string | null;
  targetId?: string | null;
  detail: string;
  at?: Date;
};

export async function recordAudit(tx: Tx, e: AuditInput): Promise<void> {
  await tx.auditEvent.create({
    data: { action: e.action, actorId: e.actorId ?? null, targetId: e.targetId ?? null, detail: e.detail.slice(0, 500), at: e.at ?? new Date() },
  });
}

export async function listAudit({ take = 30, targetId }: { take?: number; targetId?: string } = {}) {
  return db.auditEvent.findMany({
    where: targetId ? { targetId } : undefined,
    orderBy: [{ at: "desc" }, { id: "desc" }],
    take,
    include: { actor: { select: { login: true } }, target: { select: { login: true } } },
  });
}

export const AUDIT_LABEL: Record<AuditAction, string> = {
  ROLE_CHANGED: "Role changed",
  SUSPENDED: "Suspended",
  SUSPENSION_LIFTED: "Suspension lifted",
  STRIKE_ADDED: "Strike added",
  STRIKE_REMOVED: "Strike removed",
  SETTINGS_CHANGED: "Rules changed",
  HOURS_CHANGED: "Opening hours changed",
  CLOSURE_ADDED: "Closure / opening added",
  CLOSURE_REMOVED: "Closure / opening removed",
};
