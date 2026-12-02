"use server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { absoluteUrl } from "@/lib/format";
import type { ActionState } from "@/lib/types";

export async function signIn(_: ActionState, fd: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: String(fd.get("email") ?? "").trim(),
    password: String(fd.get("password") ?? ""),
  });
  if (error) {
    return { error: error.message.includes("confirmed")
      ? "Bitte bestätigen Sie zuerst Ihre E-Mail-Adresse über den Link in der Bestätigungsmail."
      : "E-Mail oder Passwort ist falsch." };
  }
  redirect("/suche");
}

export async function signUp(_: ActionState, fd: FormData): Promise<ActionState> {
  const email = String(fd.get("email") ?? "").trim();
  const password = String(fd.get("password") ?? "");
  if (!/^\S+@\S+\.\S+$/.test(email)) return { error: "Bitte eine gültige E-Mail-Adresse eingeben." };
  if (password.length < 8) return { error: "Das Passwort muss mindestens 8 Zeichen lang sein." };
  if (fd.get("b2b") !== "on") return { error: "Die Plattform steht nur Gewerbetreibenden offen. Bitte bestätigen Sie dies." };
  if (fd.get("agb") !== "on") return { error: "Bitte stimmen Sie den AGB zu." };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email, password, options: { emailRedirectTo: absoluteUrl("/auth/confirm") },
  });
  if (error) {
    return { error: error.message.includes("already") ? "Für diese E-Mail-Adresse gibt es bereits einen Account." : "Registrierung fehlgeschlagen. Bitte erneut versuchen." };
  }
  if (data.session) redirect("/onboarding");
  return { ok: "Fast geschafft: Wir haben Ihnen einen Bestätigungslink per E-Mail geschickt." };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/");
}

export async function completeOnboarding(input: {
  company_name: string; contact_name: string; street: string; zip: string;
  phone: string; whatsapp: string; vat_id: string; license_path: string;
}): Promise<ActionState> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Bitte melden Sie sich erneut an." };

  const v = Object.fromEntries(Object.entries(input).map(([k, x]) => [k, String(x ?? "").trim()])) as typeof input;
  if (v.company_name.length < 2) return { error: "Bitte den Firmennamen angeben." };
  if (v.contact_name.length < 2) return { error: "Bitte einen Ansprechpartner angeben." };
  if (!/^\d{5}$/.test(v.zip)) return { error: "Bitte eine gültige 5-stellige PLZ angeben." };
  if (v.phone.length < 5) return { error: "Bitte eine Telefonnummer angeben." };
  if (!v.license_path.startsWith(`${user.id}/`)) return { error: "Bitte den Gewerbenachweis hochladen." };

  const { data: geo } = await supabase.from("plz_geo").select("city").eq("zip", v.zip).maybeSingle();
  if (!geo) return { error: "Diese PLZ ist uns nicht bekannt." };

  const { error } = await supabase.from("dealers").insert({
    id: user.id, company_name: v.company_name, contact_name: v.contact_name, street: v.street,
    zip: v.zip, city: geo.city, phone: v.phone, whatsapp: v.whatsapp,
  });
  if (error && error.code !== "23505") return { error: "Speichern fehlgeschlagen. Bitte erneut versuchen." };
  const { error: e2 } = await supabase.from("dealer_private").insert({
    dealer_id: user.id, email: user.email ?? "", vat_id: v.vat_id, license_path: v.license_path,
  });
  if (e2 && e2.code !== "23505") return { error: "Speichern fehlgeschlagen. Bitte erneut versuchen." };

  // Einladung: Der Werber wird serverseitig eingetragen (Händler können die Spalte nicht selbst setzen)
  const jar = await cookies();
  const code = jar.get("hd_invite")?.value;
  if (code && /^[a-z0-9]{6,16}$/.test(code)) {
    const admin = createAdminClient();
    const { data: inviter } = await admin.from("dealers").select("id").eq("invite_code", code).maybeSingle();
    if (inviter && inviter.id !== user.id) await admin.from("dealers").update({ invited_by: inviter.id }).eq("id", user.id);
    jar.delete("hd_invite");
  }
  redirect("/status");
}

// "Passwort vergessen": schickt einen Link zum Zurücksetzen. Die Antwort ist immer gleich,
// damit sich nicht herausfinden lässt, welche E-Mail-Adressen registriert sind.
export async function requestPasswordReset(_: ActionState, fd: FormData): Promise<ActionState> {
  const email = String(fd.get("email") ?? "").trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) return { error: "Bitte eine gültige E-Mail-Adresse eingeben." };
  // Ohne PKCE anfordern: Der Link aus der Mail funktioniert dann auch auf einem anderen Gerät
  // (z. B. Mail am Handy geöffnet). Die Vorlage verlinkt auf /auth/confirm?token_hash=…&type=recovery.
  const supabase = createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: absoluteUrl("/auth/confirm?next=/passwort-neu"),
  });
  if (error) console.error("Passwort-Link fehlgeschlagen:", error.message);
  return { ok: "Falls ein Konto mit dieser Adresse existiert, haben wir Ihnen einen Link zum Zurücksetzen geschickt. Bitte prüfen Sie auch den Spam-Ordner." };
}

// Neues Passwort setzen (nach dem Link aus der E-Mail oder im Konto)
export async function updatePassword(_: ActionState, fd: FormData): Promise<ActionState> {
  const password = String(fd.get("password") ?? "");
  const repeat = String(fd.get("password_repeat") ?? "");
  if (password.length < 8) return { error: "Das Passwort muss mindestens 8 Zeichen lang sein." };
  if (password !== repeat) return { error: "Die beiden Passwörter stimmen nicht überein." };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Der Link ist abgelaufen. Bitte fordern Sie einen neuen an." };
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    return { error: error.message.includes("different")
      ? "Bitte wählen Sie ein anderes Passwort als bisher."
      : "Das Passwort konnte nicht geändert werden. Bitte erneut versuchen." };
  }
  if (fd.get("from") === "konto") return { ok: "Passwort geändert." };
  redirect("/suche");
}
