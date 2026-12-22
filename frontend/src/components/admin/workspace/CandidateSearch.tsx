import { useEffect, useRef, useState } from "react";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router-dom";

import CompanyName from "@/components/ui/CompanyName";
import SearchInput from "@/components/ui/SearchInput";
import { useDebounce } from "@/hooks/useDebounce";
import { useFetch } from "@/hooks/useFetch";
import { getApplications } from "@/services/adminApplications";
import type { ApplicationWithDetails } from "@/types/candidates";

import {
  hasSearchableQuery,
  matchesCandidate,
  SEARCH_LIMIT,
} from "./candidateSearchUtils";
import { jobPath, stageOfStatus, WORKSPACE_STAGES } from "./workspaceStages";

const SEARCH_DEBOUNCE_MS = 300;
const SPRING = { type: "spring", stiffness: 420, damping: 38 } as const;

function linkFor(a: ApplicationWithDetails): string {
  const stage = stageOfStatus(a.status);
  const status = WORKSPACE_STAGES.find((s) => s.key === stage)?.linkStatus;
  return jobPath(a.job_id, { status, applicationId: a.id });
}

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="size-[17px] fill-none stroke-current stroke-[1.4]"
      strokeLinecap="round"
    >
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.4-4.4" />
    </svg>
  );
}

/**
 * Candidate search for the admin header, on every admin screen: by name or
 * phone (the applications endpoint also matches email and job title). Each
 * result is one application and links to the candidate on its job page.
 * Wide screens show the field in the header; on a phone an icon opens it
 * full width under the header.
 */
export default function CandidateSearch() {
  const { t } = useTranslation("admin");
  const reduce = useReducedMotion();
  const { pathname } = useLocation();
  const [q, setQ] = useState("");
  const [isFieldOpen, setIsFieldOpen] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const debounced = useDebounce(q.trim(), SEARCH_DEBOUNCE_MS);
  const isActive = hasSearchableQuery(debounced);

  const { data, loading, error } = useFetch(
    () => getApplications({ q: debounced, limit: SEARCH_LIMIT }),
    [debounced],
    isActive,
  );
  const results = (data?.items ?? []).filter((a) =>
    matchesCandidate(a, debounced),
  );

  // Close and clear after navigating; close on a press outside.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setQ("");
    setIsFieldOpen(false);
  }
  useEffect(() => {
    function onDown(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) {
        setIsFocused(false);
        setIsFieldOpen(false);
      }
    }
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);

  const isPanelOpen = isFocused && hasSearchableQuery(q.trim());
  const isPending = loading || q.trim() !== debounced;

  return (
    <div ref={rootRef} className="md:relative">
      <button
        type="button"
        onClick={() => setIsFieldOpen((o) => !o)}
        aria-label={t("admin:search.open")}
        aria-expanded={isFieldOpen}
        className="grid size-9 place-items-center rounded-sm text-white/55 transition hover:bg-white/5 hover:text-white/85 focus-visible:outline-1 focus-visible:outline-white/35 md:hidden"
      >
        <SearchIcon />
      </button>

      <div
        className={`${
          isFieldOpen ? "block" : "hidden"
        } fixed inset-x-0 top-14 z-40 border-b border-white/8 bg-void p-3 md:static md:block md:border-0 md:bg-transparent md:p-0`}
        onFocus={() => setIsFocused(true)}
      >
        <div className="relative md:w-72">
          <span className="pointer-events-none absolute inset-y-0 start-3 z-10 flex items-center text-white/45">
            <SearchIcon />
          </span>
          <SearchInput
            value={q}
            onChange={setQ}
            isClearable
            isShortcutDisabled
            placeholder={t("admin:search.placeholder")}
            ariaLabel={t("admin:search.label")}
            className="h-9 ps-10! py-0! text-[13px]! sm:py-0! sm:text-[13px]! border-white/16! bg-white/5!"
          />
        </div>

        <AnimatePresence>
          {isPanelOpen && (
            <motion.div
              initial={reduce ? { opacity: 0 } : { opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={reduce ? { duration: 0.12 } : SPRING}
              className="mt-2 max-h-[min(70vh,28rem)] overflow-y-auto border border-white/15 bg-card-raised shadow-[0_24px_48px_-16px_rgba(0,0,0,0.8)] md:absolute md:end-0 md:top-full md:z-40 md:w-[26rem]"
              role="region"
              aria-label={t("admin:search.results")}
            >
              <span className="block h-px bg-gradient-to-l from-transparent via-gold/70 to-transparent" />
              {error != null ? (
                <p role="alert" className="px-4 py-4 text-sm text-white/65">
                  {t("admin:search.error")}
                </p>
              ) : isPending && results.length === 0 ? (
                <p role="status" className="px-4 py-4 text-sm text-white/45">
                  {t("admin:search.searching")}
                </p>
              ) : results.length === 0 ? (
                <p className="px-4 py-4 text-sm text-white/55">
                  {t("admin:search.none", { q: debounced })}
                </p>
              ) : (
                <ul className={isPending ? "opacity-60" : ""}>
                  {results.map((a) => {
                    const stage = stageOfStatus(a.status);
                    return (
                      <li key={a.id} className="border-t border-white/7 first:border-t-0">
                        <Link
                          to={linkFor(a)}
                          className="grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-0.5 px-4 py-2.5 transition-colors hover:bg-white/4 focus-visible:bg-white/6 focus-visible:outline-none"
                        >
                          <span className="truncate text-[15px] font-medium text-white/90">
                            {a.candidate.full_name}
                          </span>
                          <span
                            className={`text-xs ${
                              stage === "new" ? "text-gold" : "text-white/55"
                            }`}
                          >
                            {t(`admin:workspace.status.${a.status}`)}
                          </span>
                          <span className="truncate text-xs text-white/55">
                            {a.job.title}
                            {" · "}
                            <CompanyName name={a.job.company_name} className="text-xs" />
                          </span>
                          {a.candidate.phone && (
                            <span
                              dir="ltr"
                              className="text-end text-xs text-white/45 tabular-nums"
                            >
                              {a.candidate.phone}
                            </span>
                          )}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
