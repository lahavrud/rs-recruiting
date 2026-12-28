"""Tests for the email type registry."""

import re

from rs_shared.templates.email_blocks import Details, Heading, NumberedList, Para
from rs_shared.templates.email_types import EMAIL_TYPES

EDITABLE = {
    "application_received",
    "application_rejection",
    "job_closed_candidate",
    "candidate_welcome",
    "approval",
    "rejection",
    "job_contact",
    "invite",
}
_PLACEHOLDER = re.compile(r"\{(\w+)(?::\w+)?\}")


def test_registry_is_keyed_by_type_id_and_has_the_seventeen_emails():
    assert len(EMAIL_TYPES) == 17
    assert all(k == t.id for k, t in EMAIL_TYPES.items())


def test_the_editable_types_are_the_eight_in_the_plan():
    assert {k for k, t in EMAIL_TYPES.items() if t.editable} == EDITABLE


def test_editable_text_only_uses_allowed_fields():
    """Placeholders in editable blocks, subject and preheader are in ``fields``."""
    for t in EMAIL_TYPES.values():
        if not t.editable:
            continue
        texts = [t.default.subject, t.default.preheader]
        for b in t.default.blocks:
            if isinstance(b, (Heading, Para)):
                texts.append(b.text)
            elif isinstance(b, (NumberedList, Details)):
                continue
        used = {m for text in texts for m in _PLACEHOLDER.findall(text)}
        assert used <= set(t.fields), (t.id, used - set(t.fields))


def test_locked_blocks_carry_the_links_and_layout():
    for t in EMAIL_TYPES.values():
        for b in t.default.blocks:
            if type(b).__name__ in {"Button", "Rule", "SupportLine", "Details"}:
                assert b.locked
