"use client";

import { useActionState } from "react";
import { submitTraderApplicationAction, type TraderApplicationFormState } from "@/features/trader/actions";
import { Button } from "@/components/ui/button";
import { FormNotice } from "@/components/ui/form-notice";

export function ActivatePendingTraderApplication() {
  const [state, action, pending] = useActionState(submitTraderApplicationAction, { status: "idle" } satisfies TraderApplicationFormState);
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="activateExisting" value="true" />
      {state.message ? <FormNotice tone="error">{state.message}</FormNotice> : null}
      <Button disabled={pending} type="submit">{pending ? "Checking eligibility…" : "Activate trader access"}</Button>
    </form>
  );
}
