import { useEffect, useRef, useState } from "react";

import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import Icon from "@/components/ui/Icon";
import SearchInput from "@/components/ui/SearchInput";
import type { CandidateSearchHit } from "@/types/candidates";

import PersonCard from "./components/PersonCard";
import SearchResults from "./components/SearchResults";
import { useCandidateSearch } from "./useCandidateSearch";

/**
 * The admin's person search, opened from the sidebar or (on a phone) the top bar: type a
 * name or a phone number, see each person with their applications, open one as a card.
 * The card returns to the same results; following an application closes the dialog.
 */
export default function CandidateSearchDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation("admin");
  const [query, setQuery] = useState("");
  const [person, setPerson] = useState<CandidateSearchHit | null>(null);
  // A layer of the card's own (CV viewer, delete confirmation) is open: a click in it is no outside click.
  const [isBusy, setBusy] = useState(false);
  const { status, hits, hint, retry, forget } = useCandidateSearch(query);
  const searchRef = useRef<HTMLDivElement>(null);

  // Dialog focuses the search box on open; this brings focus back to it on return from a card.
  // (Focusing on mount would run before Dialog records its opener, and closing would lose focus.)
  const wasOnCard = useRef(false);
  useEffect(() => {
    if (person == null && wasOnCard.current) searchRef.current?.querySelector("input")?.focus();
    wasOnCard.current = person != null;
  }, [person]);

  const header =
    person == null ? (
      <div ref={searchRef}>
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder={t("admin:search.placeholder")}
          ariaLabel={t("admin:search.title")}
          isShortcutDisabled
          isClearable
        />
      </div>
    ) : (
      <Button variant="quiet" size="control-sm" onClick={() => setPerson(null)} className="-ms-2">
        <Icon name="back" size="sm" />
        {t("admin:search.person.back")}
      </Button>
    );

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t("admin:search.title")}
      size="lg"
      headerContent={header}
      preventOutsideClose={isBusy}
    >
      <div className="min-h-72">
        {person == null ? (
          <SearchResults status={status} hits={hits} hint={hint} onOpen={setPerson} onNavigate={onClose} onRetry={retry} />
        ) : (
          <PersonCard
            person={person}
            onNavigate={onClose}
            onBusy={setBusy}
            onDeleted={(id) => {
              forget(id);
              setBusy(false);
              setPerson(null);
            }}
          />
        )}
      </div>
    </Dialog>
  );
}
