import { analyticsAllowed, applyGtmConsent, getConsent, saveConsent } from "@/utils/consent";

beforeEach(() => localStorage.clear());

describe("consent utils", () => {
  it("returns null when nothing is stored", () => {
    expect(getConsent()).toBeNull();
  });

  it("round-trips analytics=true", () => {
    saveConsent({ analytics: true });
    expect(getConsent()).toEqual({ analytics: true });
  });

  it("round-trips analytics=false", () => {
    saveConsent({ analytics: false });
    expect(getConsent()).toEqual({ analytics: false });
  });

  it("returns null for malformed JSON", () => {
    localStorage.setItem("cookie_consent", "{not valid json}");
    expect(getConsent()).toBeNull();
  });
});

// GTM loads only with consent (the privacy policy, section 12): the build-time snippet in
// vite.config.ts defines window.__rsLoadGtm and calls it at page load only for a stored grant.
describe("applyGtmConsent", () => {
  type GtmWindow = { gtag?: (...args: unknown[]) => void; __rsLoadGtm?: () => void };
  const w = window as unknown as GtmWindow;

  afterEach(() => {
    delete w.gtag;
    delete w.__rsLoadGtm;
  });

  it("loads GTM and grants analytics storage on a grant", () => {
    w.gtag = vi.fn();
    w.__rsLoadGtm = vi.fn();
    applyGtmConsent(true);
    expect(w.__rsLoadGtm).toHaveBeenCalledOnce();
    expect(w.gtag).toHaveBeenCalledWith("consent", "update", { analytics_storage: "granted" });
  });

  it("does not load GTM on a refusal", () => {
    w.gtag = vi.fn();
    w.__rsLoadGtm = vi.fn();
    applyGtmConsent(false);
    expect(w.__rsLoadGtm).not.toHaveBeenCalled();
    expect(w.gtag).toHaveBeenCalledWith("consent", "update", { analytics_storage: "denied" });
  });

  it("is a no-op without GTM (dev builds)", () => {
    expect(() => applyGtmConsent(true)).not.toThrow();
  });
});

describe("analyticsAllowed", () => {
  it("is false before any answer and after a refusal, true after a grant", () => {
    expect(analyticsAllowed()).toBe(false);
    saveConsent({ analytics: false });
    expect(analyticsAllowed()).toBe(false);
    saveConsent({ analytics: true });
    expect(analyticsAllowed()).toBe(true);
  });
});
