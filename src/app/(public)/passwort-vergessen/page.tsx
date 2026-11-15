import Link from "next/link";
import { ResetRequestForm } from "./ResetRequestForm";

export const metadata = { title: "Passwort vergessen" };

export default async function PasswortVergessen({ searchParams }: { searchParams: Promise<{ fehler?: string }> }) {
  const { fehler } = await searchParams;
  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <h1 className="h1">Passwort vergessen</h1>
      <p className="mt-2 text-sm text-muted">Geben Sie Ihre E-Mail-Adresse ein. Wir schicken Ihnen einen Link, mit dem Sie ein neues Passwort festlegen.</p>
      {fehler === "link" && <p className="notice notice-error mt-4">Der Link ist ungültig oder abgelaufen. Bitte fordern Sie einen neuen an.</p>}
      <div className="card mt-6 p-6"><ResetRequestForm /></div>
      <p className="mt-4 text-sm text-muted">
        Doch wieder eingefallen? <Link href="/login" className="link">Zur Anmeldung</Link>
      </p>
    </div>
  );
}
