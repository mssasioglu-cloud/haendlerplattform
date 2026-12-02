import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendMail } from "@/lib/mail";
import { absoluteUrl, eur } from "@/lib/format";

// Händler mit passenden Suchaufträgen über ein neu online gegangenes Fahrzeug informieren
export async function notifySavedSearches(listingId: string, title: string, price: number) {
  try {
    const { data } = await createAdminClient().rpc("match_saved_searches", { p_listing: listingId });
    const rows = (data ?? []) as { search_name: string; email: string }[];
    await Promise.all(rows.slice(0, 200).map((r) =>
      sendMail(r.email, `Neuer Treffer für „${r.search_name}“: ${title}`,
        `Zu Ihrem Suchauftrag „${r.search_name}“ wurde ein neues Fahrzeug eingestellt:\n\n${title} für ${eur(price)}\n${absoluteUrl(`/inserat/${listingId}`)}`),
    ));
  } catch (e) {
    console.error("Suchauftrag-Benachrichtigung fehlgeschlagen:", e);
  }
}
