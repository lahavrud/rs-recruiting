import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import { resetJobCountsCache } from "@/hooks/useJobCounts";
import AdminJobPage from "@/pages/admin/job/AdminJobPage";
import type { ApplicationWithDetails, DeclineEmailPreview } from "@/types/candidates";
import { ApplicationStatus, JobStatus } from "@/types/enums";

const { mockGetApplications, mockUpdateStatus, mockPreview, mockGetJob, mockCounts, mockToast } = vi.hoisted(() => ({
  mockGetApplications: vi.fn(),
  mockUpdateStatus: vi.fn(),
  mockPreview: vi.fn(),
  mockGetJob: vi.fn(),
  mockCounts: vi.fn(),
  mockToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/services/adminApplications", () => ({
  getApplications: mockGetApplications,
  getApplication: vi.fn(),
  updateApplicationStatus: mockUpdateStatus,
  getDeclineEmailPreview: mockPreview,
  getApplicationActivity: vi.fn().mockResolvedValue({ items: [], next_cursor: null }),
  getApplicationNotes: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "1", email: "admin@example.com", role: "ADMIN" } }) }));
vi.mock("@/services/adminJobs", () => ({
  getJob: mockGetJob,
  getJobApplicationCounts: mockCounts,
  deleteJob: vi.fn(),
  updateJob: vi.fn(),
}));
vi.mock("@/services/adminCandidates", () => ({
  fetchResumeBlob: vi.fn().mockRejectedValue(new Error("no file in tests")),
}));
vi.mock("@/hooks/useToast", () => ({ useToast: () => mockToast }));

const FRESH = 1;
const REOPENED = 2;
const SUPPRESSED = 3;
const OPTED_OUT = 4;
const EMAILED_AT = "2026-12-01T08:00:00Z";
const SEND = "דחייה ושליחת מייל";
const SKIP = "דחייה בלי מייל";

function app(
  id: number,
  name: string,
  declineEmailedAt: string | null,
  suppressed = false,
  statusEmailsOffAt: string | null = null,
): ApplicationWithDetails {
  return {
    id,
    job_id: 7,
    candidate_id: id,
    status: ApplicationStatus.PENDING_ADMIN_REVIEW,
    decline_emailed_at: declineEmailedAt,
    candidate_email_suppressed: suppressed,
    created_at: "2026-12-10T08:00:00Z",
    updated_at: "2026-12-10T08:00:00Z",
    admin_notes: null,
    salary_expectations: null,
    service_concept: null,
    strength: null,
    growth_area: null,
    pushed_by_admin_id: null,
    candidate: {
      id,
      full_name: name,
      email: `${id}@example.com`,
      phone: "0500000000",
      linkedin_url: null,
      resume_path: null,
      status_emails_off_at: statusEmailsOffAt,
    },
    job: { id: 7, title: "מנהל מתקנים" },
  } as unknown as ApplicationWithDetails;
}

function preview(over: Partial<DeclineEmailPreview> = {}): DeclineEmailPreview {
  return {
    to: "1@example.com",
    subject: "עדכון בנוגע למועמדותך למשרת מנהל מתקנים — RS Recruiting",
    html_body: "<html><body><p>דנה שלום,</p></body></html>",
    decline_emailed_at: null,
    ...over,
  };
}

async function openDecline(candidate: number, name: string) {
  render(
    <MemoryRouter initialEntries={[`/admin/jobs/7?stage=new&candidate=${candidate}`]}>
      <Routes>
        <Route path="/admin/jobs/:jobId" element={<AdminJobPage />} />
      </Routes>
    </MemoryRouter>,
  );
  const page = await screen.findByRole("article", { name });
  fireEvent.click(within(page).getByRole("button", { name: "דחייה" }));
  return { page, dialog: await screen.findByRole("dialog") };
}

