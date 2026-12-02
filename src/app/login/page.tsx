import { getTranslations } from "next-intl/server";
import { AuthShell } from "@/components/AuthShell";
import { LoginForm } from "@/components/AuthForms";

// Full-page version, for direct visits and refreshes. Links to /login from
// elsewhere in the app open app/@auth/(.)login instead — a modal over the
// current page.
export default async function LoginPage(props: PageProps<"/login">) {
  const t = await getTranslations("Login");
  const params = await props.searchParams;
  // Still accepted from the URL: /auth/callback redirects here with ?error=
  // when an e-mail confirmation link is invalid.
  const error = typeof params.error === "string" ? params.error : undefined;
  const message = typeof params.message === "string" ? params.message : undefined;

  return (
    <AuthShell eyebrow={t("eyebrow")} title={t("title")} subtitle={t("subtitle")}>
      <LoginForm initial={{ error, message }} />
    </AuthShell>
  );
}
