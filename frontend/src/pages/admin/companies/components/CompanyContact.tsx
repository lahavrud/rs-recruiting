import { useTranslation } from "react-i18next";

import { ContactItem } from "@/pages/admin/job/components/ContactIcons";
import { telHref, whatsappNumber } from "@/pages/admin/job/jobPageUtils";

/**
 * A company's contact person as icons (WhatsApp, call, email), as on the job page. The
 * icons sit at the row's end edge, so the last one's tip opens inward.
 */
export default function CompanyContact({
  companyName,
  person,
  mobile,
  email,
}: {
  companyName: string;
  person: string;
  mobile: string | null | undefined;
  email: string | null | undefined;
}) {
  const { t } = useTranslation("admin");
  const wa = whatsappNumber(mobile);
  const tel = telHref(mobile);
  const name = person || companyName;
  return (
    <div
      role="group"
      aria-label={t("admin:companiesList.contactLabel", { name: companyName })}
      className="pointer-events-none relative z-10 -me-2 flex items-center gap-0.5"
    >
      {wa && <ContactItem kind="whatsapp" href={`https://wa.me/${wa}`} label={t("admin:jobPage.contact.whatsapp")} name={name} />}
      {tel && <ContactItem kind="phone" href={tel} label={t("admin:jobPage.contact.phone")} name={name} tipAlign={email ? undefined : "end"} />}
      {email && <ContactItem kind="email" href={`mailto:${email}`} label={t("admin:jobPage.contact.email")} name={name} tipAlign="end" />}
    </div>
  );
}
