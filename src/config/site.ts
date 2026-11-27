// Zentrale Einstellungen der Plattform. Name, Preise und Gratisplätze hier ändern.
export const site = {
  name: "HändlerDeal",
  claim: "Die Fahrzeugbörse von Händlern für Händler",
  priceMonthly: 49, // Händler-Flatrate bei monatlicher Zahlung, netto
  priceYearlyMonthly: 39, // pro Monat bei Jahreszahlung, netto (Jahresbetrag = 12 ×)
  founderPrice: 19.9, // dauerhafter Gründerpreis nach der Gratiszeit, netto
  foundingSlots: 100, // so viele Händler erhalten einen Gründerplatz
  foundingFreeMonths: 12, // Gratiszeit für Gründer (muss zur Datenbank-Migration passen)
  supportEmail: "kontakt@example.de",
  company: {
    name: "[Firmenname eintragen]",
    street: "[Straße und Hausnummer]",
    city: "[PLZ Ort]",
    represented: "[Vertretungsberechtigte Person]",
    register: "[Registergericht und Nummer]",
    vatId: "[USt-IdNr.]",
    phone: "[Telefon]",
  },
} as const;

// Öffentliche Adresse: ausdrücklich gesetzt, sonst die Produktionsadresse von Vercel, sonst lokal
export const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");

// Betrag als Euro-Text, z. B. "49 €" oder "19,90 €"
export function euro(n: number) {
  return n.toLocaleString("de-DE", { style: "currency", currency: "EUR", minimumFractionDigits: Number.isInteger(n) ? 0 : 2 });
}
export const priceLabel = () => euro(site.priceMonthly);
