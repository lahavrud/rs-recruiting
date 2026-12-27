import { useTranslation } from "react-i18next";

import { SUPPORT_EMAIL, supportMailto } from "@/constants/contact";
import PolicyLayout from "@/pages/public/components/PolicyLayout";
import {
  LAST_AUDITED,
  RESPONSE_WORKING_DAYS,
  STATEMENT_SECTIONS,
  STATEMENT_UPDATED,
  type StatementSection,
} from "@/pages/public/accessibilityStatement";
import { formatDateLong } from "@/utils/formatDate";

const HEADING_CLS = "text-base font-semibold text-white/85";
const TEXT_CLS = "text-sm leading-7 text-white/60";
const LINK_CLS =
  "text-copper underline decoration-copper/50 underline-offset-4 transition hover:text-gold hover:decoration-gold";

/**
 * הצהרת נגישות (`/accessibility`). The content is data: the dates and the
 * response time in `accessibilityStatement.ts`, the text and the lists in
 * `legal.json` → `accessibility`.
 */
export default function AccessibilityStatementPage() {
  const { t } = useTranslation("legal");
  return (
    <PolicyLayout
      title={t("legal:accessibility.title")}
      eyebrow={t("legal:accessibility.updated", {
        date: formatDateLong(STATEMENT_UPDATED),
      })}
      description={t("legal:accessibility.description")}
      canonicalPath="/accessibility"
    >
      <p className={TEXT_CLS}>{t("legal:accessibility.intro")}</p>
      {STATEMENT_SECTIONS.map((section) => (
        <StatementSectionBlock key={section.id} section={section} />
      ))}
    </PolicyLayout>
  );
}

function StatementSectionBlock({ section }: { section: StatementSection }) {
  const { t } = useTranslation("legal");
  const key = `legal:accessibility.${section.id}`;
  const headingId = `a11y-statement-${section.id}`;
  return (
    <section aria-labelledby={headingId} className="space-y-3 pt-4">
      <h2 id={headingId} className={HEADING_CLS}>
        {t(`${key}.title`)}
      </h2>
      {section.kind === "text" && <p className={TEXT_CLS}>{t(`${key}.body`)}</p>}
      {section.kind === "list" && <StatementList listKey={key} />}
      {section.kind === "contact" && <ContactBlock />}
    </section>
  );
}

function StatementList({ listKey }: { listKey: string }) {
  const { t, i18n } = useTranslation("legal");
  const items = t(`${listKey}.items`, {
    returnObjects: true,
    date: formatDateLong(LAST_AUDITED),
  }) as string[];
  const introKey = `${listKey}.intro`;
  return (
    <>
      {i18n.exists(introKey) && <p className={TEXT_CLS}>{t(introKey)}</p>}
      <ul className={`list-disc space-y-2 ps-5 marker:text-copper ${TEXT_CLS}`}>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </>
  );
}

function ContactBlock() {
  const { t } = useTranslation("legal");
  return (
    <>
      <p className={TEXT_CLS}>
        {t("legal:accessibility.contact.body")}{" "}
        <a
          href={supportMailto(t("legal:accessibility.contact.mailSubject"))}
          dir="ltr"
          className={LINK_CLS}
        >
          {SUPPORT_EMAIL}
        </a>
        .
      </p>
      <p className={TEXT_CLS}>{t("legal:accessibility.contact.details")}</p>
      <p className={TEXT_CLS}>
        {t("legal:accessibility.contact.response", { days: RESPONSE_WORKING_DAYS })}
      </p>
    </>
  );
}
