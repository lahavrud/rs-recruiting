# Sample emails: Hebrew originals with English translations

These are the real emails (`libs/shared/rs_shared/templates/email_types.py`, inside the layout
`libs/shared/rs_shared/templates/emails/_base.html`), rendered on 2027-01-02 with fake sample data (made-up names,
"Sample Company" names, placeholder links, an RFC 5737 documentation IP) by [render_samples.py](render_samples.py).
Each email is sent as multipart, HTML and plain text, both rendered from the same content. For each sample,
[sample-emails/](sample-emails/) has the HTML part (`.html`) and the plain-text part (`.txt`, after a `Subject:` line).
The quotes below follow the HTML. The English text is a translation for reviewers; recipients get only the Hebrew.

The subject lines are the ones the app actually sends. Every HTML email has the same frame: a header with the RS
Recruiting logo; a footer with three links (open jobs "משרות פתוחות", about "אודות", support "תמיכה"); and the line
"RS Recruiting · נתניה, ישראל" ("RS Recruiting, Netanya, Israel") with a copyright line (the year the email is sent, so 2027 in these samples). The plain-text part ends with
the support address instead. The text is right-to-left. All are sent from noreply@rs-recruiting.com, with
`Reply-To: support@rs-recruiting.com`, so a reply goes to our support address, not to the no-reply sender.

The two status emails a candidate can stop (4 and 5) also carry a locked footer line with an unsubscribe link, and
the RFC 8058 one-click headers (`List-Unsubscribe` with an HTTPS link, `List-Unsubscribe-Post:
List-Unsubscribe=One-Click`; shown at the top of their `.txt`). The link opens a confirm page; a one-click POST from the
mail client unsubscribes directly. Every other email here is about the person's own account, application or job
posting, is a company invitation from RS, is a security or legal notice, or is an internal email to RS staff, and has no
unsubscribe. The company invitation (7) and the message about a job posting (14) are started by RS staff, not by the
recipient.

---

## 1. Candidate account activation ([html](sample-emails/01-candidate-activation.html), [text](sample-emails/01-candidate-activation.txt))

**Subject:** הפעלת חשבון מועמד – RS Recruiting
*Candidate account activation, RS Recruiting*

**Hebrew**

> עוד צעד אחד — הפעילו את החשבון
>
> תודה שנרשמתם ל-RS Recruiting. לאחר ההפעלה תוכלו לעקוב אחרי כל ההגשות שלכם, לנהל את הפרופיל ולהגיש מועמדות למשרות חדשות.
>
> [הפעלת החשבון]
>
> הקישור תקף ל-24 שעות. אם פג תוקפו, ניתן לבקש קישור חדש מדף ההתחברות.
>
> אם לא יזמתם הרשמה — פשוט התעלמו מהמייל הזה. לא בוצעה אף פעולה בחשבונכם.

**English**

> One more step: activate your account
>
> Thank you for registering with RS Recruiting. After activation you can follow all your applications, manage your
> profile and apply for new jobs.
>
> [Activate account]
>
> The link is valid for 24 hours. If it has expired, you can request a new link from the login page.
>
> If you did not register, just ignore this email. No action was taken on your account.

---

## 2. Password reset ([html](sample-emails/02-password-reset.html), [text](sample-emails/02-password-reset.txt))

**Subject:** איפוס סיסמה — RS Recruiting
*Password reset, RS Recruiting*

**Hebrew**

> איפוס סיסמה
>
> קיבלנו בקשה לאיפוס הסיסמה לחשבונכם ב-RS Recruiting. לחצו על הכפתור כדי להגדיר סיסמה חדשה.
>
> [איפוס הסיסמה]
>
> הקישור תקף ל-60 דקות בלבד.
>
> אם לא ביקשתם איפוס סיסמה — התעלמו מהמייל הזה. הסיסמה הנוכחית לא תשתנה.

**English**

> Password reset
>
> We received a request to reset the password for your RS Recruiting account. Click the button to set a new password.
>
> [Reset password]
>
> The link is valid for 60 minutes only.
>
> If you did not ask for a password reset, ignore this email. Your current password will not change.

---

