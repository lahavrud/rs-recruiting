import { useTranslation } from "react-i18next";

import HistoryList from "@/components/admin/patterns/HistoryList";

import type { usePersonHistory } from "../usePersonPage";

/** The history: consent and terms, CV changes, each application's moves, newest first. */
export default function PersonHistory({ history }: { history: ReturnType<typeof usePersonHistory> }) {
  const { t } = useTranslation("admin");
  return (
    <section aria-labelledby="person-history" className="border-t border-line py-8">
      <h2 id="person-history" className="text-body font-bold text-fg">
        {t("admin:person.history.title")}
      </h2>
      <HistoryList history={history} />
    </section>
  );
}
