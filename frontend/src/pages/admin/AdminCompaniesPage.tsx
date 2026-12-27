import { useState } from "react";

import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router-dom";

import ActiveFilterChip from "@/components/admin/ActiveFilterChip";
import SplitPaneLayout from "@/components/admin/SplitPaneLayout";
import Button from "@/components/ui/Button";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import PageHeader from "@/components/ui/PageHeader";
import SearchInput from "@/components/ui/SearchInput";
import { useDebounce } from "@/hooks/useDebounce";
import { usePageTitle } from "@/hooks/usePageTitle";
import { reloadPendingCompanies } from "@/hooks/usePendingCompanies";
import { useToast } from "@/hooks/useToast";
import { deleteCompany, deleteOrphanCompany } from "@/services/adminCompanies";
import type { CompanyProfileRead } from "@/types/auth";
import { queryDir } from "@/utils/phoneSearch";

import CompaniesList from "./companies/CompaniesList";
import CompanyActiveTab from "./components/CompanyActiveTab";
import CompanyRecordPane from "./components/CompanyRecordPane";
import CreateCompanyDialog from "./components/CreateCompanyDialog";
import EditCompanyDialog from "./components/EditCompanyDialog";

/**
 * `/admin/companies`: the companies list (`companies/CompaniesList`). `/admin/companies/:id`:
 * the company's page, its record beside a rail of the companies.
 */
export default function AdminCompaniesPage() {
  const { t } = useTranslation(["admin", "common"]);
  const toast = useToast();
  const navigate = useNavigate();
  const { id: rawId } = useParams<{ id?: string }>();
  const selectedId =
    rawId != null && !Number.isNaN(Number(rawId)) ? Number(rawId) : null;
  // An open record titles the page with its name (RecordPane's pageTitle).
  usePageTitle(selectedId == null ? t("admin:companies.title") : null);

  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounce(query, 200);
  const [isCreating, setIsCreating] = useState(false);
  // Record-pane–triggered edit/delete (list-row actions stay in CompanyActiveTab).
  const [editing, setEditing] = useState<CompanyProfileRead | null>(null);
  const [deletePending, setDeletePending] = useState<CompanyProfileRead | null>(null);
  const [isPendingMutation, setIsPendingMutation] = useState(false);
  // Increment to force CompanyActiveTab to reload its list.
  const [listReloadKey, setListReloadKey] = useState(0);

  function handleSelect(id: number) {
    navigate(`/admin/companies/${id}`);
  }

  async function handleDeleteFromPane() {
    if (!deletePending) return;
    setIsPendingMutation(true);
    try {
      // deletePending is a CompanyProfileRead; check user_id to pick the right endpoint.
      if (deletePending.user_id != null) {
        await deleteCompany(deletePending.user_id);
      } else {
        await deleteOrphanCompany(deletePending.id);
      }
      toast.success(t("admin:companies.deletedToast"));
      // A deleted company may have been one waiting for approval.
      reloadPendingCompanies();
      setDeletePending(null);
      setListReloadKey((k) => k + 1);
      navigate("/admin/companies");
    } catch {
      toast.error(t("admin:companies.active.deleteError"));
    } finally {
      setIsPendingMutation(false);
    }
  }

  const header = (
    <PageHeader
      eyebrow={t("admin:companies.title")}
      subtitle={t("admin:companies.subtitle")}
      action={
        <div className="flex w-full gap-2 sm:w-auto sm:items-center">
          <Button size="sm" onClick={() => setIsCreating(true)}>
            {t("admin:companies.newCompany")}
          </Button>
        </div>
      }
    />
  );

  const searchBar = (
    <div className="mb-3">
      <SearchInput
        value={query}
        onChange={setQuery}
        placeholder={t("admin:companies.searchPlaceholder")}
        isClearable
      />
    </div>
  );

  const filterChips = query.trim() ? (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <ActiveFilterChip
        label={`${t("common:search")}:`}
        value={`"${query.trim()}"`}
        valueDir={queryDir(query)}
        onRemove={() => setQuery("")}
      />
    </div>
  ) : null;

  const dialogs = (
    <>
      <CreateCompanyDialog
        open={isCreating}
        onClose={() => setIsCreating(false)}
        onCreated={(profile) => {
          setIsCreating(false);
          navigate(`/admin/companies/${profile.id}`);
        }}
      />
      <EditCompanyDialog
        profile={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          toast.success(t("admin:companies.savedToast"));
          setEditing(null);
          setListReloadKey((k) => k + 1);
        }}
      />
      <ConfirmDialog
        open={deletePending != null}
        onOpenChange={(o) => !o && setDeletePending(null)}
        title={t("admin:companies.deleteConfirmTitle", {
          name: deletePending?.name ?? "",
        })}
        message={t("admin:companies.active.deleteConfirm")}
        confirmLabel={t("admin:companies.deleteAction")}
        variant="danger"
        isPending={isPendingMutation}
        onConfirm={handleDeleteFromPane}
      />
    </>
  );

  if (selectedId == null) return <CompaniesList />;

  return (
    <SplitPaneLayout
      recordPresent={selectedId != null}
      showListLabel={t("admin:companies.record.showList")}
      hideListLabel={t("admin:companies.record.hideList")}
      rail={
        <>
          {/* No list h1 here: the open record's name is the page's h1 (CompanyRecordPane). */}
          {header}
          <div className="mb-3">{searchBar}</div>
          {filterChips}
          <div className="min-h-0 flex-1 overflow-y-auto">
            <CompanyActiveTab
              query={debouncedQuery}
              selectedId={selectedId}
              onSelect={handleSelect}
              reloadKey={listReloadKey}
              compact
            />
          </div>
        </>
      }
      record={
        <CompanyRecordPane
          companyId={selectedId}
          onEdit={setEditing}
          onDelete={setDeletePending}
        />
      }
    >
      {dialogs}
    </SplitPaneLayout>
  );
}
