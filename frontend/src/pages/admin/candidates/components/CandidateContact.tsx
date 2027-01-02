import { ContactLinks } from "@/pages/admin/job/components/ContactIcons";

/**
 * A person's ways to reach them as icons (WhatsApp, call, email), named for the person; no job is
 * in context, so the WhatsApp chat opens with a plain greeting. Above
 * the row's cover link; only the icons catch the pointer (`ContactItem` is `pointer-events-auto`),
 * so the gaps between them open the row.
 */
export default function CandidateContact({ name, phone, email }: { name: string; phone: string | null; email: string }) {
  return (
    <ContactLinks
      name={name}
      audience="candidate"
      greet={name}
      phone={phone}
      email={email}
      edge="end"
      className="pointer-events-none relative z-10 -me-2 flex items-center gap-0.5"
    />
  );
}
