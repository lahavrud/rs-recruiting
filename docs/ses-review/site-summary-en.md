# RS Recruiting: English summary for reviewers

The website (https://rs-recruiting.com) and every email we send are in Hebrew. This page describes the service and the
email we send in English. The Hebrew privacy policy is binding; an English convenience translation is in
[privacy-policy-en.md](privacy-policy-en.md).

## Who we are

RS Recruiting is a recruitment agency in Israel, based in Netanya. It is run by its owner, a licensed dealer (osek
murshe) under Israeli law. It specialises in property operations and related roles. Contact: support@rs-recruiting.com.

## What the platform does

- **Candidates** register on the site, activate their account from a link sent by email, and apply to open jobs on the
  public job board (https://rs-recruiting.com/jobs). Each application goes to RS staff, and to the employer that posted
  the job.
- **Employers** (client companies) are invited by RS or ask to register. RS staff review each request. After approval
  the company activates its account from an emailed link and posts jobs.
- **RS staff** (two people) review applications and update their status in an admin area.

All email recipients are people who registered themselves, or who were invited by RS or asked to register. We do not buy,
rent, scrape or import address lists.

## Email we send

All email is transactional: it is sent because of something the recipient did, or something that happened to their own
application or account. We send no marketing or promotional email, and no newsletters.

| Email | Sent to | When |
|---|---|---|
| Account activation | Candidate | After registering |
| Welcome | Candidate | After the candidate activates the account |
| Password reset | Any user | When the user asks for a reset |
| Application received | Candidate | After the candidate applies to a job |
| Application declined | Candidate | When staff decline the application |
| Job closed | Candidate | When a job the candidate applied to is closed |
| Data export ready | Candidate | When the candidate asks to download their data |
| Account deletion confirmation | Candidate | When the candidate asks to delete their account; the link confirms it |
| Company invitation | Employer contact | When RS invites a company to register |
| Company approval and activation | Employer contact | When RS approves a registration request (the signed service agreement is attached) |
| Company registration declined | Employer contact | When RS declines a registration request |
| Job posting approved / rejected | Employer contact | When RS approves or rejects a job posting the company submitted (plain text only) |
| Message about a job posting | Employer contact | When RS staff write to the company about one of its job postings |
| Security notices (two-step login) | Account owner | When two-step login is enabled or reset, a recovery code is used, or suspicious login attempts lock the account |
| **Internal:** new company registration | RS staff only | When a company finishes registering and waits for approval (the signed agreement is attached) |
| **Internal:** new job awaiting approval | RS staff only | When a company submits a new job posting |
| **Internal:** job posting updated | RS staff only | When a company edits a job posting |
| **Internal:** daily application digest | RS staff only (2 people) | Once a day, if there are new applications |

Rows marked "Internal" go to RS staff only, never to candidates or employers.

Samples, in Hebrew with an English translation, is in [sample-emails.md](sample-emails.md) for every email sent to a candidate or an employer, except the plain-text job approved/rejected messages. The internal emails are listed without samples. The rendered HTML of each
email is in [sample-emails/](sample-emails/).

## Volume

These figures are for our current production sending, which goes through Resend (see below). Typically under 10
emails a day. The peak so far is 52 in one day, and about 150 in the month to date (December 2026).

## Bounces and complaints

Production email is sent today through Resend, the email provider named in section 6 of the privacy policy. We are asking
for SES production access in order to move that sending to Amazon SES; the switch happens only after access is granted.
The SES side is set up for that move:

- The sending domain rs-recruiting.com is verified in SES in the AWS us-east-1 region, with DKIM signing (Easy DKIM,
  2048-bit), a custom MAIL FROM domain (bounce.rs-recruiting.com, SPF) and a DMARC policy of `p=quarantine` at 100%,
  with aggregate reports sent to a monitored mailbox.
- A SES configuration set publishes bounce and complaint events to Amazon SNS, which feeds an SQS queue (with a
  dead-letter queue). A worker in the application reads the queue and adds the address to the application's own
  suppression list, so no further email is sent to it.
- CloudWatch alarms on the account's bounce rate and complaint rate notify security@rs-recruiting.com by email (via SNS).
- Addresses come only from self-registered or invited users, and a user's address is the one they entered themselves.
