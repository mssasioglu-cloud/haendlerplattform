import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { PasswordForm } from "@/components/PasswordForm";

export const metadata = { title: "Neues Passwort" };

export default async function PasswortNeu() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return (
    <div className="mx-auto max-w-md">
      <h1 className="h1">Neues Passwort festlegen</h1>
      {user ? (
        <>
          <p className="mt-2 text-sm text-muted">Für {user.email}</p>
          <div className="card mt-6 p-6"><PasswordForm /></div>
        </>
      ) : (
        <p className="notice notice-error mt-4">
          Der Link ist abgelaufen oder wurde bereits benutzt.{" "}
          <Link href="/passwort-vergessen" className="link">Neuen Link anfordern</Link>
        </p>
      )}
    </div>
  );
}
