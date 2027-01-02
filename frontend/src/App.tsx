import { Suspense, useEffect } from "react";

import { HelmetProvider } from "react-helmet-async";
import { BrowserRouter, Routes, Route, useLocation } from "react-router-dom";

import AdminRouteFallback from "@/components/admin/AdminRouteFallback";
import AdminRoute from "@/components/guards/AdminRoute";
import CandidateRoute from "@/components/guards/CandidateRoute";
import CompanyRoute from "@/components/guards/CompanyRoute";
import ProtectedRoute from "@/components/guards/ProtectedRoute";
import AppShell from "@/components/layout/AppShell";
import CookieConsent from "@/components/ui/CookieConsent";
import RouteErrorBoundary from "@/components/ui/RouteErrorBoundary";
import { AuthProvider } from "@/contexts/AuthContext";
// Eager — entry funnels Google + direct visits land on most often. Keeping
// these in the main bundle is critical for LCP / Core Web Vitals on the
// pages that receive organic search traffic.
import { AdminCandidatesListPage, AdminCandidatesPage, AdminCompaniesPage, AdminHomePage, AdminSettingsPage } from "@/pages/admin/adminNavRoutes";
import { AdminCompanyRoute } from "@/pages/admin/company/companyRoute";
import { AdminJobRoute } from "@/pages/admin/job/preloadJobPage";
import LegacyRedirect from "@/pages/admin/LegacyRedirect";
import { LEGACY_ADMIN_ROUTES } from "@/pages/admin/legacyRoutes";
import LoginPage from "@/pages/LoginPage";
import JobBoardPage from "@/pages/public/JobBoardPage";
import JobDetailPage from "@/pages/public/JobDetailPage";
import LandingPage from "@/pages/public/LandingPage";
import { analyticsAllowed } from "@/utils/consent";
import { lazyWithRetry } from "@/utils/lazyWithRetry";

// Lazy — secondary public pages + every behind-auth screen. Chunked out so
// they don't bloat the initial download for a visitor landing on / or /jobs.
// `lazyWithRetry` recovers gracefully from a stale-chunk crash when a deploy
// happens while a user has the SPA open (their tab's bundle references chunk
// hashes that no longer exist on the server).
const ApplicationPage = lazyWithRetry(() => import("@/pages/public/ApplicationPage"));
const AboutPage = lazyWithRetry(() => import("@/pages/public/AboutPage"));
const ContactPage = lazyWithRetry(() => import("@/pages/public/ContactPage"));
const PrivacyPolicyPage = lazyWithRetry(
  () => import("@/pages/public/PrivacyPolicyPage"),
);
const TermsPage = lazyWithRetry(() => import("@/pages/public/TermsPage"));
const AccessibilityStatementPage = lazyWithRetry(
  () => import("@/pages/public/AccessibilityStatementPage"),
);
const ArticlesIndexPage = lazyWithRetry(
  () => import("@/pages/public/ArticlesIndexPage"),
);
const JobCategoryPage = lazyWithRetry(() => import("@/pages/public/JobCategoryPage"));
const ArticlePage = lazyWithRetry(() => import("@/pages/public/ArticlePage"));
const RegisterPage = lazyWithRetry(() => import("@/pages/RegisterPage"));
const RegisterCandidatePage = lazyWithRetry(
  () => import("@/pages/RegisterCandidatePage"),
);
const ActivatePage = lazyWithRetry(() => import("@/pages/ActivatePage"));
const ForgotPasswordPage = lazyWithRetry(() => import("@/pages/ForgotPasswordPage"));
const ResetPasswordPage = lazyWithRetry(() => import("@/pages/ResetPasswordPage"));
const UnsubscribePage = lazyWithRetry(() => import("@/pages/UnsubscribePage"));
const DashboardPage = lazyWithRetry(() => import("@/pages/DashboardPage"));
const NotFoundPage = lazyWithRetry(() => import("@/pages/NotFoundPage"));
const MfaSetupPage = lazyWithRetry(() => import("@/pages/admin/MfaSetupPage"));
const AdminNotFoundPage = lazyWithRetry(() => import("@/pages/admin/AdminNotFoundPage"));
const ApplicationRecordRoute = lazyWithRetry(() => import("@/pages/admin/ApplicationRecordRoute"));
const CompanyJobsPage = lazyWithRetry(() => import("@/pages/company/CompanyJobsPage"));
const CompanyPostJobPage = lazyWithRetry(() => import("@/pages/company/CompanyPostJobPage"));
const CompanyEditJobPage = lazyWithRetry(() => import("@/pages/company/CompanyEditJobPage"));
const CompanyJobKanbanPage = lazyWithRetry(
  () => import("@/pages/company/CompanyJobKanbanPage"),
);
const CompanyProfilePage = lazyWithRetry(
  () => import("@/pages/company/CompanyProfilePage"),
);
const CandidateProfilePage = lazyWithRetry(
  () => import("@/pages/candidate/CandidateProfilePage"),
);
const CandidateApplicationsPage = lazyWithRetry(
  () => import("@/pages/candidate/CandidateApplicationsPage"),
);
const CandidateApplicationDetailPage = lazyWithRetry(
  () => import("@/pages/candidate/CandidateApplicationDetailPage"),
);
const DeleteAccountConfirmPage = lazyWithRetry(
  () => import("@/pages/candidate/DeleteAccountConfirmPage"),
);

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

