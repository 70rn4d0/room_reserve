"use client";

import { useState, useTransition } from "react";
import { useToast } from "@/components/toaster";
import type { ActionResult } from "@/lib/errors";

/** Runs a server action with a pending state and a toast for the result. */
export function useAction() {
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [busyKey, setBusyKey] = useState<string | null>(null);

  function run<T>(key: string, action: () => Promise<ActionResult<T>>, onSuccess?: (data: T) => void) {
    setBusyKey(key);
    startTransition(async () => {
      const result = await action();
      setBusyKey(null);
      if (result.ok) {
        if (result.message) toast("success", result.message);
        onSuccess?.(result.data);
      } else {
        toast("error", result.error);
      }
    });
  }

  return { run, pending, isBusy: (key: string) => pending && busyKey === key };
}
