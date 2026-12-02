"use client";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { autoMap, readRow, IMPORT_FIELDS, MAX_IMPORT_ROWS, type ImportField, type ImportSettings, type Mapping } from "@/lib/import";
import { importListings, type ImportResult } from "@/app/actions/import";
import { CATEGORIES } from "@/lib/vehicle";
import { isMobileDeFormat } from "@/lib/import-mobilede";
import { MobileDeImport } from "./MobileDeImport";

type Cell = string | number | boolean | null;

// Text dekodieren: erst UTF-8, sonst als Windows-1252 (typischer Excel-Export) bzw. ISO-8859-15 (mobile.de-Format)
function decode(buf: Uint8Array | ArrayBuffer, fallback: "windows-1252" | "iso-8859-15") {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf).replace(/^\uFEFF/, "");
  } catch {
    return new TextDecoder(fallback).decode(buf);
  }
}

async function parseCsv(buf: Uint8Array | ArrayBuffer): Promise<{ rows: Cell[][]; mobileDe: boolean }> {
  const Papa = (await import("papaparse")).default;
  const parse = (text: string) => {
    const firstLine = text.slice(0, text.indexOf("\n") >>> 0);
    const delimiter = (firstLine.match(/;/g)?.length ?? 0) > 50 ? ";" : undefined;
    return Papa.parse<string[]>(text, { skipEmptyLines: "greedy", delimiter }).data;
  };
  const rows = parse(decode(buf, "windows-1252"));
  if (!isMobileDeFormat(rows)) return { rows, mobileDe: false };
  return { rows: parse(decode(buf, "iso-8859-15")), mobileDe: true };
}

type Parsed = { rows: Cell[][]; mobileDe: boolean; zip?: Uint8Array; imageNames?: string[] };

async function parseFile(file: File): Promise<Parsed> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".xlsx")) {
    const { readSheet } = await import("read-excel-file/browser");
    const data = await readSheet(file);
    return { rows: data.map((r) => r.map((c) => (c instanceof Date ? c.toISOString() : (c as Cell)))), mobileDe: false };
  }
  if (name.endsWith(".csv") || name.endsWith(".txt")) return parseCsv(await file.arrayBuffer());
  if (name.endsWith(".zip")) {
    // ZIP aus dem Händlerprogramm: eine CSV-Datei im mobile.de-Format plus Fotos
    const { unzipSync } = await import("fflate");
    const zip = new Uint8Array(await file.arrayBuffer());
    const names: string[] = [];
    unzipSync(zip, { filter: (f) => { names.push(f.name); return false; } });
    const csvName = names.find((n) => /\.(csv|txt)$/i.test(n) && !n.split("/").pop()!.startsWith("."));
    if (!csvName) throw new Error("In der ZIP-Datei wurde keine CSV-Datei gefunden.");
    const csv = unzipSync(zip, { filter: (f) => f.name === csvName })[csvName];
    const parsed = await parseCsv(csv);
    if (!parsed.mobileDe) throw new Error("Die CSV-Datei in der ZIP ist nicht im mobile.de-Format. Tabellen bitte direkt als .xlsx oder .csv hochladen.");
    return { ...parsed, zip, imageNames: names.filter((n) => /\.(jpe?g|png|webp)$/i.test(n)) };
  }
  throw new Error("Bitte eine .xlsx-, .csv- oder .zip-Datei wählen. Alte .xls-Dateien bitte in Excel als .xlsx speichern.");
}

