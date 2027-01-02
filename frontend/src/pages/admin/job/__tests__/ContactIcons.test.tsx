import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import "@/i18n";
import i18n from "@/i18n";
import ContactIcons, { ContactLinks } from "@/pages/admin/job/components/ContactIcons";
import type { ApplicationWithDetails } from "@/types/candidates";

function app(suppressed: boolean, linkedin: string | null = null): ApplicationWithDetails {
  return {
    id: 1,
    job_id: 7,
    candidate_id: 10,
    status: "PENDING_ADMIN_REVIEW",
    candidate_email_suppressed: suppressed,
    candidate: {
      id: 10,
      full_name: "דנה אחת",
      email: "dana@example.com",
      phone: "0501234567",
      linkedin_url: linkedin,
    },
    job: { id: 7, title: "מנהלת אחזקה" },
  } as unknown as ApplicationWithDetails;
}

const named = (key: string) => new RegExp(`^${i18n.t(`admin:jobPage.contact.${key}`)}:`);

describe("ContactIcons: an undeliverable email address (#1286)", () => {
  it("shows a deliverable address as the plain mail link", () => {
    render(<ContactIcons app={app(false)} />);
    expect(screen.getByRole("link", { name: named("email") })).toHaveAttribute("href", "mailto:dana@example.com");
    expect(screen.queryByRole("link", { name: named("emailSuppressed") })).toBeNull();
  });

  it("says a suppressed address gets no email, in the tip and the link's name, and keeps the address", () => {
    render(<ContactIcons app={app(true)} />);
    const link = screen.getByRole("link", { name: named("emailSuppressed") });
    expect(link).toHaveAttribute("href", "mailto:dana@example.com");
    expect(link).toHaveTextContent(i18n.t("admin:jobPage.contact.emailSuppressed"));
    expect(link.querySelector("svg")).toHaveClass("text-destructive");
    expect(screen.queryByRole("link", { name: named("email") })).toBeNull();
  });

  it("writes the state under the icons where no tip shows (phone, touch), hidden from screen readers", () => {
    const { container } = render(<ContactIcons app={app(true)} />);
    const caption = container.querySelector("p");
    expect(caption).toHaveTextContent(i18n.t("admin:jobPage.contact.emailSuppressed"));
    expect(caption).toHaveAttribute("aria-hidden", "true");
    expect(caption).toHaveClass("hidden", "max-wide:block", "pointer-coarse:block");
  });

  it("adds no caption for a deliverable address", () => {
    const { container } = render(<ContactIcons app={app(false)} />);
    expect(container.querySelector("p")).toBeNull();
  });

  it("words the state neutrally: a complaint comes from a valid address", () => {
    expect(i18n.t("admin:jobPage.contact.emailSuppressed")).toBe("לא נשלחים מיילים לכתובת הזו");
  });
});

const hrefs = (group: HTMLElement) => within(group).getAllByRole("link").map((a) => a.getAttribute("href"));
const textOf = (href: string | null) => new URL(href ?? "").searchParams.get("text");

describe("ContactIcons: one order, and WhatsApp opens with a message (admin audit A1, C7)", () => {
  it("lists WhatsApp, call, mail, then LinkedIn, as everywhere else in the admin", () => {
    render(<ContactIcons app={app(false, "https://linkedin.com/in/dana")} />);
    const group = screen.getByRole("group", { name: "יצירת קשר עם דנה אחת" });
    const links = hrefs(group);
    expect(links.map((h) => h?.split(/[:/]/)[0])).toEqual(["https", "tel", "mailto", "https"]);
    expect(links[0]).toMatch(/^https:\/\/wa\.me\/972501234567\?text=/);
    expect(links[3]).toBe("https://linkedin.com/in/dana");
  });

  it("keeps the order with a suppressed address", () => {
    render(<ContactIcons app={app(true, "https://linkedin.com/in/dana")} />);
    const names = within(screen.getByRole("group")).getAllByRole("link").map((a) => a.getAttribute("aria-label")?.split(":")[0]);
    expect(names).toEqual(["וואטסאפ", "שיחת טלפון", "לא נשלחים מיילים לכתובת הזו", "LinkedIn"]);
  });

  it("opens the chat greeting the candidate by first name, about this job", () => {
    render(<ContactIcons app={app(false)} />);
    const wa = screen.getByRole("link", { name: named("whatsapp") });
    expect(textOf(wa.getAttribute("href"))).toBe("היי דנה, כאן RS Recruiting בנוגע למועמדות שלך למשרת מנהלת אחזקה. יש לך כמה דקות לשיחה קצרה?");
  });
});

