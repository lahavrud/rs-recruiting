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
      {/* Like the other admin pages: an sr-only h1 the route focuses (the eyebrow can't carry data-page-heading). */}
      <h1 data-page-heading className="sr-only">
        {t("admin:profile.eyebrow")}
      </h1>
      <PageHeader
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
