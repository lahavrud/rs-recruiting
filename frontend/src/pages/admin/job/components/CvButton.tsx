import ResumeButton from "@/components/ui/ResumeViewer";
import { useIsWide } from "@/hooks/useIsWide";

import { usesPhoneReader } from "../cvReaderUtils";
import CvReader from "./CvReader";

/**
 * The admin's "open the CV" button outside the job page's sheet (the person page): `ResumeButton`,
 * opening the phone reader (CvReader) on a phone and on iOS, and the ResumeViewer (the browser's own
 * PDF viewer, with text selection and find) on a wide screen, as the desk's margin button does.
 */
export default function CvButton(props: {
  resumePath: string;
  candidateName: string;
  label?: string;
  rowName?: string;
  className?: string;
}) {
  const phone = usesPhoneReader(useIsWide());
  return (
    <ResumeButton
      {...props}
      reader={
        phone
          ? (onClose) => <CvReader resumePath={props.resumePath} name={props.candidateName} onClose={onClose} />
          : undefined
      }
    />
  );
}
