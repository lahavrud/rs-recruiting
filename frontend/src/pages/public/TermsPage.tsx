import { useTranslation } from "react-i18next";

import LegalProse from "@/components/ui/LegalProse";
import PolicyLayout from "@/pages/public/components/PolicyLayout";

export default function TermsPage() {
  const { t } = useTranslation("legal");
  return (
    <PolicyLayout
      title={t("legal:terms.title")}
      eyebrow={t("legal:terms.updated")}
      canonicalPath="/terms"
    >
      <LegalProse bodyKey="legal:terms.body" />
    </PolicyLayout>
  );
}
