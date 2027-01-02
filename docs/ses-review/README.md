# SES production-access review material (English)

Prepared for the Amazon SES production-access review (tracking issue #1292, this material is #1288). The site and the
email are in Hebrew, except two plain-text English notices to employers (job posting approved / rejected); reviewers
read English.

- [site-summary-en.md](site-summary-en.md): who we are, what the platform does, what email we send and why, how a
  candidate stops status emails, volume, bounce and complaint handling, and our SES tests and sandbox sending so far.
- [privacy-policy-en.md](privacy-policy-en.md): convenience translation of the privacy policy. The Hebrew is binding.
- [sample-emails.md](sample-emails.md): subject and body of each email in Hebrew with an English translation.
- [sample-emails/](sample-emails/): each email as the app sends it, rendered with fake sample data: the HTML part
  (`.html`) and the plain-text part (`.txt`). Re-render with [render_samples.py](render_samples.py), which calls
  `rs_shared.templates.email.build_*_email`.

Sample data uses made-up names, "Sample Company" names and reserved addresses; no real people or employers appear.
The samples were rendered on 2027-01-02 from `main`. If the templates change before the case is submitted, re-render.
