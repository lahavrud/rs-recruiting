import { useTranslation } from "react-i18next";

import PageHeader from "@/components/ui/PageHeader";
import SessionsSection from "@/components/ui/SessionsSection";
import { usePageTitle } from "@/hooks/usePageTitle";

import MfaRecoveryCard from "./components/MfaRecoveryCard";

export default function AdminProfilePage() {
  const { t } = useTranslation("admin");
  usePageTitle(t("admin:profile.eyebrow"));

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        isPageTitle
        eyebrow={t("admin:profile.eyebrow")}
        subtitle={t("admin:profile.subtitle")}
      />
      <div className="mt-6 space-y-6">
        <SessionsSection headingLevel={2} />
        <MfaRecoveryCard />
      </div>
    </div>
  );
}
