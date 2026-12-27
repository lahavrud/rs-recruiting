import { useState, type FormEvent } from "react";

import { useTranslation } from "react-i18next";

import SettingsGroup from "@/components/admin/patterns/SettingsGroup";
import SettingsRow from "@/components/admin/patterns/SettingsRow";
import Button from "@/components/ui/Button";
import ErrorState from "@/components/ui/ErrorState";
import Skeleton from "@/components/ui/Skeleton";
import { useToast } from "@/hooks/useToast";
import { ADMIN_INPUT_CLS } from "@/styles/forms";
import type { AdminProfile, AdminProfileUpdate } from "@/types/auth";

import { profileErrors, profileUpdate } from "../settingsFormUtils";
import { useAdminProfile } from "../useSettingsData";

/** The profile tab: the admin's name and phone, with the login email shown (it is not changed here). */
export default function ProfileTab() {
  // The anchor an old `#profile` link lands on, present while the profile loads too.
  return (
    <div id="profile" tabIndex={-1} className="scroll-mt-6 focus:outline-none">
      <ProfileBody />
    </div>
  );
}

function ProfileBody() {
  const { t } = useTranslation(["admin", "common"]);
  const { profile, loading, error, reload, save } = useAdminProfile();

  if (error != null && !profile) {
    return (
      <ErrorState
        variant="plain"
        message={t("admin:settings.profile.loadError")}
        retryLabel={t("common:retry")}
        onRetry={reload}
      />
    );
  }
  if (loading || !profile) {
    return (
      <div role="status" aria-busy="true" className="space-y-4">
        <Skeleton shape="line" className="h-5 w-40" />
        <Skeleton className="h-control w-full" />
        <Skeleton className="h-control w-full" />
        <Skeleton className="h-control w-full" />
      </div>
    );
  }
  return <ProfileForm profile={profile} onSave={save} />;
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
    <form noValidate onSubmit={handleSubmit}>
      <SettingsGroup
        title={t("admin:settings.profile.group")}
        footer={
          // Not `disabled`: after a save the form is clean again, and a focused button that turns
          // disabled drops focus to <body>. It stays focusable and does nothing (handleSubmit
          // ignores a clean form); the aria-disabled classes paint the neutral inactive look.
          <Button
            type="submit"
            size="control-sm"
            pending={isSaving}
            aria-disabled={!isDirty || undefined}
            className="aria-disabled:cursor-not-allowed aria-disabled:bg-action-disabled aria-disabled:text-on-action-disabled aria-disabled:hover:bg-action-disabled aria-disabled:active:bg-action-disabled"
          >
            {t("admin:settings.profile.save")}
          </Button>
        }
      >
        <SettingsRow
          label={t("admin:settings.profile.name")}
          htmlFor="settings-name"
          error={shown.name ? t(shown.name) : undefined}
        >
          <input
            id="settings-name"
            autoComplete="name"
            value={name}
            aria-invalid={shown.name ? true : undefined}
            aria-describedby={shown.name ? "settings-name-error" : undefined}
            onChange={(e) => setName(e.target.value)}
            className={ADMIN_INPUT_CLS}
          />
        </SettingsRow>
        <SettingsRow
          label={t("admin:settings.profile.phone")}
          htmlFor="settings-phone"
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
            aria-describedby={shown.phone ? "settings-phone-error" : undefined}
            onChange={(e) => setPhone(e.target.value)}
            className={`text-end ${ADMIN_INPUT_CLS}`}
          />
        </SettingsRow>
        <SettingsRow label={t("admin:settings.profile.email")} hint={t("admin:settings.profile.emailHint")}>
          <p className="text-(length:--text-body) text-fg">
            <bdi dir="ltr">{profile.email}</bdi>
          </p>
        </SettingsRow>
      </SettingsGroup>
    </form>
  );
}
