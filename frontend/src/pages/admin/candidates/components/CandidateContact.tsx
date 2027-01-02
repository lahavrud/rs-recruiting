import { useTranslation } from "react-i18next";

import { ContactItem } from "@/pages/admin/job/components/ContactIcons";
import { telHref, whatsappNumber } from "@/pages/admin/job/jobPageUtils";

/**
 * A person's ways to reach them as icons (WhatsApp, call, email), named for the person. Above
 * the row's cover link; only the icons catch the pointer (`ContactItem` is `pointer-events-auto`),
 * so the gaps between them open the row.
 */
export default function CandidateContact({ name, phone, email }: { name: string; phone: string | null; email: string }) {
  const { t } = useTranslation("admin");
  const wa = whatsappNumber(phone);
  const tel = telHref(phone);
  return (
    <div role="group" aria-label={t("admin:jobPage.contact.label", { name })} className="pointer-events-none relative z-10 -me-2 flex items-center gap-0.5">
      {wa && <ContactItem kind="whatsapp" href={`https://wa.me/${wa}`} label={t("admin:jobPage.contact.whatsapp")} name={name} />}
      {tel && <ContactItem kind="phone" href={tel} label={t("admin:jobPage.contact.phone")} name={name} />}
      <ContactItem kind="email" href={`mailto:${email}`} label={t("admin:jobPage.contact.email")} name={name} tipAlign="end" />
    </div>
  );
}
