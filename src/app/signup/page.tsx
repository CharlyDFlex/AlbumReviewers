import { getTranslations } from "next-intl/server";
import { AuthShell } from "@/components/AuthShell";
import { SignupForm } from "@/components/AuthForms";

// Full-page version, for direct visits and refreshes. Links to /signup from
// elsewhere in the app open app/@auth/(.)signup instead — a modal over the
// current page.
export default async function SignupPage() {
  const t = await getTranslations("Signup");

  return (
    <AuthShell eyebrow={t("eyebrow")} title={t("title")} subtitle={t("subtitle")}>
      <SignupForm />
    </AuthShell>
  );
}
