import Link from "next/link";
import { site, euro, vatSuffix, vatNote } from "@/config/site";

export const metadata = { title: "Preise" };

export default function Preise() {
  const included = [
    "Unbegrenzt viele Inserate in allen Fahrzeugarten",
    "Suche mit Umkreis, Filtern und Suchaufträgen per E-Mail",
    "Direktchat, Gebote und Gegenangebote",
    "Suchgesuche-Board und Händler-Gruppenchats",
    "Händlerprofil mit Bewertungen",
    "Monatlich kündbar",
  ];
  return (
    <>
      <section className="bg-brand-800 text-white">
        <div className="mx-auto max-w-5xl px-4 pb-24 pt-12">
          <p className="eyebrow text-accent">Preise</p>
          <h1 className="mt-3 font-display text-5xl font-extrabold uppercase leading-none tracking-wide sm:text-6xl">Ein Preis. Alles drin.</h1>
          <p className="mt-3 text-brand-200">Keine Kosten pro Inserat, keine Pakete, keine Mindestlaufzeit.</p>
        </div>
      </section>
      <div className="mx-auto -mt-16 max-w-5xl px-4 pb-14">
        <div className="grid gap-4 md:grid-cols-3">
          <div className="card border-2 border-accent p-6">
            <p className="eyebrow">Gründerplatz · nur {site.foundingSlots} Plätze</p>
            <p className="price mt-3 text-6xl">0 €</p>
            <p className="mt-2 text-sm text-muted">
              {site.foundingFreeMonths} Monate, danach <strong className="text-ink">dauerhaft {euro(site.founderPrice)}</strong> pro Monat{vatSuffix()}
            </p>
            <Link href="/registrieren" className="btn btn-primary mt-5 w-full py-3">Gründerplatz sichern</Link>
          </div>
          <div className="card p-6">
            <p className="eyebrow">Flatrate monatlich</p>
            <p className="price mt-3 text-6xl">{euro(site.priceMonthly)}</p>
            <p className="mt-2 text-sm text-muted">pro Monat{vatSuffix()}, monatlich kündbar</p>
            <Link href="/registrieren" className="btn btn-secondary mt-5 w-full py-3">Registrieren</Link>
          </div>
          <div className="card p-6">
            <p className="eyebrow">Flatrate jährlich · 20 % günstiger</p>
            <p className="price mt-3 text-6xl">{euro(site.priceYearlyMonthly)}</p>
            <p className="mt-2 text-sm text-muted">pro Monat, {euro(site.priceYearlyMonthly * 12)} jährlich{vatSuffix()}</p>
            <Link href="/registrieren" className="btn btn-dark mt-5 w-full py-3">Registrieren</Link>
          </div>
        </div>
        <p className="mt-3 text-xs text-muted" data-testid="vat-note">{vatNote}</p>
        <div className="card mt-4 p-6">
          <h2 className="h2">In allen Varianten enthalten</h2>
          <ul className="mt-4 grid gap-2.5 text-sm sm:grid-cols-2">
            {included.map((i) => (
              <li key={i} className="flex gap-2.5"><span className="mt-1.5 h-2.5 w-2.5 shrink-0 bg-accent" aria-hidden />{i}</li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}
