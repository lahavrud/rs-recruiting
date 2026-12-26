import type { ReactNode } from "react";

import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import NoResults from "@/components/ui/NoResults";

interface ListStateSwitchProps {
  isLoading: boolean;
  loading: ReactNode;
  error: unknown;
  onRetry: () => void;
  errorMessage: string;
  isEmpty: boolean;
  hasQuery: boolean;
  emptyEyebrow: string;
  emptyHeadline: string;
  /**
   * Message for the searched-but-nothing-matched branch. Required because
   * `NoResults` otherwise falls back to its jobs-board default, which told
   * admins "no jobs found" on the candidates and applications lists.
   */
  noResultsMessage: string;
  /** Optional sub-line for the empty state — e.g. why rows might be filtered out. */
  emptyDescription?: string;
  /** Optional CTA rendered in both the empty and no-results branches. */
  emptyAction?: ReactNode;
  /**
   * Shown instead of the empty and no-results branches, with no CTA, when the
   * list is empty for a reason that isn't "nothing matches": e.g. a phone
   * search with too few digits to run.
   */
  emptyHint?: string;
  children: ReactNode;
}

/** Loading/error/empty/no-results switch shared by every admin list+rail view. Renders `children` once data is present. */
export default function ListStateSwitch({
  isLoading,
  loading,
  error,
  onRetry,
  errorMessage,
  isEmpty,
  hasQuery,
  emptyEyebrow,
  emptyHeadline,
  noResultsMessage,
  emptyDescription,
  emptyAction,
  emptyHint,
  children,
}: ListStateSwitchProps) {
  if (isLoading) return <>{loading}</>;
  if (error) return <ErrorState message={errorMessage} onRetry={onRetry} />;
  if (isEmpty && emptyHint) return <NoResults message={emptyHint} />;
  if (isEmpty) {
    return hasQuery ? (
      <NoResults message={noResultsMessage}>{emptyAction}</NoResults>
    ) : (
      <EmptyState
        eyebrow={emptyEyebrow}
        headline={emptyHeadline}
        description={emptyDescription}
        action={emptyAction}
      />
    );
  }
  return <>{children}</>;
}
