import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import PageTitle from "@/components/admin/patterns/PageTitle";
import { UP_STATE } from "@/components/layout/routeDirection";
import { buttonClass } from "@/components/ui/interaction";
import { usePageTitle } from "@/hooks/usePageTitle";

/**
 * An admin address that matches no page (a stale bookmark, an old email link,
 * a typo): said plainly inside the admin shell, with the way back to the jobs
 * home, instead of the public 404.
 */
export default function AdminNotFoundPage() {
  const { t } = useTranslation("admin");
  usePageTitle(t("admin:notFound.title"));
  return (
    <div className="py-14">
      <PageTitle title={t("admin:notFound.headline")} subtitle={t("admin:notFound.description")}>
        <div className="mt-5">
          <Link to="/admin" state={UP_STATE} className={`${buttonClass({ variant: "link", size: "control-sm" })} -mx-3`}>
            {t("admin:notFound.back")}
          </Link>
        </div>
      </PageTitle>
    </div>
  );
}
