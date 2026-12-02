import { getTranslations } from "next-intl/server";
import { AuthModal } from "@/components/AuthModal";
import { AuthShell } from "@/components/AuthShell";
import { SignupForm } from "@/components/AuthForms";

// Intercepts client-side navigations to /signup: shows the signup form as a
// modal over the page the visitor is on. A direct visit or refresh renders
// app/signup/page.tsx instead.
export default async function SignupModal() {
  const t = await getTranslations("Signup");
  return (
    <AuthModal>
      <AuthShell eyebrow={t("eyebrow")} title={t("title")} subtitle={t("subtitle")}>
        <SignupForm />
      </AuthShell>
    </AuthModal>
  );
}
