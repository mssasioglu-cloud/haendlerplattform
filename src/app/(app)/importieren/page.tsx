import Link from "next/link";
import { requireAccess } from "@/lib/auth";
import { ImportWizard } from "./ImportWizard";
import { MAX_IMPORT_ROWS } from "@/lib/import";

export const metadata = { title: "Bestand importieren" };
export const maxDuration = 300;

export default async function Importieren() {
  const s = await requireAccess();
  return (
    <div className="mx-auto max-w-5xl">
      <Link href="/meine-inserate" className="text-sm link">← Meine Inserate</Link>
      <p className="eyebrow mt-3">Bestand importieren</p>
      <h1 className="h1 mt-1">Ganzen Bestand in Minuten hochladen</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted">
        Laden Sie eine Excel- oder CSV-Datei hoch (bis {MAX_IMPORT_ROWS} Fahrzeuge). Die Fahrzeuge landen als{" "}
        <strong className="text-ink">Entwurf</strong> unter „Meine Inserate“. Dort ergänzen Sie Fotos und Mängel und
        veröffentlichen mit einem Klick. Fahrzeuge, die Sie schon inseriert haben, werden anhand der FIN aktualisiert
        statt doppelt angelegt.
      </p>
      <p className="notice notice-info mt-3 max-w-2xl text-sm">
        <strong>Mit Händlerprogramm (DMS):</strong> Exportieren Sie Ihren Bestand im <strong>mobile.de-Format</strong>{" "}
        und laden Sie die ZIP-Datei samt Fotos hier hoch. Fahrzeuge mit mindestens 3 Fotos gehen direkt online.
      </p>
      <div className="mt-6"><ImportWizard defaultZip={s.dealer.zip} userId={s.userId} /></div>
    </div>
  );
}
