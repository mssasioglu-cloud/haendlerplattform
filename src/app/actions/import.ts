"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAccess } from "@/lib/auth";
import { readRow, validSettings, MAX_IMPORT_ROWS, type ImportSettings, type Mapping, type ImportedVehicle } from "@/lib/import";
import { quality } from "@/lib/quality";

type Cell = string | number | boolean | null;
export type ImportResult = {
  error?: string;
  created?: number;
  updated?: number;
  skipped?: { row: number; reason: string }[];
};

// Bestand importieren: Die Zeilen werden hier verbindlich neu geprüft, nichts aus dem Browser wird ungeprüft übernommen.
// Neue Fahrzeuge werden Entwürfe; vorhandene eigene Inserate mit gleicher FIN werden aktualisiert.
export async function importListings(rows: Cell[][], mapping: Mapping, settings: ImportSettings, b2b: boolean): Promise<ImportResult> {
  const s = await requireAccess();
  if (!b2b) return { error: "Bitte bestätigen Sie den Verkauf ausschließlich an Gewerbetreibende." };
  if (!Array.isArray(rows) || !Array.isArray(mapping)) return { error: "Ungültige Daten." };
  if (rows.length > MAX_IMPORT_ROWS) return { error: `Höchstens ${MAX_IMPORT_ROWS} Fahrzeuge pro Import. Bitte die Datei aufteilen.` };
  const settingsError = validSettings(settings);
  if (settingsError) return { error: settingsError };

  const supabase = await createClient();
  const zips = new Set<string>();
  const skipped: { row: number; reason: string }[] = [];
  const vehicles: { row: number; v: ImportedVehicle }[] = [];
  const seenVins = new Set<string>();
  rows.forEach((cells, i) => {
    const safe = (Array.isArray(cells) ? cells : []).slice(0, 200).map((c) =>
      typeof c === "string" ? c.slice(0, 6000) : typeof c === "number" || typeof c === "boolean" ? c : null);
    const r = readRow(safe, mapping, settings, i + 2);
    if (r.error === "leer") return;
    if (r.error || !r.vehicle) { skipped.push({ row: r.row, reason: r.error ?? "unbekannter Fehler" }); return; }
    if (r.vehicle.vin && seenVins.has(r.vehicle.vin)) { skipped.push({ row: r.row, reason: "FIN doppelt in der Datei" }); return; }
    if (r.vehicle.vin) seenVins.add(r.vehicle.vin);
    zips.add(r.vehicle.zip);
    vehicles.push({ row: r.row, v: r.vehicle });
  });
  if (vehicles.length === 0) return { created: 0, updated: 0, skipped };

  // Unbekannte PLZ aussortieren (die Datenbank ermittelt daraus Ort und Koordinaten)
  const { data: knownZips } = await supabase.from("plz_geo").select("zip").in("zip", [...zips]);
  const zipOk = new Set((knownZips ?? []).map((z) => z.zip));

  // Vorhandene Inserate mit denselben FIN: eigene werden aktualisiert, fremde aktive übersprungen
  const vins = vehicles.map((x) => x.v.vin).filter((v): v is string => !!v);
  const { data: existing } = vins.length
    ? await createAdminClient().from("listings").select("id, vin, dealer_id, status, expires_at").in("vin", vins).neq("status", "verkauft")
    : { data: [] as { id: string; vin: string; dealer_id: string; status: string; expires_at: string }[] };
  const now = Date.now();
  const own = new Map<string, string>();
  const foreign = new Set<string>();
  for (const e of existing ?? []) {
    if (e.dealer_id === s.userId) own.set(e.vin, e.id);
    else if (["aktiv", "reserviert"].includes(e.status) && new Date(e.expires_at).getTime() > now) foreign.add(e.vin);
  }

  const toInsert: Record<string, unknown>[] = [];
  let updated = 0;
  for (const { row, v } of vehicles) {
    if (!zipOk.has(v.zip)) { skipped.push({ row, reason: `PLZ ${v.zip} unbekannt` }); continue; }
    if (v.vin && foreign.has(v.vin)) { skipped.push({ row, reason: "FIN ist bereits von einem anderen Händler inseriert" }); continue; }
    const base = {
      category: v.category, make: v.make, model: v.model, variant: v.variant, first_registration: v.first_registration,
      mileage: v.mileage, fuel: v.fuel, transmission: v.transmission, power_kw: v.power_kw, color: v.color,
      hu_until: v.hu_until, owners: v.owners, price: v.price, vat_type: settings.vat_type,
      price_is_net: settings.vat_type === "ausweisbar" && settings.price_is_net, zip: v.zip, city: "",
    };
    const ownId = v.vin ? own.get(v.vin) : undefined;
    if (ownId) {
      // Aktualisieren: Fotos, Mängel, Status und Beschreibung bleiben, nur gelieferte Werte werden überschrieben
      const patch = Object.fromEntries(Object.entries(base).filter(([, val]) => val !== null && val !== ""));
      if (v.accident_free != null) Object.assign(patch, { accident_free: v.accident_free });
      const { error } = await supabase.from("listings").update(patch).eq("id", ownId).eq("dealer_id", s.userId);
      if (error) skipped.push({ row, reason: "Aktualisieren fehlgeschlagen" }); else updated++;
      continue;
    }
    const q = quality({
      photos: 0, mileage: v.mileage?.toString() ?? "", first_registration: v.first_registration ?? "", fuel: v.fuel ?? "",
      transmission: v.transmission ?? "", power_kw: v.power_kw?.toString() ?? "",
      accident_free: v.accident_free == null ? "" : v.accident_free ? "ja" : "nein", defects: [], no_known_defects: false,
      color: v.color ?? "", hu_until: v.hu_until ?? "", owners: v.owners?.toString() ?? "", features: [],
      description: v.description, damage_notes: "", vin: v.vin ?? "", category: v.category,
    });
    toInsert.push({
      ...base, dealer_id: s.userId, vin: v.vin, description: v.description, accident_free: v.accident_free,
      status: "entwurf", source: "tabelle", quality_score: q.score, b2b_confirmed: true, _row: row,
    });
  }

  let created = 0;
  for (let i = 0; i < toInsert.length; i += 100) {
    const chunk = toInsert.slice(i, i + 100);
    const { error } = await supabase.from("listings").insert(chunk.map(({ _row, ...r }) => { void _row; return r; }));
    if (error) {
      console.error("Import fehlgeschlagen:", error.message);
      chunk.forEach((c) => skipped.push({ row: c._row as number, reason: "Speichern fehlgeschlagen" }));
    } else created += chunk.length;
  }

  revalidatePath("/meine-inserate");
  revalidatePath("/suche");
  skipped.sort((a, b) => a.row - b.row);
  return { created, updated, skipped };
}

// Alle eigenen Entwürfe löschen (z. B. nach einem fehlerhaften Import)
export async function deleteDrafts(fd: FormData) {
  const s = await requireAccess();
  if (fd.get("confirm") !== "1") return;
  const supabase = await createClient();
  const { data: drafts } = await supabase.from("listings").select("id").eq("dealer_id", s.userId).eq("status", "entwurf");
  const ids = (drafts ?? []).map((d) => d.id);
  if (ids.length) {
    const { data: imgs } = await supabase.from("listing_images").select("path").in("listing_id", ids);
    if (imgs?.length) await createAdminClient().storage.from("fahrzeugbilder").remove(imgs.map((i) => i.path));
    await supabase.from("listings").delete().in("id", ids).eq("dealer_id", s.userId).eq("status", "entwurf");
  }
  revalidatePath("/meine-inserate");
}
