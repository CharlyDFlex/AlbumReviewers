"use client";

import Link from "next/link";
import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { signIn, signUp, type AuthFormState } from "@/lib/actions/auth";
import { PasswordInput } from "@/components/PasswordInput";
import { SubmitButton } from "@/components/SubmitButton";
import { readLastPath } from "@/components/RouteMemory";

const inputClass =
  "w-full rounded-md border border-border bg-background/60 px-3.5 py-2.5 text-sm normal-case tracking-normal text-foreground placeholder:text-muted/60 focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent/40 transition";
const labelClass = "flex flex-col gap-1.5 text-xs uppercase tracking-[0.14em] text-muted";
const submitClass =
  "mt-2 rounded-full bg-accent px-4 py-3 text-[11px] font-medium uppercase tracking-[0.22em] text-black hover:bg-accent-hover transition cursor-pointer disabled:opacity-60 disabled:cursor-wait";
const linkClass = "text-accent underline-offset-4 hover:underline";

// Adds the page to return to after signing in (the page the visitor was on)
// to the submitted form data.
function withNextPath(action: (formData: FormData) => void) {
  return (formData: FormData) => {
    formData.set("next", readLastPath());
    action(formData);
  };
}

function Notice({ state }: { state: AuthFormState }) {
  if (state.error) {
    return (
      <p role="alert" className="mb-5 rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
        {state.error}
      </p>
    );
  }
  if (state.message) {
    return (
      <p role="status" className="mb-5 rounded-md border border-accent/40 bg-accent/10 px-3 py-2 text-sm text-accent">
        {state.message}
      </p>
    );
  }
  return null;
}

function Divider({ label }: { label: string }) {
  return (
    <div className="mt-8 flex items-center gap-3 text-[10.5px] uppercase tracking-[0.22em] text-muted/70">
      <span className="h-px flex-1 bg-border" />
      {label}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

export function LoginForm({ initial = {} }: { initial?: AuthFormState }) {
  const t = useTranslations("Login");
  const [state, action] = useActionState(signIn, initial);

  return (
    <>
      <Notice state={state} />
      <form action={withNextPath(action)} className="flex flex-col gap-5">
        <label className={labelClass}>
          {t("email")}
          <input
            type="email"
            name="email"
            required
            autoComplete="email"
            // React resets the form after the action; keep the e-mail typed
            defaultValue={state.email}
            placeholder={t("emailPlaceholder")}
            className={inputClass}
          />
        </label>
        <label className={labelClass}>
          {t("password")}
          <PasswordInput
            name="password"
            autoComplete="current-password"
            placeholder={t("passwordPlaceholder")}
            className={inputClass}
          />
        </label>
        <SubmitButton pendingText={t("pending")} className={submitClass}>
          {t("submit")}
        </SubmitButton>
      </form>

      <Divider label={t("or")} />
      <p className="mt-6 text-center text-sm text-muted">
        {t("noAccountYet")}{" "}
        {/* replace: switching login ⇄ signup inside the modal shouldn't
            stack history entries — Back still closes the modal. */}
        <Link href="/signup" replace className={linkClass}>
          {t("signUp")}
        </Link>
      </p>
    </>
  );
}

export function SignupForm() {
  const t = useTranslations("Signup");
  const [state, action] = useActionState(signUp, {});

  return (
    <>
      <Notice state={state} />
      <form action={withNextPath(action)} className="flex flex-col gap-5">
        <label className={labelClass}>
          {t("username")}
          <input
            type="text"
            name="username"
            required
            minLength={2}
            autoComplete="username"
            placeholder={t("usernamePlaceholder")}
            className={inputClass}
          />
        </label>
        <label className={labelClass}>
          {t("email")}
          <input
            type="email"
            name="email"
            required
            autoComplete="email"
            // React resets the form after the action; keep the e-mail typed
            defaultValue={state.email}
            placeholder={t("emailPlaceholder")}
            className={inputClass}
          />
        </label>
        <label className={labelClass}>
          {t("password")}
          <PasswordInput
            name="password"
            minLength={6}
            autoComplete="new-password"
            placeholder={t("passwordPlaceholder")}
            className={inputClass}
          />
        </label>
        <SubmitButton pendingText={t("pending")} className={submitClass}>
          {t("submit")}
        </SubmitButton>
        <p className="text-center text-xs leading-relaxed text-muted/80">
          {t.rich("acceptTerms", {
            cgu: (chunks) => (
              <Link href="/cgu" className={linkClass}>
                {chunks}
              </Link>
            ),
            privacy: (chunks) => (
              <Link href="/confidentialite" className={linkClass}>
                {chunks}
              </Link>
            ),
          })}
        </p>
      </form>

      <Divider label={t("or")} />
      <p className="mt-6 text-center text-sm text-muted">
        {t("alreadyHaveAccount")}{" "}
        <Link href="/login" replace className={linkClass}>
          {t("signIn")}
        </Link>
      </p>
    </>
  );
}