beforeEach(() => {
  vi.clearAllMocks();
  resetJobCountsCache();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
  window.matchMedia = ((q: string) => ({
    matches: true,
    media: q,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  mockGetApplications.mockResolvedValue({
    items: [
      app(FRESH, "דנה אחת", null),
      app(REOPENED, "נועה שתיים", EMAILED_AT),
      app(SUPPRESSED, "רון שלוש", null, true),
      app(OPTED_OUT, "טל ארבע", null, false, EMAILED_AT),
    ],
    next_cursor: null,
  });
  mockGetJob.mockResolvedValue({ id: 7, title: "מנהל מתקנים", location: "תל אביב", company_id: 1, status: JobStatus.PUBLISHED });
  mockCounts.mockResolvedValue([]);
  mockPreview.mockResolvedValue(preview());
  mockUpdateStatus.mockImplementation((id: number, body: { status: ApplicationStatus }) =>
    Promise.resolve({ id, status: body.status, updated_at: "2026-12-26T10:00:00Z", decline_emailed_at: null }),
  );
});

describe("the decline step", () => {
  it("defaults to sending the email, and sends the choice with the status it was made on", async () => {
    const { dialog } = await openDecline(FRESH, "דנה אחת");
    expect(within(dialog).getByRole("radio", { name: /שליחת מייל דחייה/ })).toBeChecked();
    expect(within(dialog).getByText(/יישלח אל 1@example.com/)).toBeInTheDocument();
    expect(within(dialog).queryByText("המועמד כבר קיבל הודעת דחייה למשרה הזו")).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: SEND }));
    await waitFor(() =>
      expect(mockUpdateStatus).toHaveBeenCalledWith(FRESH, {
        status: ApplicationStatus.REJECTED_BY_ADMIN,
        expected_status: ApplicationStatus.PENDING_ADMIN_REVIEW,
        notify_candidate: true,
      }),
    );
  });

  it("declines without the email when the admin picks so", async () => {
    const { dialog } = await openDecline(FRESH, "דנה אחת");
    fireEvent.click(within(dialog).getByRole("radio", { name: /בלי מייל/ }));
    expect(within(dialog).queryByRole("button", { name: /הצגת המייל/ })).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: SKIP }));
    await waitFor(() =>
      expect(mockUpdateStatus).toHaveBeenCalledWith(FRESH, {
        status: ApplicationStatus.REJECTED_BY_ADMIN,
        expected_status: ApplicationStatus.PENDING_ADMIN_REVIEW,
        notify_candidate: false,
      }),
    );
  });

  it("says a reopened candidate already has a decline for this job, and defaults to no email", async () => {
    mockPreview.mockResolvedValue(preview({ decline_emailed_at: EMAILED_AT }));
    const { dialog } = await openDecline(REOPENED, "נועה שתיים");
    expect(within(dialog).getByText("המועמד כבר קיבל הודעת דחייה למשרה הזו")).toBeInTheDocument();
    expect(within(dialog).getByRole("radio", { name: /בלי מייל/ })).toBeChecked();

    fireEvent.click(within(dialog).getByRole("button", { name: SKIP }));
    await waitFor(() => expect(mockUpdateStatus).toHaveBeenCalledWith(REOPENED, expect.objectContaining({ notify_candidate: false })));
  });

  it("opens on the checked choice, so a reopened candidate's focus lands on 'no email'", async () => {
    mockPreview.mockResolvedValue(preview({ decline_emailed_at: EMAILED_AT }));
    const { dialog } = await openDecline(REOPENED, "נועה שתיים");
    const skip = within(dialog).getByRole("radio", { name: /בלי מייל/ });
    await waitFor(() => expect(document.activeElement).toBe(skip));
  });

  it("never offers the email to an address SES suppressed", async () => {
    const { dialog } = await openDecline(SUPPRESSED, "רון שלוש");
    const send = within(dialog).getByRole("radio", { name: /שליחת מייל דחייה/ });
    expect(send).toBeDisabled();
    expect(within(dialog).getByRole("radio", { name: /בלי מייל/ })).toBeChecked();
    expect(within(dialog).getByText("לא נשלחים מיילים לכתובת הזו")).toBeInTheDocument();
    expect(within(dialog).queryByText(/יישלח אל/)).not.toBeInTheDocument();
    // No preview: nothing to fetch, nothing to show.
    expect(mockPreview).not.toHaveBeenCalled();
    expect(within(dialog).queryByRole("button", { name: /הצגת המייל/ })).not.toBeInTheDocument();

    fireEvent.click(send);
    fireEvent.click(within(dialog).getByRole("button", { name: SKIP }));
    await waitFor(() =>
      expect(mockUpdateStatus).toHaveBeenCalledWith(SUPPRESSED, expect.objectContaining({ notify_candidate: false })),
    );
  });

  it("never offers the email to a candidate who stopped the status emails, and says why", async () => {
    const { dialog } = await openDecline(OPTED_OUT, "טל ארבע");
    const send = within(dialog).getByRole("radio", { name: /שליחת מייל דחייה/ });
    expect(send).toBeDisabled();
    expect(within(dialog).getByRole("radio", { name: /בלי מייל/ })).toBeChecked();
    expect(within(dialog).getByText(/הופסקו לבקשת המועמד/)).toBeInTheDocument();
    expect(mockPreview).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: SKIP }));
    await waitFor(() =>
      expect(mockUpdateStatus).toHaveBeenCalledWith(OPTED_OUT, expect.objectContaining({ notify_candidate: false })),
    );
  });

  it("still lets the admin send a second decline on purpose", async () => {
    const { dialog } = await openDecline(REOPENED, "נועה שתיים");
    fireEvent.click(within(dialog).getByRole("radio", { name: /שליחת מייל דחייה/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: SEND }));
    await waitFor(() => expect(mockUpdateStatus).toHaveBeenCalledWith(REOPENED, expect.objectContaining({ notify_candidate: true })));
  });

  it("follows the server when it knows of a decline email the list did not", async () => {
    mockPreview.mockResolvedValue(preview({ decline_emailed_at: EMAILED_AT }));
    const { dialog } = await openDecline(FRESH, "דנה אחת");
    expect(await within(dialog).findByText("המועמד כבר קיבל הודעת דחייה למשרה הזו")).toBeInTheDocument();
    expect(within(dialog).getByRole("radio", { name: /בלי מייל/ })).toBeChecked();
  });

  it("shows the subject, and the exact email from the server on request", async () => {
    const { dialog } = await openDecline(FRESH, "דנה אחת");
    expect(mockPreview).toHaveBeenCalledWith(FRESH, expect.any(AbortSignal));
    const toggle = await within(dialog).findByRole("button", { name: /הצגת המייל/ });
    expect(toggle).toHaveTextContent("עדכון בנוגע למועמדותך למשרת מנהל מתקנים");
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(toggle);
    const frame = await within(dialog).findByTitle("מייל הדחייה, כפי שיישלח");
    expect(frame).toHaveAttribute("srcdoc", preview().html_body);
    // No scripts, forms or navigation inside the email.
    expect(frame).toHaveAttribute("sandbox", "allow-same-origin");
  });

  it("can still decline when the preview fails, and offers to load it again", async () => {
    mockPreview.mockRejectedValueOnce(new Error("network"));
    const { dialog } = await openDecline(FRESH, "דנה אחת");
    expect(await within(dialog).findByText(/אי אפשר להציג את המייל כרגע/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "נסו שוב" }));
    expect(await within(dialog).findByRole("button", { name: /הצגת המייל/ })).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: SEND }));
    await waitFor(() => expect(mockUpdateStatus).toHaveBeenCalled());
  });

  it("a retry after a failed decline repeats the admin's choice", async () => {
    mockUpdateStatus.mockRejectedValueOnce(new Error("network"));
    const { page, dialog } = await openDecline(FRESH, "דנה אחת");
    fireEvent.click(within(dialog).getByRole("radio", { name: /בלי מייל/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: SKIP }));
    const alert = await within(page).findByRole("alert");
    fireEvent.click(within(alert).getByRole("button", { name: "נסו שוב" }));
    await waitFor(() => expect(mockUpdateStatus).toHaveBeenCalledTimes(2));
    expect(mockUpdateStatus.mock.calls[1][1]).toEqual(expect.objectContaining({ notify_candidate: false }));
  });

  it("starts from the default again when reopened after a cancel", async () => {
    const { page, dialog } = await openDecline(FRESH, "דנה אחת");
    fireEvent.click(within(dialog).getByRole("radio", { name: /בלי מייל/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "ביטול" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    fireEvent.click(within(page).getByRole("button", { name: "דחייה" }));
    const again = await screen.findByRole("dialog");
    expect(within(again).getByRole("radio", { name: /שליחת מייל דחייה/ })).toBeChecked();
  });
});