/** Push a page_view event to GTM's dataLayer on every SPA route change.
 *  GTM only fires once on initial load by default — without this, every
 *  client-side navigation would be invisible to GA4 / Tag Manager.
 *  No-ops when dataLayer isn't present (dev build with no VITE_GTM_ID) or
 *  without analytics consent. */
function GtmPageView() {
  const { pathname } = useLocation();
  useEffect(() => {
    const dl = (window as unknown as { dataLayer?: unknown[] }).dataLayer;
    // Queued page views would reach Google once GTM loads: none from before consent.
    if (Array.isArray(dl) && analyticsAllowed()) {
      dl.push({ event: "page_view", page_path: pathname });
    }
  }, [pathname]);
  return null;
}

/** Minimal placeholder while a lazy route chunk loads. Matches the dark
 *  page background so there's no light-flash, and shows a subtle copper
 *  ring so the user knows something is happening. */
function RouteFallback() {
  const { pathname } = useLocation();
  // Admin pages load inside the admin shell: show their own skeleton, not a spinner on a blank page.
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return <AdminRouteFallback />;
  return (
    <div className="flex min-h-screen items-center justify-center bg-page">
      <div
        className="h-9 w-9 animate-spin rounded-full border-2 border-copper/30 border-t-copper"
        role="status"
        aria-label="טוען…"
      />
    </div>
  );
}

