# Runbook: email suppression (SES bounces and complaints)

The app stops emailing an address after SES reports a **hard bounce** or a
**complaint** for it (#1286). Soft (transient) bounces never suppress. This is
one of the conditions AWS sets for SES production access.

## How it works

- Configuration set `rs-recruiting-prod` publishes Bounce and Complaint events
  to the SNS topic `rs-recruiting-prod-ses-events` (rs-recruiting-infra).
- The topic delivers them to their own SQS queue (`SES_EVENTS_QUEUE_URL` on the
  worker). It is not the task queue: the task dispatcher can't read SES's JSON
  and would loop every event into the DLQ.
- The worker polls that queue (`rs_worker/worker.py`, `_poll_ses_events`) and
  `rs_shared/core/ses_events.py` writes each address to the `email_suppression`
  table: one row per address, lower-cased, first reason kept, idempotent.
- `queue_email` and the outbox's send claim drop suppressed recipients. An
  email with none left is stored as `email_outbox.status = 'SUPPRESSED'` and
  never sent, and the worker logs `email_skipped_suppressed` with the masked
  address.
- The admin job page shows the candidate's email icon crossed out, with the tip
  "לא נשלחים מיילים לכתובת הזו" (`candidate_email_suppressed` on the application). On a phone or a touch screen, where the tip never shows, the same words sit under the icons.
- With `SES_EVENTS_QUEUE_URL` unset the worker doesn't poll for events
  (`ses_events_queue_not_configured` at start-up). Nothing is suppressed then,
  but the table is still honoured.

An event the worker can't read (not JSON, or missing the fields SES always
sends) is **not** acknowledged: it is redelivered, then lands in the events
DLQ. Read it there, fix the parser if SES changed its format, and redrive.

## See who is suppressed

Prod RDS is VPC-only: run queries as a one-off task (the `prod-oneoff-task`
skill).

```sql
SELECT email, reason, detail, diagnostic, created_at
  FROM email_suppression
 ORDER BY created_at DESC;

-- The email that bounced, by SES message id:
SELECT o.id, o.subject, o.sent_at
  FROM email_outbox o
  JOIN email_suppression s ON s.ses_message_id = o.provider_message_id
 WHERE s.email = lower('someone@example.com');
```

## Unsuppress an address (manual)

There is no UI for this on purpose. Unsuppress only when the owner confirms the
mailbox works again (a typo fixed, a full mailbox cleared, a complaint taken
back), and note who asked and why.

Two lists can block an address, and both must be cleared:

1. **The app's list.** Delete the row as a one-off task (a human step; review
   the address first):

   ```sql
   DELETE FROM email_suppression WHERE email = lower('someone@example.com');
   ```

2. **SES's account-level suppression list.** SES adds hard-bounced and
   complaining addresses there too, and drops sends to them on its own side.
   Check and remove:

   ```bash
   aws sesv2 get-suppressed-destination --email-address someone@example.com
   aws sesv2 delete-suppressed-destination --email-address someone@example.com
   ```

An email already stored as `SUPPRESSED` is not resent. Repeat the action that
sends it (for example, resend an activation email), so a fresh outbox row is
queued. A suppressed row gives up its dedup key, so this works even for an
email sent once per record (such as the job-closed notice).

## Erasure requests keep the row

When a candidate's account or data is deleted (an erasure request or the
retention purge), their `email_suppression` row stays. It is the record that
the address must not be emailed, kept so a later sign-up or import with the
same address isn't emailed again. It holds only the address and SES's reason.
Don't delete it to fulfil a deletion request; delete it only to unsuppress, as
above.

A new hard bounce or complaint after this suppresses the address again.
