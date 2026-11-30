"use client";

import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";

export function PendingActionButton({ children, disabled, pendingLabel = "Saving…", ...props }: ButtonProps & { pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return <Button {...props} disabled={disabled || pending} aria-busy={pending} type="submit">
    {pending ? <><Loader2 aria-hidden className="mr-2 motion-safe:animate-spin" size={16} />{pendingLabel}</> : children}
  </Button>;
}
