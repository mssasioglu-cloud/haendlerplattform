import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

// Ziel der Links aus Registrierungs- und Passwort-E-Mails
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const nextRaw = url.searchParams.get("next") ?? "";
  // Nur Ziele innerhalb der Plattform zulassen (kein "//fremde-seite.de")
  const next = /^\/(?![/\\])[\w\-/]*$/.test(nextRaw) ? nextRaw : null;

  const supabase = await createClient();
  let ok = false;
  if (code) ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
  else if (tokenHash && type) ok = !(await supabase.auth.verifyOtp({ token_hash: tokenHash, type })).error;

  if (!ok) {
    const recovery = type === "recovery" || next === "/passwort-neu";
    return NextResponse.redirect(new URL(recovery ? "/passwort-vergessen?fehler=link" : "/login?fehler=link", url.origin));
  }
  const target = type === "recovery" ? "/passwort-neu" : next ?? "/onboarding";
  return NextResponse.redirect(new URL(target, url.origin));
}
