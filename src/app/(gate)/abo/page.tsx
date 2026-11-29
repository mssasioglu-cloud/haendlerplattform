import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { stripeConfigured } from "@/lib/stripe";
import { startCheckout } from "@/app/actions/billing";
import { SubmitButton } from "@/components/SubmitButton";
import { site, euro, vatSuffix, vatNote } from "@/config/site";
import { dateDe } from "@/lib/format";

export const metadata = { title: "Abo" };

export default async function Abo({ searchParams }: { searchParams: Promise<{ erfolg?: string; fehler?: string }> }) {
  const s = await getSession();
  if (!s) redirect("/login");
  if (!s.dealer) redirect("/onboarding");
  if (s.dealer.status !== "freigegeben") redirect("/status");
  if (s.hasAccess) redirect("/suche");
  const { erfolg, fehler } = await searchParams;
  const founder = s.dealer.is_founding;
  const ready = stripeConfigured();

  if (erfolg) {
    return (
      <div className="card p-6">
        <h1 className="h1">Vielen Dank</h1>
        <p className="notice notice-ok mt-4">
          Zahlung erhalten. Die Bestätigung von Stripe ist unterwegs und Ihr Zugang wird in wenigen Sekunden aktiv.
        </p>
        <Link href="/suche" className="btn btn-primary mt-5">Weiter zur Plattform</Link>
      </div>
    );
  }

  return (
    <div className="card overflow-hidden">
      <div className="hatch h-1.5" aria-hidden />
      <div className="p-6">
        {founder ? (
          <>
            <p className="eyebrow">Gründerplatz Nr. {s.dealer.founding_number}</p>
            <h1 className="h1 mt-1">Ihre Gratiszeit ist abgelaufen</h1>
            <p className="mt-3 text-sm text-muted">
              Die {site.foundingFreeMonths} kostenlosen Monate endeten am {dateDe(s.dealer.founding_free_until)}. Als
              Gründungsmitglied behalten Sie Ihren Gründerpreis dauerhaft:
            </p>
            <p className="price mt-4 text-5xl">{euro(site.founderPrice)} <span className="text-lg text-muted">/ Monat{vatSuffix()}</span></p>
            <p className="mt-1 text-xs text-muted">statt {euro(site.priceMonthly)}, monatlich kündbar</p>
          </>
        ) : (
          <>
            <h1 className="h1">Ihr Account ist freigeschaltet</h1>
            <p className="mt-3 text-sm text-muted">
              Die {site.foundingSlots} Gründerplätze sind bereits vergeben. Mit der Händler-Flatrate inserieren Sie
              unbegrenzt viele Fahrzeuge.
            </p>
          </>
        )}

        {(fehler === "stripe" || !ready) && (
          <p className="notice notice-error mt-4">
            Die Zahlungsabwicklung ist noch nicht eingerichtet. Bitte wenden Sie sich an {site.supportEmail}.
          </p>
        )}

        {founder ? (
          <form action={startCheckout} className="mt-5">
            <SubmitButton disabled={!ready}>Gründerpreis für {euro(site.founderPrice)} / Monat buchen</SubmitButton>
          </form>
        ) : (
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <form action={startCheckout} className="card flex flex-col p-4">
              <input type="hidden" name="plan" value="monatlich" />
              <p className="eyebrow">Monatlich</p>
              <p className="price mt-2 text-4xl">{euro(site.priceMonthly)}</p>
              <p className="text-xs text-muted">pro Monat{vatSuffix()}, monatlich kündbar</p>
              <SubmitButton className="btn btn-secondary mt-4" disabled={!ready}>Monatlich buchen</SubmitButton>
            </form>
            <form action={startCheckout} className="card flex flex-col border-2 border-accent p-4">
              <input type="hidden" name="plan" value="jaehrlich" />
              <p className="eyebrow">Jährlich · 20 % günstiger</p>
              <p className="price mt-2 text-4xl">{euro(site.priceYearlyMonthly)}</p>
              <p className="text-xs text-muted">pro Monat, {euro(site.priceYearlyMonthly * 12)} jährlich{vatSuffix()}</p>
              <SubmitButton className="btn btn-primary mt-4" disabled={!ready}>Jährlich buchen</SubmitButton>
            </form>
          </div>
        )}
        <p className="mt-3 text-xs text-muted">Zahlung per Karte oder SEPA-Lastschrift über Stripe. {vatNote}</p>
      </div>
    </div>
  );
}
