"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAccess } from "@/lib/auth";
import { MAX_IMPORT_ROWS } from "@/lib/import";
import { readMobileDeRow, validDefaults, compactRow, MAX_IMAGES_PER_VEHICLE, type MobileDeVehicle } from "@/lib/import-mobilede";
import { quality, requiredMissing } from "@/lib/quality";
import { notifySavedSearches } from "@/lib/notify";

export type MobileDeOptions = {
  zip: string; // Standort-PLZ (die mobile.de-Datei enthält keinen Standort je Fahrzeug)
  category: string; // Vorgabe, wenn die Fahrzeugklasse fehlt
  b2b: boolean;
  defectsConfirmed: boolean; // "Schäden und Mängel stehen jeweils in der Beschreibung"
  markSold: boolean; // Fahrzeuge früherer mobile.de-Importe, die fehlen, als verkauft markieren
};

export type MobileDeResult = {
  error?: string;
  created?: number;
  updated?: number;
  online?: number;
  drafts?: number;
  sold?: number;
  skipped?: { row: number; reason: string }[];
};

const DAY = 86400000;

// Welche interne Nummern haben bereits ein eigenes Inserat mit Fotos? Für diese lädt der Browser keine Bilder hoch.
export async function mobileDeWithPhotos(externalIds: string[]): Promise<string[]> {
  const s = await requireAccess();
  const ids = (Array.isArray(externalIds) ? externalIds : []).map(String).slice(0, MAX_IMPORT_ROWS);
  if (!ids.length) return [];
  const supabase = await createClient();
  const { data } = await supabase.from("listings").select("external_id, listing_images(count)")
    .eq("dealer_id", s.userId).in("external_id", ids);
  return (data ?? [])
    .filter((l) => ((l.listing_images as unknown as { count: number }[])?.[0]?.count ?? 0) > 0)
    .map((l) => l.external_id as string);
}