export default function App() {
  return (
    <HelmetProvider>
      <BrowserRouter>
        <ScrollToTop />
        <GtmPageView />
        <AuthProvider>
          <AppShell>
            <Suspense fallback={<RouteFallback />}>
              {/* Every route here must also be in the CloudFront Function's allowlist
                  (rs-recruiting-infra tofu/modules/edge/templates/edge-router.js, ROUTES),
                  except the `*` and `/admin/*` catch-alls: they are deliberately left
                  off so unknown paths answer 404. A route missing there still renders,
                  but with HTTP status 404, so crawlers drop it; a prerendered public
                  route also needs its /api/og mapping there. Check with
                  APP_TSX=<absolute path of this file> node --test
                  tofu/modules/edge/tests/edge-router.test.mjs in the infra repo. */}
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route path="/register" element={<RegisterPage />} />
                <Route path="/register-candidate" element={<RegisterCandidatePage />} />
                <Route path="/activate" element={<ActivatePage />} />
                <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                <Route path="/reset-password" element={<ResetPasswordPage />} />
                {/* The unsubscribe link in the status emails: public, no login */}
                <Route path="/unsubscribe" element={<UnsubscribePage />} />

                {/* Public landing page */}
                <Route path="/" element={<LandingPage />} />

                {/* Public informational pages */}
                <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
                <Route path="/terms" element={<TermsPage />} />
                <Route path="/accessibility" element={<AccessibilityStatementPage />} />
                <Route path="/about" element={<AboutPage />} />
                <Route path="/contact" element={<ContactPage />} />

                {/* Public job board */}
                <Route path="/jobs" element={<JobBoardPage />} />
                <Route path="/jobs/category/:slug" element={<JobCategoryPage />} />
                <Route
                  path="/jobs/:id"
                  element={
                    <RouteErrorBoundary>
                      <JobDetailPage />
                    </RouteErrorBoundary>
                  }
                />
                <Route
                  path="/jobs/:id/apply"
                  element={
                    <RouteErrorBoundary>
                      <ApplicationPage />
                    </RouteErrorBoundary>
                  }
                />

                {/* Public articles */}
                <Route path="/articles" element={<ArticlesIndexPage />} />
                <Route
                  path="/articles/:slug"
                  element={
                    <RouteErrorBoundary>
                      <ArticlePage />
                    </RouteErrorBoundary>
                  }
                />

                {/* Shared authenticated dashboard */}
                <Route
                  path="/dashboard"
                  element={
                    <ProtectedRoute>
                      <DashboardPage />
                    </ProtectedRoute>
                  }
                />

                {/* Admin-only routes */}
                <Route
                  path="/admin"
                  element={
                    <AdminRoute>
                      <RouteErrorBoundary>
                        <AdminHomePage />
                      </RouteErrorBoundary>
                    </AdminRoute>
                  }
                />
                <Route
                  path="/admin/companies"
                  element={
                    <AdminRoute>
                      <RouteErrorBoundary>
                        <AdminCompaniesPage />
                      </RouteErrorBoundary>
                    </AdminRoute>
                  }
                />
                <Route
                  path="/admin/companies/:id"
                  element={
                    <AdminRoute>
                      <RouteErrorBoundary>
                        <AdminCompanyRoute />
                      </RouteErrorBoundary>
                    </AdminRoute>
                  }
                />
                <Route
                  path="/admin/jobs/:jobId"
                  element={
                    <AdminRoute>
                      <RouteErrorBoundary>
                        <AdminJobRoute />
                      </RouteErrorBoundary>
                    </AdminRoute>
                  }
                />
                {/* The old record's address (emails, bookmarks): the job page with the candidate open. */}
                <Route
                  path="/admin/applications/:id"
                  element={
                    <AdminRoute>
                      <RouteErrorBoundary>
                        <ApplicationRecordRoute />
                      </RouteErrorBoundary>
                    </AdminRoute>
                  }
                />
                {/* Removed admin pages: old bookmarks and emails land on their new home. */}
                {LEGACY_ADMIN_ROUTES.map(({ path, to }) => (
                  <Route key={path} path={path} element={<LegacyRedirect to={to} />} />
                ))}
                <Route
                  path="/admin/candidates"
                  element={
                    <AdminRoute>
                      <RouteErrorBoundary>
                        <AdminCandidatesListPage />
                      </RouteErrorBoundary>
                    </AdminRoute>
                  }
                />
                <Route
                  path="/admin/candidates/:id"
                  element={
                    <AdminRoute>
                      <RouteErrorBoundary>
                        <AdminCandidatesPage />
                      </RouteErrorBoundary>
                    </AdminRoute>
                  }
                />
                <Route
                  path="/admin/settings"
                  element={
                    <AdminRoute>
                      <RouteErrorBoundary>
                        <AdminSettingsPage />
                      </RouteErrorBoundary>
                    </AdminRoute>
                  }
                />
                <Route
                  path="/admin/mfa-setup"
                  element={
                    <AdminRoute>
                      <MfaSetupPage />
                    </AdminRoute>
                  }
                />

                {/* Any other admin address: a not-found page inside the admin shell, not the public 404. */}
                <Route
                  path="/admin/*"
                  element={
                    <AdminRoute>
                      <RouteErrorBoundary>
                        <AdminNotFoundPage />
                      </RouteErrorBoundary>
                    </AdminRoute>
                  }
                />

                {/* Company-only routes */}
                <Route
                  path="/company/jobs"
                  element={
                    <CompanyRoute>
                      <RouteErrorBoundary>
                        <CompanyJobsPage />
                      </RouteErrorBoundary>
                    </CompanyRoute>
                  }
                />
                <Route
                  path="/company/jobs/new"
                  element={
                    <CompanyRoute>
                      <RouteErrorBoundary>
                        <CompanyPostJobPage />
                      </RouteErrorBoundary>
                    </CompanyRoute>
                  }
                />
                <Route
                  path="/company/jobs/:jobId/edit"
                  element={
                    <CompanyRoute>
                      <RouteErrorBoundary>
                        <CompanyEditJobPage />
                      </RouteErrorBoundary>
                    </CompanyRoute>
                  }
                />
                <Route
                  path="/company/jobs/:jobId"
                  element={
                    <CompanyRoute>
                      <RouteErrorBoundary>
                        <CompanyJobKanbanPage />
                      </RouteErrorBoundary>
                    </CompanyRoute>
                  }
                />
                <Route
                  path="/company/profile"
                  element={
                    <CompanyRoute>
                      <RouteErrorBoundary>
                        <CompanyProfilePage />
                      </RouteErrorBoundary>
                    </CompanyRoute>
                  }
                />

                {/* Candidate-only routes (Sprint 11 / #608, #609) */}
                <Route
                  path="/candidate/profile"
                  element={
                    <CandidateRoute>
                      <RouteErrorBoundary>
                        <CandidateProfilePage />
                      </RouteErrorBoundary>
                    </CandidateRoute>
                  }
                />
                <Route
                  path="/candidate/applications"
                  element={
                    <CandidateRoute>
                      <RouteErrorBoundary>
                        <CandidateApplicationsPage />
                      </RouteErrorBoundary>
                    </CandidateRoute>
                  }
                />
                <Route
                  path="/candidate/applications/:id"
                  element={
                    <CandidateRoute>
                      <RouteErrorBoundary>
                        <CandidateApplicationDetailPage />
                      </RouteErrorBoundary>
                    </CandidateRoute>
                  }
                />

                {/* Account deletion confirmation — public, accessed via emailed link */}
                <Route
                  path="/candidate/delete-account"
                  element={
                    <RouteErrorBoundary>
                      <DeleteAccountConfirmPage />
                    </RouteErrorBoundary>
                  }
                />

                {/* Catch-all */}
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </Suspense>
          </AppShell>
        </AuthProvider>
        {/* After the page in the DOM, so the skip link is the first Tab stop; it is fixed,
            so where it shows doesn't change. */}
        <CookieConsent />
      </BrowserRouter>
    </HelmetProvider>
  );
}