## 3. Application received ([html](sample-emails/03-application-received.html), [text](sample-emails/03-application-received.txt))

**Subject:** מועמדותך למשרת 'Property Operations Coordinator' התקבלה
*Your application for the position 'Property Operations Coordinator' was received*

**Hebrew**

> מועמדותך התקבלה
>
> שלום Dana Sample,
>
> קיבלנו את מועמדותך למשרת Property Operations Coordinator.
>
> הצוות יבחן את פרטיך בקרוב ונחזור אליך עם עדכון.
>
> אין צורך לשלוח את המועמדות שוב — הכל אצלנו.

**English**

> Your application was received
>
> Hello Dana Sample,
>
> We received your application for the position Property Operations Coordinator.
>
> The team will review your details soon and we will get back to you with an update.
>
> There is no need to send the application again; we have everything.

---

## 4. Application declined ([html](sample-emails/04-application-decline.html), [text](sample-emails/04-application-decline.txt))

**Subject:** עדכון בנוגע למועמדותך למשרת Property Operations Coordinator — RS Recruiting
*An update about your application for the position Property Operations Coordinator, RS Recruiting*

**Hebrew**

> עדכון בנוגע למועמדותך
>
> Dana Sample שלום,
>
> ראשית, אנו רוצים להודות לך על הזמן שהשקעת בהגשת המועמדות ועל העניין שגילית בתפקיד.
>
> לאחר בחינה מעמיקה של קורות החיים מול צרכי הלקוח, הרינו לעדכנך כי בשלב זה הוחלט לבחון מועמדים שרקעם התעסוקתי תואם באופן מדויק יותר את הפרופיל המבוקש.
>
> יחד עם זאת, התרשמנו מהפרופיל המקצועי ונשמח לשמור את קורות החיים אצלנו. במידה ותעמוד על הפרק משרה שתהלם את הכישורים והניסיון הרלוונטיים, נשמח מאוד ליצור קשר.
>
> שוב תודה, והרבה הצלחה בהמשך הדרך המקצועית.
>
> בברכה,
> צוות RS Recruiting
>
> סבורים שחלה טעות? ניתן לפנות אלינו ישירות: support@rs-recruiting.com
>
> לא מעוניינים לקבל עדכונים על מועמדויות באימייל? [להפסקת העדכונים](https://rs-recruiting.com/unsubscribe?token=SAMPLE-TOKEN)

**English**

> An update about your application
>
> Hello Dana Sample,
>
> First, we want to thank you for the time you put into applying and for your interest in the role.
>
> After a thorough review of your CV against the client's needs, we inform you that at this stage it was decided to
> consider candidates whose employment background matches the requested profile more closely.
>
> That said, we were impressed by your professional profile and would be glad to keep your CV with us. If a position
> comes up that suits the relevant skills and experience, we would be happy to get in touch.
>
> Thank you again, and good luck in your professional path.
>
> Kind regards,
> The RS Recruiting team
>
> Think there was a mistake? You can contact us directly: support@rs-recruiting.com
>
> Don't want application updates by email? [Stop these updates](https://rs-recruiting.com/unsubscribe?token=SAMPLE-TOKEN)

---

## 5. Job closed ([html](sample-emails/05-job-closed-candidate.html), [text](sample-emails/05-job-closed-candidate.txt))

**Subject:** עדכון בנוגע למועמדותך למשרת Property Operations Coordinator — RS Recruiting
*An update about your application for the position Property Operations Coordinator, RS Recruiting*

**Hebrew**

> עדכון בנוגע למועמדותך
>
> Dana Sample שלום,
>
> תודה על מועמדותך ועל העניין שגילית בתפקיד Property Operations Coordinator.
>
> לצערנו, המשרה נסגרה. הדבר אינו קשור לפרופיל שלך אלא נובע מנסיבות פנימיות — כגון איוש המשרה או שינוי בצרכי הגיוס.
>
> נשמח לשמור את קורות החיים שלך ולפנות אליך כשתעמוד על הפרק משרה שתתאים לכישוריך.
>
> בברכה,
> צוות RS Recruiting
>
> לשאלות נוספות, ניתן לפנות אלינו ישירות: support@rs-recruiting.com
>
> לא מעוניינים לקבל עדכונים על מועמדויות באימייל? [להפסקת העדכונים](https://rs-recruiting.com/unsubscribe?token=SAMPLE-TOKEN)

**English**

> An update about your application
>
> Hello Dana Sample,
>
> Thank you for your application and your interest in the role Property Operations Coordinator.
>
> Unfortunately, the position has been closed. This is not related to your profile; it results from internal
> circumstances, such as the position being filled or a change in hiring needs.
>
> We would be glad to keep your CV and to contact you when a position that suits your skills comes up.
>
> Kind regards,
> The RS Recruiting team
>
> For further questions, you can contact us directly: support@rs-recruiting.com
>
> Don't want application updates by email? [Stop these updates](https://rs-recruiting.com/unsubscribe?token=SAMPLE-TOKEN)

---

## 6. Company registration approved ([html](sample-emails/06-company-approval.html), [text](sample-emails/06-company-approval.txt))

**Subject:** בקשת ההרשמה שלכם אושרה – RS Recruiting
*Your registration request was approved, RS Recruiting*

**Hebrew**

> הבקשה אושרה — ברוכים הבאים
>
> בקשת ההרשמה של Sample Company A Ltd אושרה. מצורף לאימייל זה החוזה החתום לתיקייתכם.
>
> לחצו על הכפתור להפעלת החשבון ותחילת פרסום משרות.
>
> [הפעלת החשבון]
>
> לאחר ההפעלה תוכלו להתחבר ולהתחיל לפרסם משרות באופן מיידי.

**English**

> The request was approved: welcome
>
> The registration request of Sample Company A Ltd was approved. The signed agreement is attached to this email for
> your records.
>
> Click the button to activate the account and start posting jobs.
>
> [Activate account]
>
> After activation you can log in and start posting jobs immediately.

---

## 7. Company invitation ([html](sample-emails/07-company-invite.html), [text](sample-emails/07-company-invite.txt))

**Subject:** הזמנה להרשמה ל-RS Recruiting
*Invitation to register with RS Recruiting*

**Hebrew**

> הוזמנתם להצטרף ל-RS Recruiting
>
> קיבלתם הזמנה אישית להירשם לפלטפורמת RS Recruiting ולהתחיל לפרסם משרות ולמצוא את המועמדים הנכונים.
>
> [השלמת תהליך ההרשמה]
>
> הקישור תקף לשעתיים בלבד. לאחר מכן יש לפנות לצוות RS Recruiting לקבלת הזמנה חדשה.

**English**

> You have been invited to join RS Recruiting
>
> You have received a personal invitation to register on the RS Recruiting platform, post jobs and find the right
> candidates.
>
> [Complete registration]
>
> The link is valid for two hours only. After that, contact the RS Recruiting team for a new invitation.

---

## 8. Security notice, two-step login enabled ([html](sample-emails/08-mfa-security-notice.html), [text](sample-emails/08-mfa-security-notice.txt))

**Subject:** אימות דו-שלבי הופעל — RS Recruiting
*Two-step verification enabled, RS Recruiting*

**Hebrew**

> אימות דו-שלבי הופעל
>
> אימות דו-שלבי הופעל בחשבון שלכם. מעכשיו כל כניסה תדרוש גם קוד מאפליקציית האימות, וכל שאר החיבורים לחשבון נותקו.
>
> 28/12/2026 10:00 (שעון ישראל) · 203.0.113.7
>
> לא אתם? החליפו מיד את הסיסמה ופנו אלינו: support@rs-recruiting.com

**English**

> Two-step verification enabled
>
> Two-step verification was enabled on your account. From now on every login will also require a code from the
> authenticator app, and all other sessions on the account were signed out.
>
> 28/12/2026 10:00 (Israel time) · 203.0.113.7
>
> Not you? Change your password immediately and contact us: support@rs-recruiting.com

---

## 9. Daily summary of new applications, internal ([html](sample-emails/09-admin-daily-summary.html), [text](sample-emails/09-admin-daily-summary.txt))

Sent only to the two RS staff members, never to candidates or employers.

**Subject:** סיכום מועמדויות יומי — 3 מועמדויות חדשות
*Daily applications summary: 3 new applications*

**Hebrew**

> סיכום מועמדויות יומי
>
> התקבלו 3 מועמדויות חדשות מאז הסיכום הקודם.
>
> Property Operations Coordinator · Sample Company A (2)
> Dana Sample — חדשה
> Ron Example — חדשה
>
> Building Maintenance Supervisor · Sample Company B (1)
> Lior Test — חדשה
>
> [מעבר לניהול מועמדויות]

**English**

> Daily applications summary
>
> 3 new applications were received since the previous summary.
>
> Property Operations Coordinator · Sample Company A (2)
> Dana Sample: new
> Ron Example: new
>
> Building Maintenance Supervisor · Sample Company B (1)
> Lior Test: new
>
> [Go to application management]

---

## 10. Welcome, after activation ([html](sample-emails/10-candidate-welcome.html), [text](sample-emails/10-candidate-welcome.txt))

**Subject:** ברוכים הבאים ל-RS Recruiting
*Welcome to RS Recruiting*

**Hebrew**

> ברוכים הבאים ל-RS Recruiting
>
> החשבון שלכם פעיל. הנה כמה דברים שכדאי לעשות עכשיו:
>
> 01 עיינו במשרות הפתוחות והגישו מועמדות
> 02 מלאו את הפרופיל האישי והעלו קורות חיים
> 03 עקבו אחרי סטטוס ההגשות שלכם באזור האישי
>
> [למשרות הפתוחות]

**English**

> Welcome to RS Recruiting
>
> Your account is active. Here are a few things worth doing now:
>
> 01 Browse the open jobs and apply
> 02 Fill in your personal profile and upload a CV
> 03 Follow the status of your applications in your personal area
>
> [To the open jobs]

---

## 11. Data export ready ([html](sample-emails/11-data-export-ready.html), [text](sample-emails/11-data-export-ready.txt))

**Subject:** ייצוא הנתונים שלכם מוכן – RS Recruiting
*Your data export is ready, RS Recruiting*

**Hebrew**

> הנתונים שלכם מוכנים להורדה
>
> ייצוא הנתונים האישיים שביקשתם הוכן. הוא מכיל את פרטי הפרופיל שלכם ואת כל ההגשות.
>
> [הורדת הנתונים]
>
> הקישור תקף ל-24 שעות בלבד ויפוג לאחר הורדה ראשונה.

**English**

> Your data is ready to download
>
> The export of the personal data you requested has been prepared. It contains your profile details and all your applications.
>
> [Download the data]
>
> The link is valid for 24 hours only and expires after the first download.

---

## 12. Account deletion confirmation ([html](sample-emails/12-account-deletion-confirmation.html), [text](sample-emails/12-account-deletion-confirmation.txt))

**Subject:** בקשה למחיקת החשבון שלכם — יש לאשר
*Your account deletion request: confirmation needed*

**Hebrew**

> בקשה למחיקת החשבון שלכם
>
> קיבלנו בקשה למחיקת חשבונכם ב-RS Recruiting. לאישור המחיקה לחצו על הכפתור.
>
> פעולה זו בלתי הפיכה — כל הנתונים האישיים שלכם יימחקו לצמיתות.
>
> [אישור מחיקת החשבון]
>
> הקישור תקף ל-24 שעות בלבד.
>
> אם לא ביקשתם למחוק את החשבון — התעלמו מהמייל הזה. החשבון שלכם לא יימחק.

**English**

> Your account deletion request
>
> We received a request to delete your RS Recruiting account. To confirm the deletion, click the button.
>
> This action cannot be undone: all your personal data will be permanently deleted.
>
> [Confirm account deletion]
>
> The link is valid for 24 hours only.
>
> If you did not ask to delete the account, ignore this email. Your account will not be deleted.

---

## 13. Company registration declined ([html](sample-emails/13-company-registration-declined.html), [text](sample-emails/13-company-registration-declined.txt))

**Subject:** בקשת ההרשמה נדחתה – RS Recruiting
*The registration request was declined, RS Recruiting*

**Hebrew**

> עדכון בנוגע לבקשת ההרשמה
>
> בקשת ההרשמה של Sample Company A Ltd לא אושרה בשלב זה.
>
> אם אתם סבורים שמדובר בטעות, אנא צרו קשר עם צוות RS Recruiting ונשמח לבחון את הבקשה מחדש.

**English**

> An update about the registration request
>
> The registration request of Sample Company A Ltd was not approved at this stage.
>
> If you think this is a mistake, please contact the RS Recruiting team and we will be glad to review the request again.

---

## 14. Message from RS staff about a job posting ([html](sample-emails/14-job-contact-from-admin.html), [text](sample-emails/14-job-contact-from-admin.txt))

**Subject:** פנייה בנוגע למשרה — RS Recruiting
*About a job posting, RS Recruiting*

**Hebrew**

> פנייה בנוגע למשרה
>
> שלום Sample Company A Ltd,
>
> פנייה זו נשלחה בנוגע למשרת Property Operations Coordinator.
>
> Sample note from the RS team about this job posting.
>
> לשאלות נוספות, אנא פנו לצוות RS Recruiting.

**English**

> About a job posting
>
> Hello Sample Company A Ltd,
>
> This message was sent about the position Property Operations Coordinator.
>
> Sample note from the RS team about this job posting. (Free text written by the RS staff member.)
>
> For further questions, please contact the RS Recruiting team.

---

## 15. Job posting approved ([html](sample-emails/15-job-posting-approved.html), [text](sample-emails/15-job-posting-approved.txt))

**Subject:** המשרה 'Property Operations Coordinator' אושרה ופורסמה — RS Recruiting
*The job posting 'Property Operations Coordinator' was approved and published, RS Recruiting*

**Hebrew**

> המשרה אושרה ופורסמה
>
> המשרה מוצגת מעכשיו בלוח המשרות של RS Recruiting, ומועמדים יכולים להגיש אליה מועמדות.
>
> כותרת המשרה: Property Operations Coordinator
> מיקום: נתניה
>
> צוות RS Recruiting בוחן כל מועמדות, ומועמדים מתאימים יופיעו בעמוד המשרה בחשבון החברה.
>
> [לניהול המשרות]
>
> ניתן לעדכן את פרטי המשרה בכל עת מעמוד המשרות.

**English**

> The job posting was approved and published
>
> The job posting now appears on the RS Recruiting job board, and candidates can apply to it.
>
> Job title: Property Operations Coordinator
> Location: Netanya
>
> The RS Recruiting team reviews every application, and suitable candidates will appear on the job's page in the
> company's account.
>
> [Manage job postings]
>
> The job details can be updated at any time from the job postings page.

---

## 16. Job posting not approved ([html](sample-emails/16-job-posting-rejected.html), [text](sample-emails/16-job-posting-rejected.txt))

**Subject:** המשרה 'Property Operations Coordinator' לא אושרה לפרסום — RS Recruiting
*The job posting 'Property Operations Coordinator' was not approved for publication, RS Recruiting*

**Hebrew**

> המשרה לא אושרה לפרסום
>
> המשרה נבדקה ולא אושרה לפרסום בשלב זה, ולכן לא תוצג בלוח המשרות.
>
> כותרת המשרה: Property Operations Coordinator
> מיקום: נתניה
>
> כדי לפרסם את המשרה, יש ליצור משרה חדשה עם הפרטים המתוקנים בעמוד המשרות. גם המשרה החדשה תיבדק לפני פרסומה.
>
> [לניהול המשרות]
>
> לבירור הסיבה או לכל שאלה, ניתן לפנות אלינו: support@rs-recruiting.com

**English**

> The job posting was not approved for publication
>
> The job posting was reviewed and not approved for publication at this stage, so it will not appear on the job board.
>
> Job title: Property Operations Coordinator
> Location: Netanya
>
> To publish the job, create a new job posting with the corrected details on the job postings page. The new posting
> will also be reviewed before it is published.
>
> [Manage job postings]
>
> To ask about the reason, or with any other question, you can contact us: support@rs-recruiting.com

---

## Not sampled

- **Internal, to RS staff only:** new company registration, new job awaiting approval, job posting updated. See the table in [site-summary-en.md](site-summary-en.md).
