"use client";
import { useActionState } from "react";
import { updatePassword } from "@/app/actions/auth";
import { SubmitButton } from "@/components/SubmitButton";

export function PasswordForm({ from }: { from?: "konto" }) {
  const [state, action] = useActionState(updatePassword, null);
  return (
    <form action={action} className="space-y-3">
      {from && <input type="hidden" name="from" value={from} />}
      {state?.error && <p className="notice notice-error" role="alert">{state.error}</p>}
      {state?.ok && <p className="notice notice-ok" role="status">{state.ok}</p>}
      <div>
        <label className="label" htmlFor="pw-new">Neues Passwort (mind. 8 Zeichen)</label>
        <input className="input" id="pw-new" name="password" type="password" autoComplete="new-password" minLength={8} required />
      </div>
      <div>
        <label className="label" htmlFor="pw-repeat">Neues Passwort wiederholen</label>
        <input className="input" id="pw-repeat" name="password_repeat" type="password" autoComplete="new-password" minLength={8} required />
      </div>
      <SubmitButton className={from ? "btn btn-secondary w-full" : "btn btn-primary w-full"}>Passwort speichern</SubmitButton>
    </form>
  );
}
