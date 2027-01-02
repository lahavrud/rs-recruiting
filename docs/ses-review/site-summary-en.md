# RS Recruiting: English summary for reviewers

The website (https://rs-recruiting.com) is in Hebrew, and so is the email we send, with one exception: the two short
notices that tell an employer its job posting was approved or rejected are plain English text. This page describes the
service and the email we send in English. The Hebrew privacy policy is binding; an English convenience translation is in
[privacy-policy-en.md](privacy-policy-en.md).

## Who we are

RS Recruiting is a recruitment agency in Israel, based in Netanya. It is run by its owner, a licensed dealer (osek
murshe) under Israeli law. It specialises in property operations and related roles. Contact: support@rs-recruiting.com.

## What the platform does

- **Candidates** register on the site, activate their account from a link sent by email, and apply to open jobs on the
  public job board (https://rs-recruiting.com/jobs). A candidate can also apply to a job as a guest, without an account,
  by entering their details in the apply form. Each application goes to RS staff, and to the employer that posted the
  job.
- **Employers** (client companies) are invited by RS or ask to register. RS staff review each request. After approval
  the company activates its account from an emailed link and posts jobs.
- **RS staff** (two people) review applications and update their status in an admin area.

Every address we email was entered by its owner, when registering or applying to a job, or by RS staff, when they
invite a company to register. Internal emails go only to RS staff. We do not buy, rent, scrape or import address
lists.

## Email we send

All email is transactional: it is about the recipient's own account, application or job posting, or it is an
invitation from RS staff to a company to register. We send no marketing or promotional email, and no newsletters.

Every email is sent from noreply@rs-recruiting.com with `Reply-To: support@rs-recruiting.com`, so a recipient who
replies reaches our support address.

| Email | Sent to | When |
|---|---|---|
| Account activation | Candidate | After registering |
| Welcome | Candidate | After the candidate activates the account |
| Password reset | Any user | When the user asks for a reset |
| Application received | Candidate | After the candidate applies to a job |
| Application declined | Candidate | When staff decline the application. The candidate can stop these emails (see below) |
| Job closed | Candidate | When a job the candidate applied to is closed. The candidate can stop these emails (see below) |
| Data export ready | Candidate | When the candidate asks to download their data |
| Account deletion confirmation | Candidate | When the candidate asks to delete their account; the link confirms it |
| Company invitation | Employer contact | When RS invites a company to register |
| Company approval and activation | Employer contact | When RS approves a registration request (the signed service agreement is attached) |
| Company registration declined | Employer contact | When RS declines a registration request |
| Job posting approved / rejected | Employer contact | When RS approves or rejects a job posting the company submitted (plain text only, in English; see the top of this page) |
| Message about a job posting | Employer contact | When RS staff write to the company about one of its job postings |
| Security notices (two-step login) | Account owner | When two-step login is enabled or reset, a recovery code is used, or suspicious login attempts lock the account |
| **Internal:** new company registration | RS staff only | When a company finishes registering and waits for approval (the signed agreement is attached) |
| **Internal:** new job awaiting approval | RS staff only | When a company submits a new job posting |
| **Internal:** job posting updated | RS staff only | When a company edits a job posting |
| **Internal:** daily summary of new applications | RS staff only (2 people) | Once a day, if there are new applications |

Rows marked "Internal" go to RS staff only, never to candidates or employers.

### Stopping status emails

The two status emails about a candidate's application (application declined, job closed) can be stopped by the
candidate:

- Each one ends with a line "Don't want application updates by email?" and a link to a page on our site
  (https://rs-recruiting.com/unsubscribe) that confirms the choice. The link works without logging in.
- Each one carries the RFC 8058 one-click headers: `List-Unsubscribe` with an HTTPS link, and
  `List-Unsubscribe-Post: List-Unsubscribe=One-Click`. A mail client's one-click request unsubscribes directly.
  The application puts these headers into the message it builds, for either provider.
- A signed-in candidate can also turn these emails off, and back on, in their profile.
- The choice is checked when the email is queued and again just before it is sent, so an email queued before the
  candidate opted out is not sent.

This has been live in production since 2027-01-02 (release v0.44.0). We checked it on a real production email the same
day: the `List-Unsubscribe`, `List-Unsubscribe-Post` and `Reply-To` headers arrived intact and were covered by the DKIM
signatures, and DKIM, SPF and DMARC all passed. That email went through our current provider (Resend, see below).

Every other email is about the person's own account, application or job posting, is a company invitation from RS, is
a security or legal notice, or is an internal email to RS staff, and has no unsubscribe link. Two of these are started by
RS staff rather than by the recipient: the company invitation, and a message RS staff write to a company about one of
its job postings.

Samples, in Hebrew with an English translation, are in [sample-emails.md](sample-emails.md) for every email sent to a
candidate or an employer, except the plain-text job approved/rejected messages, and for the internal daily summary. The
other internal emails are listed without samples. The rendered HTML and plain-text parts of each sample are in
[sample-emails/](sample-emails/).

## Volume

These figures are for our current production sending, which goes through Resend (see below). From 13 to 31 December
2026 we sent about 170 emails; our logs for the sending service go back no further than 13 December. A typical day is
under 10 emails. The busiest day in that period was 21 December 2026, with 52 emails.

## Bounces and complaints

Production email is sent today through Resend, the email provider named in section 6 of the privacy policy. We are asking
for SES production access in order to move that sending to Amazon SES; the switch happens only after access is granted.
The SES side is set up for that move:

- The sending domain rs-recruiting.com is verified in SES in the AWS us-east-1 region, with DKIM signing (Easy DKIM,
  2048-bit), a custom MAIL FROM domain (bounce.rs-recruiting.com, SPF) and a DMARC policy of `p=quarantine` at 100%,
  with aggregate reports sent to dmarc@rs-recruiting.com.
- A SES configuration set publishes bounce and complaint events to Amazon SNS, which feeds an SQS queue (with a
  dead-letter queue). A worker in the application reads the queue and adds the address to the application's own
  suppression list. The application checks that list when an email is queued and again just before it is sent, so no
  further email goes to a suppressed address.
- The account-level SES suppression list is also on, for bounces and complaints.
- CloudWatch alarms on the account's bounce rate (at 2%) and complaint rate (at 0.05%) notify
  security@rs-recruiting.com by email (via SNS).
- Addresses come only from people who entered their own address, when registering or applying to a job, and from RS
  staff inviting a company. A guest application does not verify the address, so one address receives at most 5
  application confirmations in any 24 hours; further applications are still recorded, without the email.
- Candidates can stop the status emails, with a footer link or one-click unsubscribe (see "Stopping status emails").
- Replies go to support@rs-recruiting.com (`Reply-To`), not to the no-reply sender.

### Tests and sandbox sending so far (as of 2027-01-02)

- **Mailbox simulator, 2026-12-28:** we sent 4 messages through the configuration set to the SES mailbox simulator
  (success, bounce, complaint and suppression-list addresses). The bounce, complaint and suppression-list events reached
  the application, which added those three addresses to its suppression list. The bounce and complaint events in the
  account's sending metrics for 2026-12-28 come from this test; the account's reputation bounce and complaint rates
  stayed at 0.
- **Sandbox sending history, since 2026-12-28:** every weekday (Sunday to Thursday, the Israeli working week) a schedule
  sends our real email templates, filled with made-up data and marked as samples, through the configuration set to two
  internal mailboxes on rs-recruiting.com. From 28 to 31 December 2026: 27 sent, 27 delivered, 0 bounces, 0 complaints,
  0 rejects. The account's bounce and complaint rates were 0 every day. The schedule continues until 21 January 2027.
