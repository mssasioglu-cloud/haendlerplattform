"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { unzipSync } from "fflate";
import { createClient } from "@/lib/supabase/client";
import { shrink } from "@/lib/images";
import { readMobileDeRow, imagesFor, compactRow } from "@/lib/import-mobilede";
import { requiredMissing } from "@/lib/quality";
import { CATEGORIES } from "@/lib/vehicle";
import { importMobileDe, mobileDeWithPhotos, type MobileDeResult } from "@/app/actions/import-mobilede";

// Import einer mobile.de-Exportdatei aus dem Händlerprogramm, optional als ZIP mit Fotos
export function MobileDeImport({ fileName, rows, zip, imageNames, defaultZip, userId, onReset }: {
  fileName: string; rows: string[][]; zip: Uint8Array | null; imageNames: string[];
  defaultZip: string; userId: string; onReset: () => void;
}) {
  const [plz, setPlz] = useState(defaultZip);
  const [category, setCategory] = useState("pkw");
  const [b2b, setB2b] = useState(false);
  const [defectsOk, setDefectsOk] = useState(false);
  const [markSold, setMarkSold] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MobileDeResult | null>(null);

  const preview = useMemo(() => rows.map((r, i) => {
    const res = readMobileDeRow(r, { zip: plz, category }, i + 1);
    const photos = res.vehicle ? imagesFor(res.vehicle.image_key, imageNames) : [];
    const v = res.vehicle;
    const missing = v ? requiredMissing({
      photos: photos.length, mileage: v.mileage?.toString() ?? "", first_registration: v.first_registration ?? "",
      fuel: "", transmission: "", power_kw: "", accident_free: v.accident_free == null ? "" : v.accident_free ? "ja" : "nein",
      defects: [], no_known_defects: false, defects_in_description: true, color: "", hu_until: "", owners: "",
      features: [], description: "", damage_notes: "", vin: v.vin ?? "", category: v.category,
    }) : [];
    return { ...res, photos, missing };
  }).filter((r) => r.error !== "leer"), [rows, plz, category, imageNames]);

  const ok = preview.filter((r) => r.vehicle);
  const goOnline = ok.filter((r) => r.missing.length === 0).length;

  async function submit() {
    setError(null);
    setBusy(true);
    try {
      // 1. Fotos nur für Fahrzeuge hochladen, die noch keine haben
      const withPhotos = new Set(await mobileDeWithPhotos(ok.map((r) => r.vehicle!.external_id)));
      const jobs = zip ? ok.filter((r) => r.photos.length && !withPhotos.has(r.vehicle!.external_id)) : [];
      const total = jobs.reduce((a, r) => a + r.photos.length, 0);
      const images: Record<string, string[]> = {};
      let done = 0;
      setProgress({ done, total });
      const supabase = createClient();
      for (const r of jobs) {
        const names = new Set(r.photos);
        const files = unzipSync(zip!, { filter: (f) => names.has(f.name) });
        const paths: string[] = [];
        // Reihenfolge der Bildnummern beibehalten; 4 Uploads gleichzeitig
        const results = await Promise.all(r.photos.map(async (name, i) => {
          await new Promise((res) => setTimeout(res, (i % 4) * 10));
          try {
            const blob = await shrink(new Blob([files[name] as BlobPart]));
            const path = `${userId}/${crypto.randomUUID()}.jpg`;
            const { error: upErr } = await supabase.storage.from("fahrzeugbilder").upload(path, blob, { contentType: "image/jpeg" });
            return upErr ? null : path;
          } catch {
            return null;
          } finally {
            done++;
            setProgress({ done, total });
          }
        }));
        results.forEach((p) => p && paths.push(p));
        images[r.vehicle!.external_id] = paths;
      }
      // 2. Fahrzeuge anlegen bzw. abgleichen
      const res = await importMobileDe(rows.map(compactRow), images, { zip: plz, category, b2b, defectsConfirmed: defectsOk, markSold });
      if (res.error) setError(res.error);
      else setResult(res);
    } catch (e) {
      console.error(e);
      setError("Der Import ist fehlgeschlagen. Bitte erneut versuchen.");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  if (result) {
    const stats = [
      ["Online", result.online], ["Als Entwurf", result.drafts], ["Aktualisiert", result.updated],
      ["Als verkauft markiert", result.sold], ["Übersprungen", result.skipped?.length ?? 0],
    ] as const;
    return (
      <div className="card overflow-hidden" role="status">
        <div className="hatch h-1.5" aria-hidden />
        <div className="p-6">
          <h2 className="h2">Bestand übernommen</h2>
          <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {stats.map(([k, v]) => (
              <div key={k} className="rounded-md bg-brand-50 p-3">
                <dt className="eyebrow">{k}</dt>
                <dd className="price mt-1 text-3xl" data-testid={`result-${k}`}>{v ?? 0}</dd>
              </div>
            ))}
          </dl>
          {!!result.skipped?.length && (
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer font-semibold">Übersprungene Fahrzeuge anzeigen</summary>
              <ul className="mt-2 space-y-1 text-muted">
                {result.skipped.map((s) => <li key={`${s.row}-${s.reason}`}>Zeile {s.row}: {s.reason}</li>)}
              </ul>
            </details>
          )}
          <div className="mt-5 flex flex-wrap gap-2">
            <Link href="/meine-inserate" className="btn btn-primary">Zu meinen Inseraten</Link>
            <button type="button" className="btn btn-secondary" onClick={onReset}>Weitere Datei importieren</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      <section className="card p-5">
        <p className="eyebrow">Erkannt: mobile.de-Format</p>
        <h2 className="h2 mt-1">{fileName}</h2>
        <p className="mt-1 text-sm text-muted" data-testid="mobilede-summary">
          {ok.length} Fahrzeuge · {imageNames.length} Fotos in der Datei · <strong className="text-ink">{goOnline} gehen direkt online</strong>
          {ok.length - goOnline > 0 && <>, {ok.length - goOnline} werden Entwurf</>}
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="md-zip">Standort-PLZ der Fahrzeuge</label>
            <input id="md-zip" className="input" inputMode="numeric" maxLength={5} value={plz} onChange={(e) => setPlz(e.target.value.replace(/\D/g, ""))} />
          </div>
          <div>
            <label className="label" htmlFor="md-cat">Fahrzeugart, falls in der Datei keine steht</label>
            <select id="md-cat" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
              {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
        </div>
        <p className="mt-3 text-xs text-muted">
          Preis: Ist in der Datei ein Händlerpreis hinterlegt, wird dieser übernommen, sonst der normale Verkaufspreis.
          Fahrzeuge brauchen mindestens 3 Fotos, FIN, Kilometerstand, Erstzulassung und die Angabe zu Unfallschäden, um online zu gehen.
        </p>
      </section>

      <section className="card overflow-hidden">
        <div className="max-h-[28rem] overflow-auto">
          <table className="w-full border-collapse text-sm">
            <thead className="sticky top-0 bg-brand-800 text-left font-mono text-[11px] uppercase tracking-wider text-brand-200">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">Nr.</th>
                <th scope="col" className="px-3 py-2 font-medium">Fahrzeug</th>
                <th scope="col" className="hidden px-3 py-2 font-medium sm:table-cell">EZ · km</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Preis</th>
                <th scope="col" className="px-3 py-2 font-medium">Fotos</th>
                <th scope="col" className="px-3 py-2 font-medium">Ergebnis</th>
              </tr>
            </thead>
            <tbody>
              {preview.slice(0, 300).map((r) => (
                <tr key={r.row} className="border-t border-line" data-testid="mobilede-row">
                  <td className="num px-3 py-2 text-xs text-muted">{r.external_id ?? r.row}</td>
                  <td className="max-w-0 truncate px-3 py-2 font-medium">{r.vehicle ? `${r.vehicle.make} ${r.vehicle.model}` : `Zeile ${r.row}`}</td>
                  <td className="num hidden whitespace-nowrap px-3 py-2 text-xs sm:table-cell">
                    {r.vehicle ? `${r.vehicle.first_registration?.slice(5, 7) ?? "–"}/${r.vehicle.first_registration?.slice(0, 4) ?? ""} · ${r.vehicle.mileage?.toLocaleString("de-DE") ?? "–"}` : ""}
                  </td>
                  <td className="num whitespace-nowrap px-3 py-2 text-right">{r.vehicle ? `${r.vehicle.price.toLocaleString("de-DE")} €${r.vehicle.price_is_net ? " netto" : ""}` : ""}</td>
                  <td className="num px-3 py-2">{r.vehicle ? r.photos.length : ""}</td>
                  <td className="px-3 py-2">
                    {!r.vehicle
                      ? <span className="badge whitespace-normal bg-urgent-bg text-urgent">{r.error}</span>
                      : r.missing.length === 0
                        ? <span className="badge bg-emerald-100 text-emerald-800">online</span>
                        : <span className="badge whitespace-normal bg-brand-100 text-ink" title={r.missing.join(", ")}>Entwurf: {r.missing.join(", ")}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="space-y-3 border-t border-line p-5">
          <label className="flex gap-2 text-sm">
            <input type="checkbox" className="mt-0.5" checked={defectsOk} onChange={(e) => setDefectsOk(e.target.checked)} />
            <span>Schäden und Mängel stehen bei jedem Fahrzeug in der Beschreibung. Am Inserat erscheint „Mängel laut Beschreibung“.</span>
          </label>
          <label className="flex gap-2 text-sm">
            <input type="checkbox" className="mt-0.5" checked={markSold} onChange={(e) => setMarkSold(e.target.checked)} />
            <span>Die Datei ist mein kompletter Bestand: Fahrzeuge aus früheren mobile.de-Importen, die fehlen, als <strong>verkauft</strong> markieren. Von Hand angelegte Inserate bleiben unberührt.</span>
          </label>
          <label className="flex gap-2 text-sm">
            <input type="checkbox" className="mt-0.5" checked={b2b} onChange={(e) => setB2b(e.target.checked)} />
            <span>Ich biete diese Fahrzeuge ausschließlich Gewerbetreibenden unter Ausschluss der Sachmängelhaftung an.</span>
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-primary px-6 py-3" disabled={busy || ok.length === 0 || !b2b || !defectsOk} onClick={submit}>
              {busy ? (progress && progress.total > 0 && progress.done < progress.total ? `Fotos ${progress.done} von ${progress.total} …` : "Wird übernommen …") : `${ok.length} Fahrzeuge übernehmen`}
            </button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={onReset}>Andere Datei</button>
          </div>
          {busy && progress && progress.total > 0 && (
            <div className="h-2 overflow-hidden rounded bg-brand-100" aria-hidden>
              <div className="h-full bg-accent transition-all" style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }} />
            </div>
          )}
          <p className="text-xs text-muted">Bitte das Fenster während des Imports geöffnet lassen.</p>
        </div>
      </section>
    </div>
  );
}
