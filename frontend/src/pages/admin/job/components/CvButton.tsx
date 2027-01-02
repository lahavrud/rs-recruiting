import { useState } from "react";

import ResumeButton from "@/components/ui/ResumeViewer";
import { useIsWide } from "@/hooks/useIsWide";

import { usesPhoneReader } from "../cvReaderUtils";
import CvReader from "./CvReader";

/**
 * The admin's "open the CV" button outside the job page's sheet (the person page): `ResumeButton`,
 * opening the phone reader (CvReader) on a phone or a touch device, and the ResumeViewer (the
 * browser's own PDF viewer, with text selection and find) otherwise, as the job page's sheet does.
 * The choice is made when the reader opens and kept while it is open: a phone turned sideways
 * (412 to 915px) must not swap the open reader for the ResumeViewer.
 */
export default function CvButton(props: {
  resumePath: string;
  candidateName: string;
  label?: string;
  rowName?: string;
  className?: string;
}) {
  const phoneNow = usesPhoneReader(useIsWide());
  // Set in the same batch as ResumeButton's own open state, so the reader's first render already has it.
  const [phoneAtOpen, setPhoneAtOpen] = useState<boolean | null>(null);
  const phone = phoneAtOpen ?? phoneNow;
  return (
    <ResumeButton
      {...props}
      onOpenChange={(open) => setPhoneAtOpen(open ? phoneNow : null)}
      reader={
        phone
          ? (onClose) => <CvReader resumePath={props.resumePath} name={props.candidateName} onClose={onClose} />
          : undefined
      }
    />
  );
}
