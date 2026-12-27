/** The address the site gives for every question (contact page, legal pages, the 409 screen). */
export const SUPPORT_EMAIL = "support@rs-recruiting.com";

/** A mail to support, titled so the admin can find the application (an updated or missing CV). */
export function supportMailto(subject: string, body = ""): string {
  const query = `subject=${encodeURIComponent(subject)}${body ? `&body=${encodeURIComponent(body)}` : ""}`;
  return `mailto:${SUPPORT_EMAIL}?${query}`;
}
