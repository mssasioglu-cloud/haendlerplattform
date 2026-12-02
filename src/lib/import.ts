// Bestandsimport: Spalten erkennen und Werte aus beliebigen Händlertabellen einlesen.
// Wird im Browser (Vorschau) und auf dem Server (verbindliche Prüfung) gleichermaßen benutzt.
import { CATEGORIES, FUELS, TRANSMISSIONS, COLORS } from "@/lib/vehicle";
import { isValidVin, normalizeVin, vinRequired } from "@/lib/vin";

export const MAX_IMPORT_ROWS = 500;

export type ImportField =
  | "make" | "model" | "variant" | "vin" | "first_registration" | "mileage" | "price" | "fuel" | "transmission"
  | "power_kw" | "power_ps" | "color" | "hu_until" | "owners" | "accident_free" | "description" | "zip" | "category";

export const IMPORT_FIELDS: { key: ImportField; label: string; synonyms: string[] }[] = [
  { key: "make", label: "Marke", synonyms: ["marke", "hersteller", "fabrikat", "make", "brand"] },
  { key: "model", label: "Modell", synonyms: ["modell", "model", "modellname", "baureihe"] },
  { key: "variant", label: "Variante / Ausführung", synonyms: ["variante", "ausfuehrung", "ausstattungslinie", "version", "modellbezeichnung", "typ", "modellvariante", "zusatz"] },
  { key: "vin", label: "FIN", synonyms: ["fin", "fahrgestellnummer", "vin", "fahrzeugidentnummer", "fahrzeugidentifikationsnummer", "fgnr", "fahrgestellnr"] },
  { key: "first_registration", label: "Erstzulassung", synonyms: ["erstzulassung", "ez", "erstzul", "erstzulassungsdatum", "firstregistration", "zulassung"] },
  { key: "mileage", label: "Kilometerstand", synonyms: ["kilometerstand", "km", "kmstand", "kilometer", "laufleistung", "mileage", "tachostand"] },
  { key: "price", label: "Preis (€)", synonyms: ["preis", "haendlerpreis", "hp", "vk", "vkpreis", "verkaufspreis", "ekpreis", "price", "preisbrutto", "preisnetto", "angebotspreis"] },
  { key: "fuel", label: "Kraftstoff", synonyms: ["kraftstoff", "kraftstoffart", "fuel", "antrieb", "treibstoff"] },
  { key: "transmission", label: "Getriebe", synonyms: ["getriebe", "getriebeart", "schaltung", "transmission"] },
  { key: "power_kw", label: "Leistung (kW)", synonyms: ["kw", "leistungkw", "leistung", "power"] },
  { key: "power_ps", label: "Leistung (PS)", synonyms: ["ps", "leistungps"] },
  { key: "color", label: "Farbe", synonyms: ["farbe", "aussenfarbe", "color", "lackfarbe"] },
  { key: "hu_until", label: "HU bis", synonyms: ["hu", "tuev", "tuv", "hubis", "huau", "hauptuntersuchung", "tuevbis"] },
  { key: "owners", label: "Vorbesitzer", synonyms: ["vorbesitzer", "halter", "anzahlhalter", "fahrzeughalter", "owners"] },
  { key: "accident_free", label: "Unfallfrei", synonyms: ["unfallfrei", "unfall", "unfallfahrzeug"] },
  { key: "description", label: "Beschreibung", synonyms: ["beschreibung", "bemerkung", "bemerkungen", "notiz", "kommentar", "description", "text"] },
  { key: "zip", label: "Standort-PLZ", synonyms: ["plz", "standort", "standortplz", "postleitzahl", "zip"] },
  { key: "category", label: "Fahrzeugart", synonyms: ["fahrzeugart", "kategorie", "fahrzeugtyp", "category", "art"] },
];

export type Mapping = (ImportField | "")[]; // je Tabellenspalte das Zielfeld oder "" für ignorieren

export type ImportSettings = {
  category: string; // Vorgabe, wenn keine Spalte "Fahrzeugart" vorhanden oder leer
  vat_type: "differenz" | "ausweisbar";
  price_is_net: boolean;
  zip: string; // Vorgabe-PLZ
};

export type ImportedVehicle = {
  category: string; make: string; model: string; variant: string; vin: string | null;
  first_registration: string | null; mileage: number | null; price: number; fuel: string | null;
  transmission: string | null; power_kw: number | null; color: string | null; hu_until: string | null;
  owners: number | null; accident_free: boolean | null; description: string; zip: string;
};

export type RowResult = { row: number; vehicle?: ImportedVehicle; error?: string };

