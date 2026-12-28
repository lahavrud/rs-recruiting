# Runbook: signed contracts of deleted companies

Deleting a company deletes its account, jobs, applications and logo, but not
its signed service agreement. RS must keep business documents for years
(הוראות מס הכנסה (ניהול פנקסי חשבונות), s. 25), and the owner decided on
2026-12-28 to keep the contract **7 years from the deletion**.

## How it works

- Which deletions keep it: admin delete of a company (`DELETE
  /api/admin/companies/{id}`), reject of a registration, and delete of an
  admin-created profile. A contract is kept when RS approved the company: the
  account is active, or the approval generated the contract PDF (approved,
  link expired, then rejected). A registration that was never approved keeps
  nothing: RS never accepted the offer, so its signature is deleted as before.
- What is kept: the contract PDF and the signature image the company drew,
  copied to `retained/contracts/` and `retained/signatures/` in the data
  bucket; the originals are deleted after the deletion commits. One
  `retained_document` row per file records the key and what identifies and
  proves the contract: company name, ח.פ., the contact person's name (the
  signer, unless an admin changed the contact), signing time, the signer's IP
  and the terms version accepted. Each row has a `company.contract_retained`
  audit row (`target_type = 'RetainedDocument'`).
- If copying fails (storage down), the whole deletion fails and rolls back,
  with the company and its files intact. The admin can retry later.
- The nightly cleanup (`purge_expired_candidates` task, sub-task
  `purge_retained_documents`) deletes each file past `retain_until`, then its
  row, with a `retained_document.purge` audit row. A file storage refuses to
  delete keeps its row (log `cleanup.retained_document_not_deleted`) and is
  retried the next night.

Code: `libs/shared/rs_shared/services/admin/retained_documents.py`.

## Find a contract

Prod RDS is VPC-only: run queries as a one-off task (the `prod-oneoff-task`
skill).

```sql
SELECT id, kind, storage_key, company_name, company_registration_number,
       signer_name, signed_at, signer_ip, terms_version,
       created_at AS company_deleted_at, retain_until, deleted_company_id
  FROM retained_document
 WHERE company_registration_number = '512345678'   -- or: company_name ILIKE '%name%'
 ORDER BY created_at DESC;

-- Who deleted it, and when (deleted_company_id is the audit target):
SELECT actor_user_id, action, created_at
  FROM audit_log
 WHERE target_type = 'CompanyProfile'
   AND target_id = <deleted_company_id>
   AND action IN ('company.delete', 'company.reject');
```

## Download it

The file is at `storage_key` in the data bucket
(`rs-recruiting-data-prod-<account>`, the `AWS_S3_BUCKET_NAME` SSM parameter).
From a one-off task, print a 1-hour link with the app's own storage
abstraction:

```bash
python -c "import asyncio; from rs_shared.core.services.storage import get_storage_provider as g; print(asyncio.run(g().get_file_url('retained/contracts/<uuid>.pdf')))"
```

Don't delete retained files or rows by hand before `retain_until`. To keep
one longer (a dispute, an audit), push its `retain_until` out:

```sql
UPDATE retained_document SET retain_until = retain_until + interval '1 year'
 WHERE id = <id>;
```
