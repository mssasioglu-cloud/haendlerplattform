import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendMail } from "@/lib/mail";
import { absoluteUrl, dateDe } from "@/lib/format";
import { site, euro, vatSuffix } from "@/config/site";

// Täglicher Lauf (Vercel Cron): erinnert Händler an Inserate, die in drei Tagen ablaufen, und Gründer
// 30 und 7 Tage vor Ende ihrer Gratiszeit. Die Zeitfenster sind je genau einen Tag breit,
// damit jede Erinnerung nur einmal verschickt wird.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "nicht erlaubt" }, { status: 401 });
  }
  const db = createAdminClient();
  const from = new Date(Date.now() + 2 * 86400000).toISOString();
  const to = new Date(Date.now() + 3 * 86400000).toISOString();
  const { data: rows, error } = await db.from("listings")
    .select("dealer_id, make, model").eq("status", "aktiv").gt("expires_at", from).lte("expires_at", to);
  if (error) return NextResponse.json({ error: "Abfrage fehlgeschlagen" }, { status: 500 });

  const byDealer = new Map<string, string[]>();
  for (const r of rows ?? []) byDealer.set(r.dealer_id, [...(byDealer.get(r.dealer_id) ?? []), `${r.make} ${r.model}`]);
  const ids = [...byDealer.keys()];
  const { data: priv } = ids.length
    ? await db.from("dealer_private").select("dealer_id, email").in("dealer_id", ids)
    : { data: [] as { dealer_id: string; email: string }[] };

  let sent = 0;
  for (const p of priv ?? []) {
    if (p.email.endsWith(".invalid")) continue;
    const cars = byDealer.get(p.dealer_id) ?? [];
    await sendMail(p.email, `${cars.length} ${cars.length === 1 ? "Inserat läuft" : "Inserate laufen"} in drei Tagen ab`,
      `Diese Fahrzeuge sind nur noch drei Tage sichtbar:\n\n${cars.map((c) => `- ${c}`).join("\n")}\n\n` +
      `Noch im Bestand? Mit einem Klick um 30 Tage verlängern: ${absoluteUrl("/meine-inserate")}\n` +
      `Bereits verkauft? Dann müssen Sie nichts tun.`);
    sent++;
  }
  const founderMails = await remindFounders(db);
  return NextResponse.json({ listings: rows?.length ?? 0, mails: sent, founderMails });
}

// Gründer ohne hinterlegtes Abo an das Ende der Gratiszeit erinnern
async function remindFounders(db: ReturnType<typeof createAdminClient>) {
  let sent = 0;
  for (const days of [30, 7]) {
    const from = new Date(Date.now() + (days - 1) * 86400000).toISOString();
    const to = new Date(Date.now() + days * 86400000).toISOString();
    const { data: founders } = await db.from("dealers")
      .select("id, founding_free_until, dealer_private(email, subscription_status)")
      .eq("is_founding", true).eq("status", "freigegeben")
      .gt("founding_free_until", from).lte("founding_free_until", to);
    for (const f of founders ?? []) {
      const p = (Array.isArray(f.dealer_private) ? f.dealer_private[0] : f.dealer_private) as
        { email: string; subscription_status: string | null } | null;
      if (!p?.email || p.email.endsWith(".invalid")) continue;
      if (p.subscription_status === "active" || p.subscription_status === "trialing") continue;
      await sendMail(p.email, `Ihre Gratiszeit bei ${site.name} endet in ${days} Tagen`,
        `Ihr Gründerplatz ist bis zum ${dateDe(f.founding_free_until)} kostenlos.\n\n` +
        `Danach behalten Sie als Gründungsmitglied dauerhaft den Gründerpreis von ${euro(site.founderPrice)} pro Monat ` +
        `${vatSuffix("").trim() ? vatSuffix("") + " " : ""}statt ${euro(site.priceMonthly)}. Damit Ihr Zugang ohne Unterbrechung weiterläuft, hinterlegen Sie ` +
        `den Gründerpreis jetzt; abgebucht wird erst nach der Gratiszeit:\n${absoluteUrl("/konto")}`);
      sent++;
    }
  }
  return sent;
}
