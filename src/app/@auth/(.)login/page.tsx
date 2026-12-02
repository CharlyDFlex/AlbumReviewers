import { getTranslations } from "next-intl/server";
import { AuthModal } from "@/components/AuthModal";
import { AuthShell } from "@/components/AuthShell";
import { LoginForm } from "@/components/AuthForms";

// Intercepts client-side navigations to /login: shows the login form as a
// modal over the page the visitor is on. A direct visit or refresh renders
// app/login/page.tsx instead.
export default async function LoginModal() {
  const t = await getTranslations("Login");
  return (
    <AuthModal>
      <AuthShell eyebrow={t("eyebrow")} title={t("title")} subtitle={t("subtitle")}>
        <LoginForm />
      </AuthShell>
    </AuthModal>
  );
}
