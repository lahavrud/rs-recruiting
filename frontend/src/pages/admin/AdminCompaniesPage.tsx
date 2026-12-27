import CompaniesList from "./companies/CompaniesList";

/**
 * `/admin/companies`: the companies list (`companies/CompaniesList`). A company opens its own
 * page, `/admin/companies/:id` (`company/AdminCompanyPage`).
 */
export default function AdminCompaniesPage() {
  return <CompaniesList />;
}
