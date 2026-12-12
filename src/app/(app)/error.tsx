"use client";

import { RotateCcw } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";

// Shown instead of a blank page when a page fails to load (e.g. the database restarts).
// Server error details are never sent to the browser; `digest` matches the server log.
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = typeof error === "object" && error !== null && "digest" in error ? String(error.digest) : null;
  return (
    <div className="grid place-items-center py-20 text-center">
      <div className="max-w-md">
        <p className="font-mono text-sm text-overdue">error</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">This page could not load</h1>
        <p className="mt-2 text-muted">It is usually temporary. Try again in a moment; if it keeps happening, tell the Bocal.</p>
        {digest && <p className="mt-2 font-mono text-xs text-faint">ref: {digest}</p>}
        <div className="mt-6 flex justify-center gap-3">
          <Button icon={<RotateCcw className="size-4" />} onClick={() => retry()}>
            Try again
          </Button>
          <ButtonLink href="/" variant="secondary">
            Home
          </ButtonLink>
        </div>
      </div>
    </div>
  );
}
