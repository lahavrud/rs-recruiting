import type { ReactNode } from "react";

import Button from "@/components/ui/Button";
import DropdownMenu from "@/components/ui/DropdownMenu";
import Icon from "@/components/ui/Icon";

/** A row's further actions, behind a quiet "more" icon. */
export default function RowMenu({ label, children }: { label: string; children: ReactNode }) {
  return (
    <DropdownMenu
      ariaLabel={label}
      trigger={
        <Button variant="quiet" size="icon" aria-label={label} className="relative z-10">
          <Icon name="more" />
        </Button>
      }
    >
      {children}
    </DropdownMenu>
  );
}
