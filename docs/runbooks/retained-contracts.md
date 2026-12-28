# Runbook: signed contracts of deleted companies

Deleting a company deletes its account, jobs, applications and logo, but not
its signed service agreement. The bookkeeping instructions (הוראות מס הכנסה
(ניהול פנקסי חשבונות), s. 25) require keeping business documents for 7 years
from the end of the tax year they relate to. The owner decided on 2026-12-28
to keep the contract, and the architect set the period: **until 31 December
(Israel time) of the deletion's year plus 7 years**. A company deleted on
2027-02-01 is kept until 2034-12-31.

## How it works

- **Which deletions keep it:** admin delete of a company
  (`DELETE /api/admin/companies/{id}`), reject of a registration, and delete
  of an admin-created profile. A contract is kept when RS approved the company:
  - the account is active;
  - the approval generated the contract PDF;
  - or there is a `company.approve` audit row for the profile (approved, then
    the link expired or the PDF step failed).

  A registration that was never approved keeps nothing: RS never accepted the
  offer, so its signature is deleted as before.
- **What is kept:** the contract PDF and the signature image the company drew,
  **at their original keys** (`contracts/<uuid>.pdf`, `signatures/<uuid>.png`).
  The deletion moves or copies nothing; it only leaves these files out of the
  files it deletes.
- **What is recorded:** one `retained_document` row per file, with:
  - the storage key;
  - the company name and ח.פ.;
  - the profile's contact person (`contact_name`, not proof of who signed: the
    PDF prints no name);
  - the signing time, the IP it was signed from, and the terms version
    accepted.

  Each row also has a `company.contract_retained` audit row
  (`target_type = 'RetainedDocument'`). A row is written even if its file is
  already missing from storage.
- **Nothing may delete a key listed in `retained_document`**, except the
  purge. A company's other files (logo, and the signature of a registration
  that was never approved) are deleted after the deletion commits.
- **The purge:** the nightly cleanup (`purge_expired_candidates` task,
  sub-task `purge_retained_documents`) deletes each file past `retain_until`,
  then its row, and writes a `retained_document.purge` audit row. A missing
  file counts as deleted. If storage refuses the delete, the row stays, the
  log says `cleanup.retained_document_not_deleted`, and the next night tries
  again. Until the S3 delete permissions are fixed, prod deletes return False,
  so expect that warning instead of a purge. That is safe: the file and its row
  both stay.

Code: `libs/shared/rs_shared/services/admin/retained_documents.py`.

## Find a contract

Prod RDS is VPC-only: run queries as a one-off task (the `prod-oneoff-task`
skill).

```sql
SELECT id, kind, storage_key, company_name, company_registration_number,
       contact_name, signed_at, signer_ip, terms_version,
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

Download from the laptop with the prod admin profile. Don't print a presigned
link from a one-off task: task output goes to CloudWatch and Loki, where the
link stays readable for as long as it is valid.

```bash
export AWS_PROFILE=rs-prod-admin AWS_REGION=us-east-1
BUCKET=$(aws ssm get-parameter --name /rs-recruiting/prod/AWS_S3_BUCKET_NAME \
  --query Parameter.Value --output text)
aws s3 cp "s3://$BUCKET/<storage_key>" ./
```

## Keep one longer

Don't delete retained files or rows by hand before `retain_until`. To keep one
longer (a dispute, a tax audit, a late return), push its `retain_until` out:

```sql
UPDATE retained_document SET retain_until = retain_until + interval '1 year'
 WHERE id = <id>;
```