export function ImportWizard({ defaultZip, userId }: { defaultZip: string; userId: string }) {
  const [mobileDe, setMobileDe] = useState<{ name: string; rows: string[][]; zip: Uint8Array | null; imageNames: string[] } | null>(null);
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Cell[][]>([]);
  const [mapping, setMapping] = useState<Mapping>([]);
  const [settings, setSettings] = useState<ImportSettings>({ category: "pkw", vat_type: "differenz", price_is_net: false, zip: defaultZip });
  const [b2b, setB2b] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [pending, start] = useTransition();

  async function onFile(file: File | undefined) {
    setError(null);
    setResult(null);
    setMobileDe(null);
    if (!file) return;
    try {
      const parsed = await parseFile(file);
      const data = parsed.rows.filter((r) => r.some((c) => c != null && String(c).trim() !== ""));
      if (parsed.mobileDe) {
        if (data.length > MAX_IMPORT_ROWS) throw new Error(`Die Datei enthält ${data.length} Fahrzeuge. Höchstens ${MAX_IMPORT_ROWS} pro Import.`);
        setHeaders([]);
        setRows([]);
        setFileName(file.name);
        setMobileDe({ name: file.name, rows: data.map((r) => r.map((c) => String(c ?? ""))), zip: parsed.zip ?? null, imageNames: parsed.imageNames ?? [] });
        return;
      }
      if (data.length < 2) throw new Error("Die Datei enthält keine Fahrzeuge. Die erste Zeile muss die Spaltennamen enthalten.");
      if (data.length - 1 > MAX_IMPORT_ROWS) throw new Error(`Die Datei enthält ${data.length - 1} Zeilen. Höchstens ${MAX_IMPORT_ROWS} pro Import, bitte aufteilen.`);
      const head = data[0].map((h) => String(h ?? "").trim());
      setFileName(file.name);
      setHeaders(head);
      setRows(data.slice(1));
      setMapping(autoMap(head));
    } catch (e) {
      setHeaders([]);
      setRows([]);
      setError(e instanceof Error ? e.message : "Die Datei konnte nicht gelesen werden.");
    }
  }

  const preview = useMemo(
    () => rows.map((r, i) => readRow(r, mapping, settings, i + 2)).filter((r) => r.error !== "leer"),
    [rows, mapping, settings],
  );
  const okCount = preview.filter((r) => r.vehicle).length;
  const unmapped = IMPORT_FIELDS.filter((f) => ["make", "model", "price", "vin"].includes(f.key) && !mapping.includes(f.key));

  function setColumn(i: number, value: ImportField | "") {
    setMapping((m) => m.map((x, j) => (j === i ? value : x === value && value !== "" ? "" : x)));
  }

  function submit() {
    setError(null);
    start(async () => {
      const res = await importListings(rows, mapping, settings, b2b);
      if (res.error) setError(res.error);
      else { setResult(res); setRows([]); setHeaders([]); }
    });
  }

  if (mobileDe) {
    return (
      <MobileDeImport fileName={mobileDe.name} rows={mobileDe.rows} zip={mobileDe.zip} imageNames={mobileDe.imageNames}
        defaultZip={defaultZip} userId={userId} onReset={() => { setMobileDe(null); setFileName(""); }} />
    );
  }

  if (result) {
    return (
      <div className="card overflow-hidden" role="status">
        <div className="hatch h-1.5" aria-hidden />
        <div className="p-6">
          <h2 className="h2">Import abgeschlossen</h2>
          <dl className="mt-4 grid grid-cols-3 gap-3">
            {([["Neu als Entwurf", result.created], ["Aktualisiert", result.updated], ["Übersprungen", result.skipped?.length ?? 0]] as const).map(([k, v]) => (
              <div key={k} className="rounded-md bg-brand-50 p-3">
                <dt className="eyebrow">{k}</dt>
                <dd className="price mt-1 text-3xl" data-testid={`result-${k}`}>{v}</dd>
              </div>
            ))}
          </dl>
          {!!result.skipped?.length && (
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer font-semibold">Übersprungene Zeilen anzeigen</summary>
              <ul className="mt-2 space-y-1 text-muted">
                {result.skipped.map((s) => <li key={`${s.row}-${s.reason}`}>Zeile {s.row}: {s.reason}</li>)}
              </ul>
            </details>
          )}
          <div className="mt-5 flex flex-wrap gap-2">
            <Link href="/meine-inserate?filter=entwuerfe" className="btn btn-primary">Entwürfe fertigstellen</Link>
            <button type="button" className="btn btn-secondary" onClick={() => setResult(null)}>Weitere Datei importieren</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && <p className="notice notice-error" role="alert">{error}</p>}

      <section className="card p-5">
        <h2 className="h2">1. Datei wählen</h2>
        <p className="mt-1 text-sm text-muted">
          Excel (.xlsx) oder CSV mit Spaltennamen in der ersten Zeile (<a href="/importieren/vorlage" className="link">Vorlage herunterladen</a>) oder die mobile.de-Exportdatei
          Ihres Händlerprogramms (.csv oder .zip mit Fotos). Das Format erkennen wir automatisch.
        </p>
        <label className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-brand-200 bg-brand-50 px-4 py-8 text-center hover:border-ink">
          <span className="font-semibold">{fileName ? `Gewählt: ${fileName}` : "Datei auswählen"}</span>
          <span className="mt-1 text-xs text-muted">bis {MAX_IMPORT_ROWS} Fahrzeuge</span>
          <input id="import-file" type="file" accept=".xlsx,.csv,.txt,.zip" className="sr-only" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
      </section>

      {headers.length > 0 && (
        <>
          <section className="card p-5">
            <h2 className="h2">2. Spalten zuordnen</h2>
            <p className="mt-1 text-sm text-muted">Wir haben die Spalten automatisch erkannt. Prüfen und bei Bedarf ändern.</p>
            {unmapped.length > 0 && (
              <p className="notice notice-info mt-3">Noch nicht zugeordnet: {unmapped.map((f) => f.label).join(", ")}</p>
            )}
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {headers.map((h, i) => (
                <div key={`${h}-${i}`}>
                  <label className="label" htmlFor={`map-${i}`}>{h || `Spalte ${i + 1}`}</label>
                  <select id={`map-${i}`} className="input" value={mapping[i] ?? ""} onChange={(e) => setColumn(i, e.target.value as ImportField | "")}>
                    <option value="">– ignorieren –</option>
                    {IMPORT_FIELDS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                  </select>
                </div>
              ))}
            </div>

            <h3 className="label mt-6">Vorgaben für alle Fahrzeuge</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="label" htmlFor="imp-cat">Fahrzeugart (falls nicht in der Tabelle)</label>
                <select id="imp-cat" className="input" value={settings.category} onChange={(e) => setSettings({ ...settings, category: e.target.value })}>
                  {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="imp-vat">Besteuerung</label>
                <select id="imp-vat" className="input" value={settings.vat_type} onChange={(e) => setSettings({ ...settings, vat_type: e.target.value as ImportSettings["vat_type"] })}>
                  <option value="differenz">Differenzbesteuert (§ 25a UStG)</option>
                  <option value="ausweisbar">MwSt. ausweisbar</option>
                </select>
              </div>
              {settings.vat_type === "ausweisbar" && (
                <div>
                  <label className="label" htmlFor="imp-net">Preise in der Tabelle sind</label>
                  <select id="imp-net" className="input" value={settings.price_is_net ? "netto" : "brutto"} onChange={(e) => setSettings({ ...settings, price_is_net: e.target.value === "netto" })}>
                    <option value="brutto">brutto</option>
                    <option value="netto">netto</option>
                  </select>
                </div>
              )}
              <div>
                <label className="label" htmlFor="imp-zip">Standort-PLZ (falls nicht in der Tabelle)</label>
                <input id="imp-zip" className="input" inputMode="numeric" maxLength={5} value={settings.zip} onChange={(e) => setSettings({ ...settings, zip: e.target.value.replace(/\D/g, "") })} />
              </div>
            </div>
          </section>

          <section className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 p-5 pb-3">
              <h2 className="h2">3. Vorschau</h2>
              <p className="text-sm" data-testid="preview-summary">
                <strong>{okCount}</strong> bereit · <strong className={okCount < preview.length ? "text-urgent" : ""}>{preview.length - okCount}</strong> mit Fehlern
              </p>
            </div>
            <div className="max-h-[28rem] overflow-auto border-t border-line">
              <table className="w-full border-collapse text-sm">
                <thead className="sticky top-0 bg-brand-800 text-left font-mono text-[11px] uppercase tracking-wider text-brand-200">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">Zeile</th>
                    <th scope="col" className="px-3 py-2 font-medium">Fahrzeug</th>
                    <th scope="col" className="hidden px-3 py-2 font-medium md:table-cell">FIN</th>
                    <th scope="col" className="hidden px-3 py-2 font-medium sm:table-cell">EZ · km</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Preis</th>
                    <th scope="col" className="px-3 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.slice(0, 200).map((r) => (
                    <tr key={r.row} className="border-t border-line">
                      <td className="num px-3 py-2 text-muted">{r.row}</td>
                      <td className="max-w-0 truncate px-3 py-2 font-medium">
                        {r.vehicle ? `${r.vehicle.make} ${r.vehicle.model} ${r.vehicle.variant}` : String(rows[r.row - 2]?.filter(Boolean).slice(0, 3).join(" ") ?? "")}
                      </td>
                      <td className="num hidden px-3 py-2 text-xs md:table-cell">{r.vehicle?.vin ?? "–"}</td>
                      <td className="num hidden whitespace-nowrap px-3 py-2 text-xs sm:table-cell">
                        {r.vehicle ? `${r.vehicle.first_registration?.slice(5, 7) ?? "–"}/${r.vehicle.first_registration?.slice(0, 4) ?? ""} · ${r.vehicle.mileage?.toLocaleString("de-DE") ?? "–"}` : ""}
                      </td>
                      <td className="num whitespace-nowrap px-3 py-2 text-right">{r.vehicle ? `${r.vehicle.price.toLocaleString("de-DE")} €` : ""}</td>
                      <td className="px-3 py-2">
                        {r.vehicle
                          ? <span className="badge bg-emerald-100 text-emerald-800">bereit</span>
                          : <span className="badge whitespace-normal bg-urgent-bg text-urgent">{r.error}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="space-y-3 border-t border-line p-5">
              <label className="flex gap-2 text-sm">
                <input type="checkbox" className="mt-0.5" checked={b2b} onChange={(e) => setB2b(e.target.checked)} />
                <span>Ich biete diese Fahrzeuge ausschließlich Gewerbetreibenden unter Ausschluss der Sachmängelhaftung an.</span>
              </label>
              <button type="button" className="btn btn-primary px-6 py-3" disabled={pending || okCount === 0 || !b2b} onClick={submit}>
                {pending ? "Wird importiert …" : `${okCount} Fahrzeuge importieren`}
              </button>
              <p className="text-xs text-muted">Zeilen mit Fehlern werden übersprungen. Sie können die Datei korrigieren und erneut hochladen.</p>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
