// mobile.de-Exportdatei (CSV-Upload-Schnittstelle) einlesen. Fast alle Händlerprogramme (DMS) können
// den Bestand in diesem Format ausgeben. Feste Spaltenpositionen, keine Kopfzeile, Semikolon,
// Zeichensatz ISO-8859-15. Grundlage: offizielle Beschreibung "mobile.de API – Upload-Schnittstelle CSV".
// Wird im Browser (Vorschau) und auf dem Server (verbindliche Prüfung) gleichermaßen benutzt.
import { ALL_MAKES, CATEGORIES, EXTRA_FIELDS } from "@/lib/vehicle";
import { isValidVin, normalizeVin, vinRequired } from "@/lib/vin";
import { parseCategory, parseColor, parseMonth, type ImportedVehicle } from "@/lib/import";

// Spaltenpositionen (0-basiert) laut Formatbeschreibung
export const COL = {
  interne_nummer: 1, kategorie: 2, marke: 3, modell: 4, leistung: 5, hu: 6, ez: 8, kilometer: 9, preis: 10,
  mwst: 11, vin: 14, beschaedigt: 15, farbe: 16, klima: 17, haendlerpreis: 23, bemerkung: 25, bild_id: 26,
  mwstsatz: 29, leichtmetall: 31, anhaengerkupplung: 34, navi: 37, schiebedach: 38, allrad: 41, tueren: 42,
  scheckheft: 46, ccm: 52, nutzlast: 54, gesamtgewicht: 55, sitze: 60, achsen: 63, tempomat: 64,
  standheizung: 65, reserviert: 94, xenon: 100, sitzheizung: 101, einparkhilfe: 103, kraftstoff: 109,
  getriebe: 110, schlafplaetze: 139, laenge: 140, vorbesitzer: 158, sportpaket: 173, bluetooth: 174,
  elektr_sitze: 177, headup: 178, panorama: 185, isofix: 186, nichtraucher: 194, unfall: 196,
  fahrtauglich: 197, pdc_vorne: 199, pdc_hinten: 200, kamera: 201, plugin_hybrid: 206,
} as const;

// Kürzeste Zeile, die wir als mobile.de-Datensatz akzeptieren (bis einschließlich "unfallfahrzeug")
const MIN_FIELDS = COL.unfall + 1;
export const MAX_IMAGES_PER_VEHICLE = 15; // mehr nimmt auch mobile.de nicht an
const EXTERNAL_ID = /^[A-Za-z0-9_-]{1,40}$/;

export type MobileDeVehicle = ImportedVehicle & {
  external_id: string;
  image_key: string; // Bilder heißen <image_key>_1.jpg … _15.jpg
  vat_type: "ausweisbar" | "differenz";
  price_is_net: boolean;
  features: string[];
  extra: Record<string, string>;
  service_history: boolean | null;
  roadworthy: boolean;
  damage_notes: string;
  reserved: boolean;
};
export type MobileDeRow = { row: number; external_id?: string; vehicle?: MobileDeVehicle; error?: string };

const t = (cells: string[], i: number) => String(cells[i] ?? "").trim();
const flag = (cells: string[], i: number) => t(cells, i) === "1";
const int = (s: string) => (/^\d+$/.test(s) ? Number.parseInt(s, 10) : null);

// Erkennung: keine Kopfzeile, sehr viele Spalten, Spalte B ist eine interne Nummer, Spalte D eine Marke
export function isMobileDeFormat(rows: unknown[][]): boolean {
  const data = rows.filter((r) => r.some((c) => String(c ?? "").trim() !== ""));
  if (data.length === 0) return false;
  return data.slice(0, 5).every((r) => {
    const cells = r.map((c) => String(c ?? "").trim());
    return cells.length >= MIN_FIELDS && EXTERNAL_ID.test(cells[COL.interne_nummer]) && cells[COL.marke] !== ""
      && /^\d*$/.test(cells[COL.kilometer]) && /^\d*([.,]\d+)?$/.test(cells[COL.preis]);
  });
}

// Fahrzeugklasse "Car.Cabrio" → unsere Fahrzeugart. Ältere Dateien liefern nur die Kategorie ("Limousine").
export function mobileDeCategory(v: string): string | null {
  const cls = v.includes(".") ? v.split(".")[0] : v;
  const byClass: Record<string, string> = {
    Car: "pkw", VanUpTo7500: "transporter", Motorbike: "motorrad", Motorhome: "wohnmobil",
    TruckOver7500: "lkw", SemiTrailerTruck: "lkw", Bus: "lkw",
    Trailer: "sonstiges", SemiTrailer: "sonstiges", AgriculturalVehicle: "sonstiges",
    ConstructionMachine: "sonstiges", ForkliftTruck: "sonstiges", EBike: "sonstiges",
  };
  return byClass[cls] ?? parseCategory(v);
}

