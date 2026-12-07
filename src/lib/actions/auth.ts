"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Returned to the login/signup forms (via useActionState) instead of
 * redirecting to /login?error=..., so the forms work the same whether they're
 * shown as a full page or as a modal over the page the visitor was on.
 */
export type AuthFormState = { error?: string; message?: string; email?: string };

// Supabase error codes we can phrase in the visitor's language; anything
// else falls back to Supabase's own (English) message.
const KNOWN_ERRORS = [
  "invalid_credentials",
  "email_not_confirmed",
  "user_already_exists",
  "weak_password",
  "over_email_send_rate_limit",
  "over_request_rate_limit",
  "email_address_not_authorized",
] as const;

async function describeError(error: { code?: string; message: string }) {
  const code = KNOWN_ERRORS.find((c) => c === error.code);
  if (!code) return error.message;
  const t = await getTranslations("Auth.errors");
  return t(code);
}

function slugifyUsername(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return slug || `user_${Math.random().toString(36).slice(2, 8)}`;
}

// Where to send the visitor after signing in: the page they were on (sent by
// the form), restricted to same-site paths so it can't become an open
// redirect, and never back to the auth pages themselves.
function safeNext(raw: FormDataEntryValue | null): string {
  const next = typeof raw === "string" ? raw : "";
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  if (/^\/(login|signup)(\/|\?|$)/.test(next)) return "/";
  return next;
}

export async function signUp(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const username = slugifyUsername(String(formData.get("username") ?? ""));

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { username, display_name: username } },
  });

  if (error) return { error: await describeError(error), email };

  if (!data.session) {
    const t = await getTranslations("Auth");
    return { message: t("accountCreatedCheckEmail") };
  }

  revalidatePath("/", "layout");
  redirect(safeNext(formData.get("next")));
}

export async function signIn(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) return { error: await describeError(error), email };

  revalidatePath("/", "layout");
  redirect(safeNext(formData.get("next")));
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/");
}