const norm = (s: string) =>
  s.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9]/g, "");

// Spaltenköpfe automatisch zuordnen; jedes Feld höchstens einmal
export function autoMap(headers: string[]): Mapping {
  const used = new Set<ImportField>();
  return headers.map((h) => {
    const n = norm(String(h ?? ""));
    if (!n) return "";
    let hit = IMPORT_FIELDS.find((f) => !used.has(f.key) && f.synonyms.includes(n));
    // "Leistung (PS)" oder "Preis brutto in EUR": Teilübereinstimmung am Wortanfang
    if (!hit) hit = IMPORT_FIELDS.find((f) => !used.has(f.key) && f.synonyms.some((syn) => syn.length >= 3 && n.startsWith(syn)));
    if (hit && n.startsWith("leistung") && n.includes("ps")) hit = IMPORT_FIELDS.find((f) => f.key === "power_ps");
    if (!hit || used.has(hit.key)) return "";
    used.add(hit.key);
    return hit.key;
  });
}

type Cell = string | number | boolean | Date | null | undefined;
const text = (v: Cell) => (v == null ? "" : v instanceof Date ? v.toISOString() : String(v)).trim();

// "98.000", "98000 km", "11.900,00 €", 11900 → Ganzzahl
export function parseNumber(v: Cell): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v) : null;
  let s = text(v).replace(/[^\d.,-]/g, "");
  if (!s) return null;
  if (/,\d{1,2}$/.test(s)) s = s.slice(0, s.lastIndexOf(",")); // Nachkommastellen (deutsch)
  else if (/\.\d{1,2}$/.test(s) && !/\.\d{3}/.test(s)) s = s.slice(0, s.lastIndexOf(".")); // Nachkommastellen (englisch)
  const n = Number.parseInt(s.replace(/[.,]/g, ""), 10);
  return Number.isFinite(n) ? n : null;
}

// Monat/Jahr in verschiedenen Schreibweisen → "YYYY-MM-01"
export function parseMonth(v: Cell): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return `${v.getUTCFullYear()}-${String(v.getUTCMonth() + 1).padStart(2, "0")}-01`;
  }
  if (typeof v === "number" && v > 20000 && v < 80000) {
    // Excel-Seriennummer (Tage seit 1899-12-30)
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
  }
  const s = text(v);
  let m = s.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?/); // 2018-05 / 2018-05-01
  if (m) return ym(+m[1], +m[2]);
  m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/); // 01.05.2018
  if (m) return ym(+m[3], +m[2]);
  m = s.match(/^(\d{1,2})[./-](\d{4})$/); // 05/2018, 05.2018
  if (m) return ym(+m[2], +m[1]);
  m = s.match(/^(\d{1,2})[./-](\d{2})$/); // 05/18
  if (m) return ym(2000 + +m[2] > new Date().getFullYear() + 1 ? 1900 + +m[2] : 2000 + +m[2], +m[1]);
  m = s.match(/^(\d{4})$/); // nur Jahr
  if (m) return ym(+m[1], 1);
  return null;
}
function ym(y: number, mo: number) {
  if (y < 1900 || y > 2100 || mo < 1 || mo > 12) return null;
  return `${y}-${String(mo).padStart(2, "0")}-01`;
}

function parseFuel(v: Cell): string | null {
  const n = norm(text(v));
  if (!n) return null;
  if (/pluginhybrid|phev|plugin/.test(n)) return "Plug-in-Hybrid";
  if (/hybrid|hev|mildhybrid/.test(n)) return "Hybrid";
  if (/elektro|electric|^ev$|^bev$|strom/.test(n)) return "Elektro";
  if (/diesel|tdi|cdi|dci|hdi|crdi|^d$/.test(n)) return "Diesel";
  if (/lpg|autogas/.test(n)) return "Autogas (LPG)";
  if (/cng|erdgas/.test(n)) return "Erdgas (CNG)";
  if (/benzin|super|otto|petrol|gasoline|e10|^b$/.test(n)) return "Benzin";
  return FUELS.includes("Sonstige") ? "Sonstige" : null;
}

function parseTransmission(v: Cell): string | null {
  const n = norm(text(v));
  if (!n) return null;
  if (/halbautomat|semi|sequenz/.test(n)) return "Halbautomatik";
  if (/automat|auto|dsg|tiptronic|steptronic|cvt|dct|stronic|edc|^a$/.test(n)) return "Automatik";
  if (/schalt|manuell|manual|handschalt|^m$|^s$/.test(n)) return "Schaltgetriebe";
  return TRANSMISSIONS.includes(text(v)) ? text(v) : null;
}

