"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { signIn } from "@/app/actions/auth";
import { SubmitButton } from "@/components/SubmitButton";

export function LoginForm() {
  const [state, action] = useActionState(signIn, null);
  // E-Mail bleibt nach einem Fehlversuch stehen (das Formular wird sonst nach dem Absenden geleert)
  const [email, setEmail] = useState("");
  return (
    <form action={action} className="space-y-4">
      {state?.error && <p className="notice notice-error" role="alert">{state.error}</p>}
      <div>
        <label className="label" htmlFor="email">E-Mail</label>
        <input className="input" id="email" name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <div>
        <div className="flex items-baseline justify-between">
          <label className="label" htmlFor="password">Passwort</label>
          <Link href="/passwort-vergessen" className="text-xs font-semibold underline decoration-accent decoration-2 underline-offset-2">Passwort vergessen?</Link>
        </div>
        <input className="input" id="password" name="password" type="password" autoComplete="current-password" required />
      </div>
      <SubmitButton className="btn btn-primary w-full">Anmelden</SubmitButton>
    </form>
  );
}
