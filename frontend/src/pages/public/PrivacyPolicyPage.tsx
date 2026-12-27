import { useTranslation } from "react-i18next";

import LegalProse from "@/components/ui/LegalProse";
import PolicyLayout from "@/pages/public/components/PolicyLayout";

export default function PrivacyPolicyPage() {
  const { t } = useTranslation("legal");
  return (
    <PolicyLayout
      title={t("legal:privacy.title")}
      eyebrow={t("legal:privacy.updated")}
      canonicalPath="/privacy-policy"
    >
      <LegalProse bodyKey="legal:privacy.body" />
    </PolicyLayout>
  );
}
