// Vorlage für den Bestandsimport: CSV mit Semikolon und UTF-8-BOM, damit Excel Umlaute richtig anzeigt.
// Die Beispielzeilen werden beim Import automatisch übersprungen.
const HEADERS = [
  "Fahrzeugart", "Marke", "Modell", "Variante", "FIN", "Erstzulassung", "Kilometerstand", "Preis", "Kraftstoff",
  "Getriebe", "Leistung (kW)", "Farbe", "HU bis", "Vorbesitzer", "Unfallfrei", "Beschreibung", "PLZ",
];
const EXAMPLES = [
  ["Pkw", "Volkswagen", "Golf", "2.0 TDI Highline", "BEISPIELZEILE", "05/2018", "98000", "11900", "Diesel",
    "Schaltgetriebe", "110", "Silber", "04/2027", "2", "ja", "Beispielzeile – bitte überschreiben", ""],
  ["Transporter", "Mercedes-Benz", "Sprinter", "316 CDI Kasten", "BEISPIELZEILE", "11/2019", "121000", "18800",
    "Diesel", "Schaltgetriebe", "120", "Weiß", "", "1", "nein", "Beispielzeile – bitte überschreiben", ""],
];

export function GET() {
  const esc = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const csv = [HEADERS, ...EXAMPLES].map((r) => r.map(esc).join(";")).join("\r\n");
  return new Response("﻿" + csv + "\r\n", {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="haendlerdeal-bestand-vorlage.csv"',
    },
  });
}
