import Link from "next/link";
import { requireAccess } from "@/lib/auth";
import { openPortal, startCheckout } from "@/app/actions/billing";
import { stripeConfigured } from "@/lib/stripe";
import { ProfileForm } from "./ProfileForm";
import { site, euro, vatSuffix } from "@/config/site";
import { dateDe, absoluteUrl } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { CopyField } from "@/components/CopyField";
import { PasswordForm } from "@/components/PasswordForm";

export const metadata = { title: "Konto" };

export default async function Konto({ searchParams }: { searchParams: Promise<{ erfolg?: string }> }) {
  const { erfolg } = await searchParams;
  const s = await requireAccess();
  const d = s.dealer;
  const { count: invited } = await createAdminClient().from("dealers").select("id", { count: "exact", head: true }).eq("invited_by", s.userId);
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <section className="card p-5">
        <h1 className="h1 mb-4">Firmenprofil</h1>
        <ProfileForm dealer={d} />
      </section>
      <aside className="space-y-4">
        <div className="card p-5">
          <h2 className="h2">Mitgliedschaft</h2>
          {erfolg && <p className="notice notice-ok mt-2">Danke, Ihr Abo ist hinterlegt.</p>}
          {d.is_founding && (
            <p className="mt-2"><span className="badge bg-urgent-bg text-urgent">Gründerplatz Nr. {d.founding_number}</span></p>
          )}
          {s.paid ? (
            <>
              <p className="mt-2 text-sm text-muted">
                {d.is_founding ? `Gründerpreis ${euro(site.founderPrice)} pro Monat${vatSuffix()}.` : "Händler-Flatrate."}
                {s.priv?.subscription_status === "trialing" && s.foundingFreeUntil
                  ? <> Erste Abbuchung nach der Gratiszeit am {dateDe(s.foundingFreeUntil)}.</>
                  : s.priv?.current_period_end && <> Nächste Abrechnung am {dateDe(s.priv.current_period_end)}.</>}
              </p>
              <form action={openPortal} className="mt-3">
                <button className="btn btn-secondary w-full">Zahlung, Rechnungen und Kündigung</button>
              </form>
            </>
          ) : s.foundingFreeUntil ? (
            <>
              <p className="mt-2 text-sm text-muted">
                Kostenlos bis <strong className="text-ink">{dateDe(s.foundingFreeUntil)}</strong>, danach dauerhaft
                {" "}{euro(site.founderPrice)} pro Monat{vatSuffix()} statt {euro(site.priceMonthly)}.
              </p>
              {stripeConfigured() && (
                <form action={startCheckout} className="mt-3">
                  <button className="btn btn-primary w-full">Gründerpreis jetzt sichern</button>
                  <p className="mt-1 text-xs text-muted">Abgebucht wird erst nach der Gratiszeit. Jederzeit kündbar.</p>
                </form>
              )}
            </>
          ) : d.is_admin ? (
            <p className="mt-2 text-sm text-muted">Administrator-Zugang ohne Abo.</p>
          ) : null}
        </div>
        {d.invite_code && (
          <div className="card overflow-hidden">
            <div className="hatch h-1.5" aria-hidden />
            <div className="p-5">
              <h2 className="h2">Kollegen einladen</h2>
              <p className="mb-3 mt-1 text-sm text-muted">
                Je mehr Händler dabei sind, desto schneller drehen Ihre Fahrzeuge. Schicken Sie Ihren persönlichen Link weiter.
              </p>
              <CopyField label="Ihr Einladungslink" value={absoluteUrl(`/einladung/${d.invite_code}`)} />
              <p className="num text-sm"><strong data-testid="invited-count">{invited ?? 0}</strong> {invited === 1 ? "Händler" : "Händler"} über Ihren Link registriert</p>
            </div>
          </div>
        )}
        <div className="card p-5 text-sm">
          <h2 className="h2">Zugang</h2>
          <p className="mt-2 text-muted">Angemeldet als {s.email}</p>
          <p className="mt-1 text-muted">USt-IdNr.: {s.priv?.vat_id || "nicht angegeben"}</p>
          <Link href={`/haendler/${s.userId}`} className="btn btn-secondary mt-3 w-full">Öffentliches Profil ansehen</Link>
        </div>
        <div className="card p-5">
          <h2 className="h2 mb-3">Passwort ändern</h2>
          <PasswordForm from="konto" />
        </div>
      </aside>
    </div>
  );
}
