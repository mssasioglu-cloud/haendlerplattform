import Link from "next/link";
import { requireAccess } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { setListingStatus, toggleUrgent, extendListing } from "@/app/actions/listings";
import { eur, km, monthYear, imageUrl, dateDe, daysLeft } from "@/lib/format";
import { COMPLETE_FROM } from "@/lib/quality";
import { MIN_PHOTOS } from "@/lib/vehicle";
import { deleteDrafts } from "@/app/actions/import";

export const metadata = { title: "Meine Inserate" };

export default async function MeineInserate({ searchParams }: { searchParams: Promise<{ filter?: string; loeschen?: string }> }) {
  const { filter = "alle", loeschen } = await searchParams;
  const s = await requireAccess();
  const supabase = await createClient();
  const { data } = await supabase.from("listings")
    .select("id, make, model, variant, price_gross, mileage, first_registration, status, urgent, created_at, expires_at, quality_score, listing_images(path, position)")
    .eq("dealer_id", s.userId).order("created_at", { ascending: false });
  const all = data ?? [];
  const drafts = all.filter((r) => r.status === "entwurf");
  const online = all.filter((r) => ["aktiv", "reserviert"].includes(r.status) && daysLeft(r.expires_at) > 0);
  const rows = filter === "entwuerfe" ? drafts : filter === "online" ? online : all;
  const active = online.length;
  const tabs = [["alle", `Alle (${all.length})`], ["online", `Online (${online.length})`], ["entwuerfe", `Entwürfe (${drafts.length})`]];

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="h1">Meine Inserate</h1>
          <p className="text-sm text-muted">{all.length} gesamt, {active} online, {drafts.length} Entwürfe</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/importieren" className="btn btn-dark">Bestand importieren</Link>
          <Link href="/inserieren" className="btn btn-primary">+ Fahrzeug inserieren</Link>
        </div>
      </div>
      <nav className="mb-4 flex flex-wrap items-center gap-2" aria-label="Filter">
        {tabs.map(([k, label]) => (
          <Link key={k} href={`/meine-inserate?filter=${k}`} aria-current={filter === k ? "page" : undefined}
            className={`btn btn-sm ${filter === k ? "btn-dark" : "btn-secondary"}`}>{label}</Link>
        ))}
        {filter === "entwuerfe" && drafts.length > 0 && (loeschen ? (
          <form action={deleteDrafts} className="ml-auto flex items-center gap-2">
            <input type="hidden" name="confirm" value="1" />
            <span className="text-sm font-semibold text-urgent">Wirklich alle {drafts.length} Entwürfe löschen?</span>
            <button className="btn btn-danger btn-sm">Ja, löschen</button>
            <Link href="/meine-inserate?filter=entwuerfe" className="btn btn-secondary btn-sm">Abbrechen</Link>
          </form>
        ) : (
          <Link href="/meine-inserate?filter=entwuerfe&loeschen=1" className="btn btn-danger btn-sm ml-auto">Alle Entwürfe löschen</Link>
        ))}
      </nav>
      {filter === "entwuerfe" && drafts.length > 0 && (
        <p className="notice notice-info mb-4">
          Entwürfe sind für andere Händler unsichtbar. Ergänzen Sie pro Fahrzeug mindestens {MIN_PHOTOS} Fotos, Unfallfrei und die
          Mängelangabe und veröffentlichen Sie es.
        </p>
      )}
      {rows.length === 0 && filter !== "alle" && (
        <p className="card p-8 text-center text-sm text-muted">Keine Fahrzeuge in dieser Ansicht.</p>
      )}
      {all.length === 0 && (
        <div className="card p-8 text-center">
          <p className="font-semibold">Sie haben noch kein Fahrzeug eingestellt.</p>
          <p className="mt-1 text-sm text-muted">Das Schnell-Formular dauert etwa zwei Minuten.</p>
        </div>
      )}
      <div className="space-y-3">
        {rows.map((r) => {
          const cover = [...(r.listing_images ?? [])].sort((a, b) => a.position - b.position)[0]?.path;
          return (
            <div key={r.id} className="card flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
              <Link href={`/inserat/${r.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                <span className="block h-16 w-24 shrink-0 overflow-hidden rounded-lg bg-brand-50">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {cover && <img src={imageUrl(cover)!} alt="" className="h-full w-full object-cover" />}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{r.make} {r.model} {r.variant}</span>
                  <span className="block text-sm text-muted">
                    {eur(r.price_gross)} · {km(r.mileage)} · EZ {monthYear(r.first_registration)} · seit {dateDe(r.created_at)}
                  </span>
                  <span className="mt-1 flex flex-wrap gap-1.5">
                    {r.status === "entwurf"
                      ? <span className="badge bg-accent text-ink">Entwurf · {(r.listing_images ?? []).length} von {MIN_PHOTOS} Fotos</span>
                      : <span className={`badge capitalize ${r.status === "aktiv" ? "bg-emerald-100 text-emerald-800" : "bg-line text-ink"}`}>{r.status}</span>}
                    {r.urgent && <span className="badge bg-urgent-bg text-urgent">Muss schnell weg</span>}
                    {r.status === "aktiv" && (daysLeft(r.expires_at) <= 0
                      ? <span className="badge bg-urgent text-white">Abgelaufen</span>
                      : <span className={`badge ${daysLeft(r.expires_at) <= 5 ? "bg-urgent-bg text-urgent" : "bg-brand-100 text-ink"}`}>läuft in {daysLeft(r.expires_at)} Tagen ab</span>)}
                    <span className={`badge ${r.quality_score >= COMPLETE_FROM ? "bg-emerald-100 text-emerald-800" : "bg-brand-100 text-ink"}`}>{r.quality_score} % vollständig</span>
                  </span>
                </span>
              </Link>
              {r.status === "entwurf" ? (
                <div className="flex flex-wrap gap-2">
                  <Link href={`/inserat/${r.id}/bearbeiten`} className="btn btn-primary btn-sm">Fertigstellen</Link>
                </div>
              ) : (
              <div className="flex flex-wrap gap-2">
                <Link href={`/inserat/${r.id}/bearbeiten`} className="btn btn-secondary btn-sm">Bearbeiten</Link>
                <form action={toggleUrgent}>
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="urgent" value={r.urgent ? "0" : "1"} />
                  <button className="btn btn-secondary btn-sm">{r.urgent ? "Nicht mehr dringend" : "Dringend"}</button>
                </form>
                {r.status === "aktiv" && daysLeft(r.expires_at) <= 10 && (
                  <form action={extendListing}>
                    <input type="hidden" name="id" value={r.id} />
                    <button className="btn btn-primary btn-sm">30 Tage verlängern</button>
                  </form>
                )}
                <form action={setListingStatus}>
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="status" value={r.status === "verkauft" ? "aktiv" : "verkauft"} />
                  <button className="btn btn-secondary btn-sm">{r.status === "verkauft" ? "Wieder aktivieren" : "Verkauft"}</button>
                </form>
              </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
