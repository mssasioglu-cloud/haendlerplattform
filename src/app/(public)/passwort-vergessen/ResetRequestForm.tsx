"use client";
import { useActionState } from "react";
import { requestPasswordReset } from "@/app/actions/auth";
import { SubmitButton } from "@/components/SubmitButton";

export function ResetRequestForm() {
  const [state, action] = useActionState(requestPasswordReset, null);
  if (state?.ok) return <p className="notice notice-ok" role="status">{state.ok}</p>;
  return (
    <form action={action} className="space-y-4">
      {state?.error && <p className="notice notice-error" role="alert">{state.error}</p>}
      <div>
        <label className="label" htmlFor="reset-email">E-Mail</label>
        <input className="input" id="reset-email" name="email" type="email" autoComplete="email" required />
      </div>
      <SubmitButton className="btn btn-primary w-full">Link anfordern</SubmitButton>
    </form>
  );
}
