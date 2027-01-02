"""Tests for the email type registry."""

import re

from rs_shared.templates.email_blocks import (
    Button,
    Details,
    DigestJobs,
    Heading,
    LinkLine,
    NumberedList,
    Para,
    Rule,
    SupportLine,
)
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


def test_registry_is_keyed_by_type_id_and_has_the_nineteen_emails():
    assert len(EMAIL_TYPES) == 19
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
            elif isinstance(b, NumberedList):
                texts.extend(b.items)
        used = {m for text in texts for m in _PLACEHOLDER.findall(text)}
        assert used <= set(t.fields), (t.id, used - set(t.fields))


def test_locked_blocks_carry_the_links_and_layout():
    locked = (Button, Rule, SupportLine, Details, LinkLine, DigestJobs)
    for t in EMAIL_TYPES.values():
        for b in t.default.blocks:
            if isinstance(b, locked):
                assert b.locked, (t.id, b)


def test_only_the_candidate_status_emails_can_be_stopped():
    """Everything else is essential, the job approved/rejected emails to a
    company included (#1343): no unsubscribe line or headers."""
    assert {k for k, t in EMAIL_TYPES.items() if t.opt_out} == {
        "application_rejection",
        "job_closed_candidate",
    }
