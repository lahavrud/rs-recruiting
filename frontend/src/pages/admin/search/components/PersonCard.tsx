import { useState } from "react";

import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import ApplicationLink from "@/components/admin/patterns/ApplicationLink";
import Button from "@/components/ui/Button";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { buttonClass } from "@/components/ui/interaction";
import ResumeButton from "@/components/ui/ResumeViewer";
import { useToast } from "@/hooks/useToast";
import { ContactItem } from "@/pages/admin/job/components/ContactIcons";
import { telHref, whatsappNumber } from "@/pages/admin/job/jobPageUtils";
import type { CandidateSearchHit } from "@/types/candidates";

import { erasePerson } from "../useCandidateSearch";

/**
 * A person, from the search: how to reach them, every application they made (each opens
 * its job page on them), their CV, and the privacy delete. `onBusy` tells the dialog around it
 * that a layer of its own (the CV viewer, the delete confirmation) is open over it.
 */
export default function PersonCard({
  person,
  onNavigate,
  onDeleted,
  onBusy,
}: {
  person: CandidateSearchHit;
  onNavigate: () => void;
  onDeleted: (id: number) => void;
  onBusy: (busy: boolean) => void;
}) {
  const { t } = useTranslation("admin");
  const toast = useToast();
  const [isConfirming, setConfirming] = useState(false);
  const [isDeleting, setDeleting] = useState(false);
  const name = person.full_name;
  const wa = whatsappNumber(person.phone);
  const tel = telHref(person.phone);

  const confirm = (open: boolean) => {
    setConfirming(open);
    onBusy(open);
  };

  async function erase() {
    setDeleting(true);
    try {
      const outcome = await erasePerson(person.id);
      toast.success(t(outcome === "deleted" ? "admin:search.person.deleted" : "admin:search.person.alreadyDeleted"));
      confirm(false);
      onDeleted(person.id);
    } catch {
      toast.error(t("admin:search.person.deleteFailed"));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <article aria-labelledby={`person-${person.id}`} className="space-y-6">
      <header className="space-y-2">
        <h2 id={`person-${person.id}`} dir="auto" className="text-title font-medium text-fg">
          {name}
        </h2>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div role="group" aria-label={t("admin:jobPage.contact.label", { name })} className="-ms-2 flex items-center gap-0.5">
            {wa && <ContactItem kind="whatsapp" href={`https://wa.me/${wa}`} label={t("admin:jobPage.contact.whatsapp")} name={name} tipAlign="start" />}
            {tel && <ContactItem kind="phone" href={tel} label={t("admin:jobPage.contact.phone")} name={name} />}
            <ContactItem kind="email" href={`mailto:${person.email}`} label={t("admin:jobPage.contact.email")} name={name} />
            {person.linkedin_url && <ContactItem kind="linkedin" href={person.linkedin_url} label={t("admin:jobPage.contact.linkedin")} name={name} />}
          </div>
          <div className="flex min-w-0 flex-col text-small text-fg-muted">
            {person.phone && (
              <span dir="ltr" className="text-start tabular-nums">
                {person.phone}
              </span>
            )}
            <span dir="ltr" className="truncate text-start">
              {person.email}
            </span>
          </div>
          <div className="ms-auto">
            {person.resume_path ? (
              <ResumeButton
                resumePath={person.resume_path}
                candidateName={name}
                label={t("admin:search.person.cv")}
                onOpenChange={onBusy}
                className={buttonClass({ variant: "secondary", size: "control-sm" })}
              />
            ) : (
              <span className="text-small text-fg-muted">{t("admin:search.person.noCv")}</span>
            )}
          </div>
        </div>
      </header>

      <Link
        to={`/admin/candidates/${person.id}`}
        onClick={onNavigate}
        className={`${buttonClass({ variant: "outline", size: "control-sm" })} -ms-3`}
      >
        {t("admin:person.openFull")}
        <span className="sr-only"> {name}</span>
      </Link>

      <section aria-labelledby={`person-${person.id}-apps`}>
        <h3 id={`person-${person.id}-apps`} className="text-small font-medium text-fg-muted">
          {t("admin:search.person.applications", { count: person.applications.length })}
        </h3>
        {person.applications.length === 0 ? (
          <p className="mt-2 text-small text-fg-muted">{t("admin:search.person.noApplications")}</p>
        ) : (
          <ul className="mt-2 divide-y divide-line border-t border-line">
            {person.applications.map((app) => (
              <li key={app.id} className="py-2.5">
                <ApplicationLink app={app} onNavigate={onNavigate} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <footer className="border-t border-line pt-4">
        <Button variant="destructive-quiet" size="control-sm" onClick={() => confirm(true)} className="-ms-3">
          {t("admin:search.person.delete")}
        </Button>
        <p className="mt-2 max-w-[62ch] text-small text-fg-muted">{t("admin:search.person.deleteNote")}</p>
      </footer>

      <ConfirmDialog
        open={isConfirming}
        onOpenChange={(open) => {
          if (!isDeleting) confirm(open);
        }}
        title={t("admin:search.person.deleteTitle", { name })}
        message={t("admin:search.person.deleteMessage")}
        confirmLabel={t("admin:search.person.deleteConfirm")}
        variant="destructive"
        isPending={isDeleting}
        confirmPhrase={{ value: name, label: t("admin:search.person.deletePhrase", { name }) }}
        onConfirm={erase}
      />
    </article>
  );
}
