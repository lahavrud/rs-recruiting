import { useState, type FormEvent } from "react";

import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import ErrorState from "@/components/ui/ErrorState";
import Field from "@/components/ui/Field";
import Icon from "@/components/ui/Icon";
import SettingsCard from "@/components/ui/SettingsCard";
import Skeleton from "@/components/ui/Skeleton";
import { useToast } from "@/hooks/useToast";
import { ADMIN_INPUT_CLS } from "@/styles/forms";
import type { AdminProfile, AdminProfileUpdate } from "@/types/auth";

import { profileErrors, profileUpdate } from "../settingsFormUtils";
import { useAdminProfile } from "../useSettingsData";

/** The admin's name and phone, with the login email shown (it is not changed here). */
export default function ProfileCard({ id }: { id: string }) {
  const { t } = useTranslation(["admin", "common"]);
  const { profile, loading, error, reload, save } = useAdminProfile();

  let body;
  if (error != null && !profile) {
    body = (
      <ErrorState
        variant="plain"
        message={t("admin:settings.profile.loadError")}
        retryLabel={t("common:retry")}
        onRetry={reload}
      />
    );
  } else if (loading || !profile) {
    body = (
      <div role="status" aria-busy="true" className="space-y-4">
        <Skeleton shape="line" className="h-5 w-56" />
        <Skeleton className="h-control w-full" />
        <Skeleton className="h-control w-full" />
      </div>
    );
  } else {
    body = <ProfileForm profile={profile} onSave={save} />;
  }

  return (
    <SettingsCard id={id} headingLevel={2} icon={<Icon name="account" size="sm" />} title={t("admin:settings.profile.title")}>
      {body}
    </SettingsCard>
  );
}

function ProfileForm({
  profile,
  onSave,
}: {
  profile: AdminProfile;
  onSave: (update: AdminProfileUpdate) => Promise<AdminProfile>;
}) {
  const { t } = useTranslation("admin");
  const toast = useToast();
  const [name, setName] = useState(profile.full_name ?? "");
  const [phone, setPhone] = useState(profile.phone ?? "");
  const [shown, setShown] = useState<ReturnType<typeof profileErrors>>({});
  const [isSaving, setIsSaving] = useState(false);

  const update = profileUpdate(profile, name, phone);
  const isDirty = Object.keys(update).length > 0;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (isSaving || !isDirty) return;
    const errors = profileErrors(name, phone);
    setShown(errors);
    if (Object.keys(errors).length > 0) return;
    setIsSaving(true);
    try {
      const saved = await onSave(update);
      setName(saved.full_name ?? "");
      setPhone(saved.phone ?? "");
      toast.success(t("admin:settings.profile.saved"));
    } catch {
      toast.error(t("admin:settings.profile.errors.generic"));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="space-y-4">
      <div>
        <p className="text-(length:--fs-label) text-fg-muted">{t("admin:settings.profile.email")}</p>
        <p dir="ltr" className="mt-1 text-start text-(length:--text-body) text-fg">
          {profile.email}
        </p>
        <p className="mt-1 text-(length:--fs-label) text-fg-muted">{t("admin:settings.profile.emailHint")}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id="settings-name"
          label={t("admin:settings.profile.name")}
          error={shown.name ? t(shown.name) : undefined}
        >
          <input
            id="settings-name"
            autoComplete="name"
            value={name}
            aria-invalid={shown.name ? true : undefined}
            onChange={(e) => setName(e.target.value)}
            className={ADMIN_INPUT_CLS}
          />
        </Field>
        <Field
          id="settings-phone"
          label={t("admin:settings.profile.phone")}
          error={shown.phone ? t(shown.phone) : undefined}
        >
          <input
            id="settings-phone"
            type="tel"
            dir="ltr"
            autoComplete="tel"
            placeholder="050-1234567"
            value={phone}
            aria-invalid={shown.phone ? true : undefined}
            onChange={(e) => setPhone(e.target.value)}
            className={`text-start ${ADMIN_INPUT_CLS}`}
          />
        </Field>
      </div>
      <div className="flex justify-end">
        <Button type="submit" size="control-sm" pending={isSaving} disabled={!isDirty}>
          {t("admin:settings.profile.save")}
        </Button>
      </div>
    </form>
  );
}