function parseBool(v: Cell): boolean | null {
  if (typeof v === "boolean") return v;
  const n = norm(text(v));
  if (!n) return null;
  if (["ja", "j", "x", "yes", "y", "true", "1", "wahr", "unfallfrei"].includes(n)) return true;
  if (["nein", "n", "no", "false", "0", "falsch", "unfall"].includes(n)) return false;
  return null;
}

export function parseCategory(v: Cell): string | null {
  const n = norm(text(v));
  if (!n) return null;
  const direct = CATEGORIES.find((c) => c.value === n || norm(c.label) === n);
  if (direct) return direct.value;
  if (/pkw|auto|limousine|kombi|suv|cabrio|kleinwagen|coupe|van/.test(n)) return "pkw";
  if (/transporter|nutzfahrzeug|kastenwagen|pritsche|lieferwagen/.test(n)) return "transporter";
  if (/motorrad|roller|bike|krad/.test(n)) return "motorrad";
  if (/wohnmobil|wohnwagen|camper|reisemobil/.test(n)) return "wohnmobil";
  if (/lkw|truck|sattelzug/.test(n)) return "lkw";
  return null;
}

export function parseColor(v: Cell): string | null {
  const s = text(v);
  if (!s) return null;
  const hit = COLORS.find((c) => norm(c) === norm(s) || norm(s).startsWith(norm(c)));
  return hit ?? "Sonstige";
}

// Eine Tabellenzeile in ein Fahrzeug übersetzen; liefert Fehlertext, wenn Pflichtangaben fehlen
export function readRow(cells: Cell[], mapping: Mapping, settings: ImportSettings, rowNumber: number): RowResult {
  const get = (f: ImportField): Cell => {
    const i = mapping.indexOf(f);
    return i >= 0 ? cells[i] : null;
  };
  if (cells.every((c) => text(c) === "")) return { row: rowNumber, error: "leer" };
  if (cells.some((c) => norm(text(c)).startsWith("beispielzeile"))) return { row: rowNumber, error: "Beispielzeile aus der Vorlage" };

  const category = parseCategory(get("category")) ?? settings.category;
  const make = text(get("make")).slice(0, 60);
  const model = text(get("model")).slice(0, 80);
  const price = parseNumber(get("price"));
  const vinRaw = normalizeVin(text(get("vin")));
  const zipCell = text(get("zip")).match(/\d{5}/)?.[0];
  const zip = zipCell ?? settings.zip;
  const ps = parseNumber(get("power_ps"));
  const kw = parseNumber(get("power_kw")) ?? (ps != null ? Math.round(ps * 0.7355) : null);
  const mileage = parseNumber(get("mileage"));
  const owners = parseNumber(get("owners"));

  const missing: string[] = [];
  if (!make) missing.push("Marke");
  if (!model) missing.push("Modell");
  if (!price || price < 1 || price > 10_000_000) missing.push("Preis");
  if (vinRequired(category) && !isValidVin(vinRaw)) missing.push(vinRaw ? "gültige FIN (17 Zeichen)" : "FIN");
  if (!/^\d{5}$/.test(zip)) missing.push("PLZ");
  if (missing.length) return { row: rowNumber, error: `fehlt: ${missing.join(", ")}` };

  return {
    row: rowNumber,
    vehicle: {
      category, make, model,
      variant: text(get("variant")).slice(0, 120),
      vin: vinRaw && isValidVin(vinRaw) ? vinRaw : null,
      first_registration: parseMonth(get("first_registration")),
      mileage: mileage != null && mileage >= 0 && mileage <= 5_000_000 ? mileage : null,
      price: price!,
      fuel: parseFuel(get("fuel")),
      transmission: parseTransmission(get("transmission")),
      power_kw: kw != null && kw > 0 && kw <= 2000 ? kw : null,
      color: parseColor(get("color")),
      hu_until: parseMonth(get("hu_until")),
      owners: owners != null && owners >= 0 && owners <= 50 ? owners : null,
      accident_free: parseBool(get("accident_free")),
      description: text(get("description")).slice(0, 6000),
      zip,
    },
  };
}

export function validSettings(s: ImportSettings): string | null {
  if (!CATEGORIES.some((c) => c.value === s.category)) return "Bitte eine Fahrzeugart wählen.";
  if (!["differenz", "ausweisbar"].includes(s.vat_type)) return "Bitte die Besteuerung wählen.";
  if (!/^\d{5}$/.test(s.zip)) return "Bitte eine gültige Standort-PLZ angeben.";
  return null;
}