// mobile.de-Markenschlüssel ("MERCEDES-BENZ", "VW") → übliche Schreibweise
const MAKE_ALIASES: Record<string, string> = {
  VW: "Volkswagen", "ROLLS ROYCE": "Rolls-Royce", DS: "DS Automobiles", ANDERE: "Andere", CITROEN: "Citroën",
};
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export function mobileDeMake(v: string): string {
  const s = v.trim();
  if (MAKE_ALIASES[s.toUpperCase()]) return MAKE_ALIASES[s.toUpperCase()];
  const known = ALL_MAKES.find((m) => key(m) === key(s.normalize("NFD").replace(/[̀-ͯ]/g, "")));
  if (known) return known;
  if (s !== s.toUpperCase()) return s;
  return s.split(/(\s+|-)/).map((w) => (w.length <= 3 ? w : w[0] + w.slice(1).toLowerCase())).join("");
}

// Formatierte Beschreibung (Creole-Syntax von mobile.de) in Klartext mit Zeilenumbrüchen
export function mobileDeText(v: string): string {
  return v
    .replace(/\s*----\s*/g, "\n")
    .replace(/\s*\\\\\s*/g, "\n")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/^\s*\*\s+/gm, "• ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Preis: ein Dezimaltrennzeichen, kein Tausendertrennzeichen
function price(v: string): number | null {
  if (!/^\d+([.,]\d+)?$/.test(v)) return null;
  const n = Math.round(Number.parseFloat(v.replace(",", ".")));
  return n >= 1 && n <= 10_000_000 ? n : null;
}

const FUEL: Record<string, string> = {
  "1": "Benzin", "2": "Diesel", "3": "Autogas (LPG)", "4": "Erdgas (CNG)", "6": "Elektro", "7": "Hybrid",
  "10": "Hybrid", "0": "Sonstige", "8": "Sonstige", "9": "Sonstige", "11": "Sonstige",
};
const GEAR: Record<string, string> = { "1": "Schaltgetriebe", "2": "Halbautomatik", "3": "Automatik" };

// Ausstattungs-Kennzeichen (0/1) → unsere Ausstattungsmerkmale
const FEATURE_FLAGS: [number, string][] = [
  [COL.sitzheizung, "Sitzheizung"], [COL.tempomat, "Tempomat"], [COL.standheizung, "Standheizung"],
  [COL.elektr_sitze, "Elektr. Sitze"], [COL.panorama, "Panoramadach"], [COL.schiebedach, "Schiebedach"],
  [COL.navi, "Navigationssystem"], [COL.bluetooth, "Bluetooth"], [COL.headup, "Head-up-Display"],
  [COL.kamera, "Rückfahrkamera"], [COL.xenon, "Xenon"], [COL.isofix, "Isofix"],
  [COL.anhaengerkupplung, "Anhängerkupplung"], [COL.allrad, "Allrad"], [COL.leichtmetall, "Leichtmetallfelgen"],
  [COL.sportpaket, "Sportpaket"], [COL.nichtraucher, "Nichtraucherfahrzeug"], [COL.scheckheft, "Scheckheftgepflegt"],
];

export function readMobileDeRow(raw: unknown[], defaults: { zip: string; category: string }, rowNumber: number): MobileDeRow {
  const cells = raw.map((c) => String(c ?? ""));
  if (cells.every((c) => c.trim() === "")) return { row: rowNumber, error: "leer" };
  const external_id = t(cells, COL.interne_nummer);
  if (cells.length < MIN_FIELDS) return { row: rowNumber, external_id, error: "unvollständige Zeile (zu wenige Spalten)" };
  if (!EXTERNAL_ID.test(external_id)) return { row: rowNumber, error: "interne Nummer fehlt oder enthält ungültige Zeichen" };

  const category = mobileDeCategory(t(cells, COL.kategorie)) ?? defaults.category;
  const make = mobileDeMake(t(cells, COL.marke)).slice(0, 60);
  const model = t(cells, COL.modell).slice(0, 80);
  // Für den Handel unter Händlern zählt der Händlerpreis; fehlt er, gilt der normale Preis
  const p = price(t(cells, COL.haendlerpreis)) ?? price(t(cells, COL.preis));
  const vinRaw = normalizeVin(t(cells, COL.vin));
  const zip = defaults.zip;

  const missing: string[] = [];
  if (!make) missing.push("Marke");
  if (!model) missing.push("Modell");
  if (!p) missing.push("Preis");
  if (vinRequired(category) && !isValidVin(vinRaw)) missing.push(vinRaw ? "gültige FIN (17 Zeichen)" : "FIN");
  if (!/^\d{5}$/.test(zip)) missing.push("PLZ");
  if (missing.length) return { row: rowNumber, external_id, error: `fehlt: ${missing.join(", ")}` };

  // MwSt.: 0 = ausweisbar, 1 = nicht ausweisbar. Netto nur, wenn ausweisbar und ein MwSt.-Satz angegeben ist.
  const ausweisbar = t(cells, COL.mwst) === "0";
  const kw = int(t(cells, COL.leistung));
  const km = int(t(cells, COL.kilometer));
  const owners = int(t(cells, COL.vorbesitzer));
  const unfall = t(cells, COL.unfall);
  const scheckheft = t(cells, COL.scheckheft);
  const fuelCode = t(cells, COL.kraftstoff);
  const fuel = fuelCode === "7" && flag(cells, COL.plugin_hybrid) ? "Plug-in-Hybrid" : FUEL[fuelCode] ?? null;

  const features = FEATURE_FLAGS.filter(([i]) => flag(cells, i)).map(([, f]) => f);
  const klima = t(cells, COL.klima);
  if (klima === "1") features.unshift("Klimaanlage");
  if (klima === "2") features.unshift("Klimaautomatik");
  if (flag(cells, COL.einparkhilfe) || flag(cells, COL.pdc_vorne) || flag(cells, COL.pdc_hinten)) features.push("Einparkhilfe");

  const extraSource: Record<string, string> = {
    tueren: t(cells, COL.tueren), sitze: t(cells, COL.sitze), nutzlast: t(cells, COL.nutzlast),
    gesamtgewicht: t(cells, COL.gesamtgewicht), hubraum: t(cells, COL.ccm), achsen: t(cells, COL.achsen),
    schlafplaetze: t(cells, COL.schlafplaetze),
    laenge: int(t(cells, COL.laenge)) ? (int(t(cells, COL.laenge))! / 1000).toFixed(2).replace(".", ",") : "",
  };
  const extra = Object.fromEntries((EXTRA_FIELDS[category] ?? [])
    .map((f) => [f.key, extraSource[f.key] ?? ""])
    .filter(([, v]) => /^\d+(,\d+)?$/.test(v) && v !== "0"));

  const notes: string[] = [];
  if (flag(cells, COL.beschaedigt)) notes.push("Im Händlerprogramm als beschädigtes Fahrzeug gekennzeichnet.");
  const roadworthy = t(cells, COL.fahrtauglich) !== "0" || !flag(cells, COL.beschaedigt);
  if (!roadworthy) notes.push("Nicht fahrbereit.");

  return {
    row: rowNumber,
    external_id,
    vehicle: {
      external_id,
      image_key: t(cells, COL.bild_id) || external_id,
      category, make, model, variant: "",
      vin: vinRaw && isValidVin(vinRaw) ? vinRaw : null,
      first_registration: parseMonth(t(cells, COL.ez)),
      mileage: km != null && km <= 5_000_000 ? km : null,
      price: p!,
      vat_type: ausweisbar ? "ausweisbar" : "differenz",
      price_is_net: ausweisbar && t(cells, COL.mwstsatz) !== "",
      fuel,
      transmission: GEAR[t(cells, COL.getriebe)] ?? null,
      power_kw: kw != null && kw > 0 && kw <= 2000 ? kw : null,
      color: parseColor(t(cells, COL.farbe)),
      hu_until: parseMonth(t(cells, COL.hu)),
      owners: owners != null && owners <= 50 ? owners : null,
      accident_free: unfall === "1" ? false : unfall === "0" ? true : null,
      service_history: scheckheft === "1" ? true : null,
      roadworthy,
      damage_notes: notes.join(" "),
      description: mobileDeText(t(cells, COL.bemerkung)).slice(0, 6000),
      features: [...new Set(features)],
      extra,
      reserved: flag(cells, COL.reserviert),
      zip,
    },
  };
}

// Bilddateien eines Fahrzeugs aus der ZIP-Datei: <key>_1.jpg oder <key>_01.jpg bis _15, sortiert nach Nummer
export function imagesFor(imageKey: string, fileNames: string[]): string[] {
  if (imageKey === "delete-images") return [];
  const wanted = imageKey.toLowerCase();
  const hits: { n: number; name: string }[] = [];
  for (const name of fileNames) {
    const base = name.split("/").pop()!.toLowerCase();
    const m = base.match(/^(.+)_(\d{1,2})\.(jpe?g|png|webp)$/);
    if (!m || m[1] !== wanted) continue;
    const n = Number(m[2]);
    if (n >= 1 && n <= MAX_IMAGES_PER_VEHICLE && !hits.some((h) => h.n === n)) hits.push({ n, name });
  }
  return hits.sort((a, b) => a.n - b.n).map((h) => h.name);
}

export function validDefaults(d: { zip: string; category: string }): string | null {
  if (!CATEGORIES.some((c) => c.value === d.category)) return "Bitte eine Fahrzeugart wählen.";
  if (!/^\d{5}$/.test(d.zip)) return "Bitte eine gültige Standort-PLZ angeben.";
  return null;
}

// Nur die ausgewerteten Spalten behalten (kleinere Übertragung an den Server)
const USED = new Set<number>(Object.values(COL));
const ROW_LENGTH = Math.max(...USED) + 1;
export function compactRow(cells: unknown[]): string[] {
  return Array.from({ length: Math.max(ROW_LENGTH, MIN_FIELDS) }, (_, i) =>
    USED.has(i) && i < cells.length ? String(cells[i] ?? "").slice(0, 6000) : "");
}
