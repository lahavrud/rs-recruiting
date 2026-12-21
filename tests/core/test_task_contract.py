"""Tests for the SQS task wire contract (producer ↔ consumer round-trip)."""

import json

from rs_shared.core.task_contract import (
    Attachment,
    build_data_export_message,
    build_embed_job_message,
    build_match_candidate_message,
    build_purge_message,
    build_send_admin_digest_message,
    decode_attachments,
    decode_message,
    encode_attachments,
)


def test_data_export_message_shape_is_stable():
    assert build_data_export_message(42) == {
        "task": "build_data_export",
        "user_id": 42,
    }


def test_embed_and_match_and_purge_shapes():
    assert build_embed_job_message(7) == {"task": "embed_job", "job_id": 7}
    assert build_match_candidate_message(9) == {
        "task": "match_candidate",
        "candidate_id": 9,
    }
    assert build_purge_message() == {"task": "purge_expired_candidates"}


def test_admin_digest_shape_is_stable():
    """rs-recruiting-infra's EventBridge schedule hardcodes this exact body."""
    assert build_send_admin_digest_message() == {"task": "send_admin_digest"}


def test_attachments_round_trip_through_json():
    pdf = b"%PDF-1.4 binary \x00\x01\x02"
    attachments: list[Attachment] = [("contract.pdf", pdf, "application/pdf")]
    # Encoded, each attachment is [name, base64-str, mime] (JSON has no bytes).
    wire = encode_attachments(attachments)
    assert wire is not None
    name, encoded, mime = wire[0]
    assert (name, mime) == ("contract.pdf", "application/pdf")
    assert isinstance(encoded, str)

    # Simulate the email_outbox JSON column: serialize → deserialize → decode.
    decoded = decode_attachments(json.loads(json.dumps(wire)))
    assert decoded == attachments


def test_decode_message_does_not_mutate_input():
    msg = build_data_export_message(1)
    original = dict(msg)
    decode_message(msg)
    assert msg == original  # "task" key still present in the caller's dict


def test_decode_message_splits_task_from_kwargs():
    task_name, kwargs = decode_message({"task": "embed_job", "job_id": 3})
    assert task_name == "embed_job"
    assert kwargs == {"job_id": 3}
