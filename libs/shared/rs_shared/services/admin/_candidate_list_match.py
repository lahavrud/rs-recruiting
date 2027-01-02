"""Why a candidates-page row matched the search: a one-line snippet of the hit.

Split out of ``candidate_list.py`` to keep it under the 300-line cap.
"""

import re
import unicodedata

from rs_shared.schemas import CandidateListMatch, CandidateSearchApplication

# A snippet shows this much text before and after the hit (and at most
# ``_SNIPPET_HIT_MAX`` characters of the hit itself): one line, never the CV.
_SNIPPET_BEFORE = 30
_SNIPPET_AFTER = 60
_SNIPPET_HIT_MAX = 80
_ELLIPSIS = "…"
_WHITESPACE = re.compile(r"\s+")


def cut_snippet(text: str, q: str) -> str | None:
    """One line of ``text`` around the first case-insensitive hit of ``q``, or None.

    Whitespace is collapsed (a CV's line breaks would make it several lines), the
    window is bounded, and a cut side gets an ellipsis. It never starts on a
    combining mark (Hebrew points), which would show as a stray glyph.
    """
    text = _WHITESPACE.sub(" ", text).strip()
    needle = _WHITESPACE.sub(" ", q).strip()
    hit = re.search(re.escape(needle), text, re.IGNORECASE) if needle else None
    if hit is None:
        return None
    start = max(hit.start() - _SNIPPET_BEFORE, 0)
    while start > 0 and unicodedata.combining(text[start]):
        start -= 1
    end = min(
        hit.start() + min(len(needle), _SNIPPET_HIT_MAX) + _SNIPPET_AFTER, len(text)
    )
    while end < len(text) and unicodedata.combining(text[end]):
        end += 1
    body = text[start:end].strip()
    return (
        f"{_ELLIPSIS if start > 0 else ''}{body}{_ELLIPSIS if end < len(text) else ''}"
    )


def match_for(
    q: str,
    *,
    identity_hit: bool,
    parsed_text: str | None,
    applications: list[CandidateSearchApplication],
) -> CandidateListMatch | None:
    """Where ``q`` matched, if not in what the row already shows (see module doc)."""
    if identity_hit:
        return None
    if parsed_text:
        snippet = cut_snippet(parsed_text, q)
        if snippet:
            return CandidateListMatch(field="cv", snippet=snippet)
    for application in applications:  # newest first
        snippet = cut_snippet(application.job_title, q)
        if snippet:
            return CandidateListMatch(field="job", snippet=snippet)
    return None
