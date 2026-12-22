import { useContext, useEffect } from "react";

import { ToastContext } from "@/contexts/toastContext";

/**
 * Lifts the toast viewport to `offset` (a CSS length) while the caller is
 * mounted and `active`, e.g. above a fixed bottom bar. A no-op without a
 * `<ToastProvider>`.
 */
export function useToastOffset(offset: string, active: boolean) {
  const setBottomOffset = useContext(ToastContext)?.setBottomOffset;
  useEffect(() => {
    if (!active || !setBottomOffset) return;
    setBottomOffset(offset);
    return () => setBottomOffset(null);
  }, [offset, active, setBottomOffset]);
}