// mobile.de-Exportdatei übernehmen. Die Zeilen werden hier verbindlich neu geprüft.
// images: je interne Nummer die bereits hochgeladenen Bildpfade (im eigenen Ordner).
export async function importMobileDe(rows: unknown[][], images: Record<string, string[]>, opts: MobileDeOptions): Promise<MobileDeResult> {
  const s = await requireAccess();
  if (!opts?.b2b) return { error: "Bitte bestätigen Sie den Verkauf ausschließlich an Gewerbetreibende." };
  if (!opts.defectsConfirmed) return { error: "Bitte bestätigen Sie, dass Schäden und Mängel in der Beschreibung stehen." };
  if (!Array.isArray(rows)) return { error: "Ungültige Daten." };
  if (rows.length > MAX_IMPORT_ROWS) return { error: `Höchstens ${MAX_IMPORT_ROWS} Fahrzeuge pro Import. Bitte die Datei aufteilen.` };
  const defaultsError = validDefaults(opts);
  if (defaultsError) return { error: defaultsError };

  const supabase = await createClient();
  const { data: geo } = await supabase.from("plz_geo").select("zip").eq("zip", opts.zip).maybeSingle();
  if (!geo) return { error: `Die PLZ ${opts.zip} ist uns nicht bekannt.` };

  // Nur Bildpfade aus dem eigenen Ordner, im Format der eigenen Uploads
  const ownPath = new RegExp(`^${s.userId}/[0-9a-f-]{36}\\.jpg$`);
  const imagesFor = (id: string) =>
    (Array.isArray(images?.[id]) ? images[id] : []).filter((p) => typeof p === "string" && ownPath.test(p)).slice(0, MAX_IMAGES_PER_VEHICLE);
  const usedPaths = new Set<string>();

  const skipped: { row: number; reason: string }[] = [];
  const vehicles: { row: number; v: MobileDeVehicle }[] = [];
  const fileIds = new Set<string>(); // alle internen Nummern der Datei (auch übersprungene: die sind nicht verkauft)
  const seenVins = new Set<string>();
  rows.forEach((cells, i) => {
    const r = readMobileDeRow(compactRow(Array.isArray(cells) ? cells : []), opts, i + 1);
    if (r.external_id) fileIds.add(r.external_id);
    if (r.error === "leer") return;
    if (r.error || !r.vehicle) { skipped.push({ row: r.row, reason: r.error ?? "unbekannter Fehler" }); return; }
    if (vehicles.some((x) => x.v.external_id === r.vehicle!.external_id)) { skipped.push({ row: r.row, reason: "interne Nummer doppelt in der Datei" }); return; }
    if (r.vehicle.vin && seenVins.has(r.vehicle.vin)) { skipped.push({ row: r.row, reason: "FIN doppelt in der Datei" }); return; }
    if (r.vehicle.vin) seenVins.add(r.vehicle.vin);
    vehicles.push({ row: r.row, v: r.vehicle });
  });

  // Eigene Inserate zuordnen: zuerst über die interne Nummer, dann über die FIN
  type Own = { id: string; external_id: string | null; vin: string | null; status: string; defects: string[]; no_known_defects: boolean; listing_images: { count: number }[] };
  const extIds = vehicles.map((x) => x.v.external_id);
  const vins = vehicles.map((x) => x.v.vin).filter((v): v is string => !!v);
  const sel = "id, external_id, vin, status, defects, no_known_defects, listing_images(count)";
  const [{ data: byExt }, { data: byVin }] = await Promise.all([
    extIds.length ? supabase.from("listings").select(sel).eq("dealer_id", s.userId).in("external_id", extIds) : Promise.resolve({ data: [] }),
    vins.length ? supabase.from("listings").select(sel).eq("dealer_id", s.userId).in("vin", vins).neq("status", "verkauft") : Promise.resolve({ data: [] }),
  ]);
  const ownByExt = new Map((byExt as Own[] ?? []).map((l) => [l.external_id!, l]));
  const ownByVin = new Map((byVin as Own[] ?? []).filter((l) => !l.external_id || !fileIds.has(l.external_id)).map((l) => [l.vin!, l]));

  // Fremde Inserate mit derselben FIN, die gerade online sind
  const { data: foreignRows } = vins.length
    ? await createAdminClient().from("listings").select("vin").in("vin", vins).neq("dealer_id", s.userId)
      .in("status", ["aktiv", "reserviert"]).gt("expires_at", new Date().toISOString())
    : { data: [] as { vin: string }[] };
  const foreign = new Set((foreignRows ?? []).map((f) => f.vin));

  let created = 0, updated = 0, online = 0, drafts = 0;
  const wentOnline: { id: string; title: string; price: number }[] = [];
  const now = new Date();

  for (const { row, v } of vehicles) {
    if (v.vin && foreign.has(v.vin)) { skipped.push({ row, reason: "FIN ist bereits von einem anderen Händler inseriert" }); continue; }
    const own = ownByExt.get(v.external_id) ?? (v.vin ? ownByVin.get(v.vin) : undefined);
    const ownPhotos = own?.listing_images?.[0]?.count ?? 0;
    const newPhotos = ownPhotos > 0 ? [] : imagesFor(v.external_id); // vorhandene Fotos bleiben unangetastet
    const photos = ownPhotos + newPhotos.length;

    const hasChecklist = !!own && (own.defects.length > 0 || own.no_known_defects);
    const qInput = {
      photos, mileage: v.mileage?.toString() ?? "", first_registration: v.first_registration ?? "", fuel: v.fuel ?? "",
      transmission: v.transmission ?? "", power_kw: v.power_kw?.toString() ?? "",
      accident_free: v.accident_free == null ? "" : v.accident_free ? "ja" : "nein",
      defects: own?.defects ?? [], no_known_defects: own?.no_known_defects ?? false, defects_in_description: !hasChecklist,
      color: v.color ?? "", hu_until: v.hu_until ?? "", owners: v.owners?.toString() ?? "", features: v.features,
      description: v.description, damage_notes: v.damage_notes, vin: v.vin ?? "", category: v.category,
    };
    const publishable = requiredMissing(qInput).length === 0;
    const fields = {
      external_id: v.external_id, source: "mobilede",
      category: v.category, make: v.make, model: v.model, first_registration: v.first_registration,
      mileage: v.mileage, fuel: v.fuel, transmission: v.transmission, power_kw: v.power_kw, color: v.color,
      hu_until: v.hu_until, owners: v.owners, accident_free: v.accident_free, service_history: v.service_history,
      roadworthy: v.roadworthy, vin: v.vin, description: v.description, features: v.features, extra: v.extra,
      price: v.price, vat_type: v.vat_type, price_is_net: v.price_is_net, zip: v.zip, city: "",
      quality_score: quality(qInput).score,
      ...(v.damage_notes ? { damage_notes: v.damage_notes } : {}),
    };
    const liveStatus = v.reserved ? "reserviert" : "aktiv";
    const publishFields = { status: liveStatus, defects_in_description: !hasChecklist, created_at: now.toISOString(), expires_at: new Date(now.getTime() + 30 * DAY).toISOString() };

    let listingId: string;
    let published = false;
    if (own) {
      // Entwürfe und verkaufte Fahrzeuge, die wieder im Bestand sind, gehen online, sobald alles da ist
      const reopen = (own.status === "entwurf" || own.status === "verkauft") && publishable;
      const patch: Record<string, unknown> = { ...fields };
      if (reopen) Object.assign(patch, publishFields);
      else if (own.status === "verkauft") patch.status = "entwurf";
      else if (["aktiv", "reserviert"].includes(own.status)) patch.status = liveStatus;
      const { error } = await supabase.from("listings").update(patch).eq("id", own.id).eq("dealer_id", s.userId);
      if (error) { console.error("mobile.de-Import (Aktualisieren):", error.message); skipped.push({ row, reason: "Aktualisieren fehlgeschlagen" }); continue; }
      listingId = own.id;
      published = reopen;
      updated++;
    } else {
      const insert = {
        ...fields, dealer_id: s.userId, b2b_confirmed: true, defects: [], no_known_defects: false,
        ...(publishable ? publishFields : { status: "entwurf", defects_in_description: false }),
      };
      const { data, error } = await supabase.from("listings").insert(insert).select("id").single();
      if (error || !data) { console.error("mobile.de-Import (Anlegen):", error?.message); skipped.push({ row, reason: "Speichern fehlgeschlagen" }); continue; }
      listingId = data.id;
      published = publishable;
      created++;
    }
    if (newPhotos.length) {
      const { error } = await supabase.from("listing_images").insert(newPhotos.map((path, position) => ({ listing_id: listingId, path, position })));
      if (!error) newPhotos.forEach((p) => usedPaths.add(p));
    }
    if (published) { online++; wentOnline.push({ id: listingId, title: `${v.make} ${v.model}`, price: v.price }); }
    else if (!own || own.status === "entwurf" || own.status === "verkauft") drafts++;
  }

  // Abgleich: Die Datei ist der komplette Bestand. Was aus einem früheren mobile.de-Import fehlt, ist verkauft.
  let sold = 0;
  if (opts.markSold) {
    const { data: live } = await supabase.from("listings").select("id, external_id")
      .eq("dealer_id", s.userId).eq("source", "mobilede").in("status", ["aktiv", "reserviert"]);
    const gone = (live ?? []).filter((l) => l.external_id && !fileIds.has(l.external_id)).map((l) => l.id);
    if (gone.length) {
      const { error } = await supabase.from("listings").update({ status: "verkauft" }).in("id", gone).eq("dealer_id", s.userId);
      if (!error) sold = gone.length;
    }
  }

  // Hochgeladene, aber nicht verwendete Bilder wieder entfernen
  const unused = Object.values(images ?? {}).flat().filter((p) => typeof p === "string" && ownPath.test(p) && !usedPaths.has(p));
  if (unused.length) {
    // Sicherheitsnetz: nichts löschen, was an einem Inserat hängt
    const { data: inUse } = await supabase.from("listing_images").select("path").in("path", unused.slice(0, 1000));
    const keep = new Set((inUse ?? []).map((i) => i.path));
    const remove = unused.filter((p) => !keep.has(p));
    if (remove.length) await createAdminClient().storage.from("fahrzeugbilder").remove(remove);
  }

  for (const l of wentOnline.slice(0, 100)) await notifySavedSearches(l.id, l.title, l.price);

  revalidatePath("/meine-inserate");
  revalidatePath("/suche");
  skipped.sort((a, b) => a.row - b.row);
  return { created, updated, online, drafts, sold, skipped };
}
