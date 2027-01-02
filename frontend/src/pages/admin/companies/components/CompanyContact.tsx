import { useTranslation } from "react-i18next";

import { ContactLinks } from "@/pages/admin/job/components/ContactIcons";

/**
 * A company's contact person as icons (WhatsApp, call, email), as on the job page. The
 * icons sit at the row's end edge, so the last one's tip opens inward. The WhatsApp chat
 * greets the contact person (not the company) by first name.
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
  return (
    <ContactLinks
      name={person || companyName}
      groupLabel={t("admin:companiesList.contactLabel", { name: companyName })}
      audience="company"
      greet={person}
      phone={mobile}
      email={email}
      edge="end"
      className="pointer-events-none relative z-10 -me-2 flex items-center gap-0.5"
    />
  );
}
