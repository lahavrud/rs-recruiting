import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import Button from "@/components/ui/Button";
import SeoHead from "@/components/ui/SeoHead";
import { useAuth } from "@/hooks/useAuth";

export default function NotFoundPage() {
  const { t } = useTranslation('ui');
  const navigate = useNavigate();
  // A logged-out visitor sent to /dashboard only bounces to the login page,
  // so they get the public ways on instead.
  const { isAuthenticated } = useAuth();

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-page">
      <SeoHead title={t("ui:notFound.title")} description="" noIndex />
      <h1 className="text-6xl font-bold text-white/20">{t("ui:notFound.title")}</h1>
      <p className="mt-4 text-lg text-white/45">{t("ui:notFound.message")}</p>
      {isAuthenticated ? (
        <Button
          variant="primary"
          size="lg"
          className="mt-6"
          onClick={() => navigate("/dashboard")}
        >
          {t("ui:notFound.goToDashboard")}
        </Button>
      ) : (
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button variant="primary" size="lg" onClick={() => navigate("/")}>
            {t("ui:notFound.goHome")}
          </Button>
          <Button variant="outline" size="lg" onClick={() => navigate("/jobs")}>
            {t("ui:notFound.goToJobs")}
          </Button>
        </div>
      )}
    </div>
  );
}