describe("ContactLinks", () => {
  it("skips what's missing without changing the order", () => {
    render(<ContactLinks name="דנה לוי" audience="candidate" greet="דנה לוי" email="d@x.co" linkedinUrl="https://linkedin.com/in/d" />);
    expect(hrefs(screen.getByRole("group"))).toEqual(["mailto:d@x.co", "https://linkedin.com/in/d"]);
  });

  it("greets with a plain message where no job is in context, and greets someone else when asked", () => {
    const { unmount } = render(<ContactLinks name="דנה לוי" audience="candidate" greet="דנה לוי" phone="0501234567" />);
    expect(textOf(screen.getByRole("link", { name: named("whatsapp") }).getAttribute("href"))).toBe("היי דנה, כאן RS Recruiting.");
    unmount();
    render(<ContactLinks name="מגן אבטחה" audience="company" greet="" phone="0501234567" />);
    const wa = screen.getByRole("link", { name: `${i18n.t("admin:jobPage.contact.whatsapp")}: מגן אבטחה` });
    expect(textOf(wa.getAttribute("href"))).toBe("שלום, כאן RS Recruiting.");
  });

  it("never greets by the group's name: with no one to greet, the chat greets no one", () => {
    render(<ContactLinks name="מגן אבטחה" audience="company" greet={undefined} phone="0501234567" />);
    const href = screen.getByRole("link", { name: `${i18n.t("admin:jobPage.contact.whatsapp")}: מגן אבטחה` }).getAttribute("href");
    expect(textOf(href)).toBe("שלום, כאן RS Recruiting.");
  });

  const tip = (link: HTMLElement) => link.querySelector("span[aria-hidden='true']");

  it("opens the tip of the icon at the group's edge inward, whichever icon is there", () => {
    const { unmount } = render(<ContactLinks name="דנה" audience="candidate" greet="דנה" phone="0501234567" email="d@x.co" edge="start" />);
    let links = within(screen.getByRole("group")).getAllByRole("link");
    expect(tip(links[0])).toHaveClass("start-0");
    expect(links.slice(1).some((a) => tip(a)?.classList.contains("start-0") || tip(a)?.classList.contains("end-0"))).toBe(false);
    unmount();
    render(<ContactLinks name="דנה" audience="candidate" greet="דנה" email="d@x.co" edge="start" />);
    links = within(screen.getByRole("group")).getAllByRole("link");
    expect(tip(links[0])).toHaveClass("start-0");
  });
});

describe("ContactIcons: the tip at the content edge opens inward at every width", () => {
  const tip = (link: HTMLElement) => link.querySelector("[data-tooltip]");

  it("pins the first icon's tip to the start edge on a phone and the last one's to the end edge when wide", () => {
    render(<ContactIcons app={app(true)} />);
    const links = within(screen.getByRole("group")).getAllByRole("link");
    expect(tip(links[0])).toHaveClass("max-wide:start-0");
    expect(tip(links[0])).not.toHaveClass("wide:end-0");
    const last = links[links.length - 1];
    // The suppressed address is last here: its long tip ran off a 400px screen on keyboard focus.
    expect(last).toHaveAccessibleName(/^לא נשלחים מיילים לכתובת הזו:/);
    expect(tip(last)).toHaveClass("wide:end-0");
    expect(tip(last)).not.toHaveClass("max-wide:start-0");
    // The edge is per layout only: no tip carries a fixed one.
    for (const link of links) {
      expect(tip(link)).not.toHaveClass("start-0");
      expect(tip(link)).not.toHaveClass("end-0");
    }
  });

  it("gives a lone icon both edges, one per layout", () => {
    render(<ContactLinks name="דנה" audience="candidate" greet="דנה" email="d@x.co" edge={{ narrow: "start", wide: "end" }} />);
    expect(tip(screen.getByRole("link"))).toHaveClass("max-wide:start-0", "wide:end-0");
  });

  it("keeps a single edge fixed for a group at one edge at every width", () => {
    render(<ContactLinks name="דנה" audience="candidate" greet="דנה" phone="0501234567" email="d@x.co" edge="end" />);
    const links = within(screen.getByRole("group")).getAllByRole("link");
    expect(tip(links[links.length - 1])).toHaveClass("end-0");
    expect(tip(links[0])).not.toHaveClass("end-0");
  });
});
