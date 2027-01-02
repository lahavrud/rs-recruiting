# Frontend Rules

## Design System

Dark luxury boutique aesthetic. Every color from the token system — **no hardcoded hex values**.

### Layers (design system)

`design/` (tokens: `tokens.css`, `theme-admin.css`, `theme-paper.css`, imported by `index.css`; `motion.ts`, `interactive.ts`, `cx.ts`, `useThemeScope.ts`) -> primitives (`components/ui/`; lucide only in `Icon/`, Radix only here) -> admin patterns (`components/admin/{patterns,status,shell}`; no pages, no services) -> features (`pages/admin/<feature>/`; services only from `use*.ts`). `eslint.layers.js` enforces the imports, and in the admin, the app shell (`components/layout`) and the primitives bans white/NN, any arbitrary `text-[…]` size (`px`, `clamp()`, `em`; use the scale; arbitrary colours are left to the hex and token guards), raw surfaces (`bg-card`, `admin-*`, `paper*`), hex, physical sides (`ml`, `text-right`; `left-1/2` centring is fine), stage hues outside the stage map, `<svg>` outside `Icon/` and `title=` (on DOM tags and on components like `Button` or `Link` that pass it on; `TITLE_PROP_OK` names the components whose `title` is a heading). Files that still break a guard are in its `LEGACY` list (a warning there): fix a file, delete it from the list. A clickable DOM element without an `interactive.*`/`buttonClass` class is a warning. Flat config replaces rule options per block, so build any new `no-restricted-imports` block with `restricted()`.

### Color tokens (`design/tokens.css` `@theme`)

| Token | Value | Usage |
|---|---|---|
| `card-raised` | `#1E1C1A` | Modals, elevated cards, hover targets |
| `card` | `#1A1816` | Default card/panel surfaces |
| `section` | `#181614` | Landing page dark sections |
| `well` | `#141210` | Form inputs, table headers (sunken) |
| `page` | `#121110` | Main content area |
| `void` | `#0D0B09` | Nav bars, header, auth backgrounds |
| `copper` | `#BA7535` | Primary accent, CTAs, active states, eyebrow text |
| `copper-light` | `#C98544` | Copper text on a copper tint or a raised surface, where `copper` falls under 4.5:1 |
| `gold` | `#C9A84C` | Hover state for copper elements |
| `copper-dark` | — | Pressed variant |
| `nickel` | — | Neutral metallic text |

Status tokens: `success`, `warning`, `danger`, `info`, `hired`, light enough to read as text (4.5:1 on `card-raised` and on a 15% tint of themselves over `card` or `card-raised`); as fills they carry no text. A solid `destructive` fill takes `text-on-destructive` (dark).

**Contrast (WCAG 2.0 AA, the legal bar in Israel, IS 5568):** text 4.5:1, large text and icons 3:1, on the real background. On the dark surfaces:
- White text is `text-white/50` at least (5.2:1 on `card-raised`); `/45` and below fail on cards. Placeholders are text too: use `placeholder:text-placeholder` (5.2:1). Only disabled controls are exempt.
- No copper or gold below full strength as text (`text-copper/70` read 3.1:1). Muted copper isn't possible: use `text-copper`, or `text-copper-light` on a tint or a raised surface. Gold at `/80` at least.
- A copper fill is `bg-action text-on-action`: dark text on copper (5.2:1) and on the gold hover (8.6:1), site and admin alike. White on copper read 3.8:1.
- Decoration (a watermark numeral) is exempt: mark it `aria-hidden` (screen readers do read CSS content), and draw it as CSS content (`before:content-[attr(data-num)]`) so axe doesn't measure it as text. Never use this for anything that carries meaning.
- `npm run test:a11y` (CI job `a11y-smoke`) runs axe over the public pages, and the admin home, candidates list and person page as a signed-in admin (`e2e/adminFixtures.ts`: an unsigned token, which the SPA only decodes for routing), plus overlays checked open (a row menu, a `ChoiceMenu`, the create company and invite dialogs, the job switcher with a row hovered) and a closed job's page (its bar with and without "פרסום מחדש"), at 1440 and 400 with the API mocked, failing on serious or critical. It also submits register-candidate, forgot-password, login and apply step 1 empty, and checks that focus lands on an invalid field that has a description. On the job page (1440) it checks that wheel-scrolling the desk never scrolls the document, and on the candidates list and a person's page (1440 and 400, in a 320px-tall window) that wheel-scrolling `<main>` never does, and on the home, both lists, the person page and the job page that every absolute element inside `<main>` has its containing block there: the admin shell is viewport-tall and only its panes scroll. And that Back, or the person page's back link, from a person opened at row 60 of the candidates list returns to the same rows at the same offset with no request, and a nav visit starts at the top.

**Names (WCAG 2.5.3, label in name):** a control's accessible name contains its visible text, in the same order, so a voice user can say what they see. Don't put an `aria-label` that rewords a visible label; let the content name it (`sr-only` for what only the icon rail hides), or keep the visible text whole inside the label (`מיון: החדשים קודם`). A selected row that opens a record is a `<button aria-current>`; `aria-selected` belongs to options, tabs and grid cells. A container that scrolls with nothing focusable inside takes `tabIndex={0}` and a region name. Repeated controls carry their row's name (`common:moreFor`: "פעולות נוספות: דנה לוי", "מחיקת <name>"), so a list of buttons or a voice command can tell them apart. Two landmarks of one kind on a page each get a name (`nav:mainNavigation`, `common:breadcrumb`). A logo next to the visible name is `<Logo isDecorative>`.

### Typography
- Inter (weights 300–600) for body and UI text.
- `font-display` (Heebo, up to 900) for display headings: the landing page today, and the language new admin UI should follow.
- `font-wordmark` (Playfair Display): **only** LogoBanner and the landing hero. Never on body or UI headings.

### Look and feel

Lahav rejected a first admin mockup as "AI slop" (2026-11-22). New UI follows the landing page's language:

- Near-black surfaces (admin: the warm palette below), brass (copper→gold) hairlines, light body text, tracked copper eyebrows, square corners (2px). No pill/chip clutter.
- Strict alignment: one control height, a shared content edge, column headers aligned with row values, actions placed next to what they act on.
- Icons over text labels for actions like WhatsApp and phone; a circled + adds a note. No keyboard shortcuts unless asked.
- Quiet focus states (no copper/orange glow). Small, purposeful animations, so every press visibly does something.
- Hebrew must read as native: avoid forms like "בשלב בבדיקה" or "עבר לשיחה"; prefer impersonal phrasing ("הוגשה") over /ה.
- **Interaction feedback in the admin (`/admin/*`; Lahav, 2026-12-22):** everything clickable answers the hand, from shared presets in `design/interactive.ts` (`interactive.row|item|icon|link|overlay|press`, on the `--press-scale`, `--press-sink`, `--duration-press`, `--duration-hover` tokens; `components/ui/interaction.ts` keeps the names `buttonClass`, `interactiveRow`, `interactiveOverlay`, `pressGive`), never per-component styling. Hover is a colour or wash change only: nothing moves, scales or lifts on hover. Motion belongs to three things: the press give at pointer-down (~2% scale-down, 100ms, `ease-calm`, deeper wash, released on pointer-up; reduced motion keeps the colour and drops the scale), the selection indicator (a `layoutId` element that slides between the current nav item, tab or stage), and the page switch (`AdminRouteTransition`: ~200ms fade plus 8px travel in the reading direction, Back reverses it, never starts blank). Disabled and pending controls do not give. Hover must be visible: a link that rests at `fg` underlines on hover (`interactive.link`), and an `overlay` row (cover link `interactive.cover`) or `tableRow` washes only while its own cover is hovered, never while a nested link or button is, since that control answers itself. The public site is redesigned later and is not covered; the record panes still on the companies and applications pages (trash rotation) predate the rule.
- **One vertical nav (Lahav, 2026-12-27):** never place a second vertical nav (a section index, a sub-nav rail) beside the app sidebar. Sub-navigation inside a page is horizontal tabs (`components/ui/Tabs`, the tab in the URL as `?tab=`; ARIA tabs keys, the sliding `layoutId` rule). A settings page is the common pattern: tabs under the title, one centred column per tab of titled groups (`components/admin/patterns/SettingsGroup`) whose rows (`SettingsRow`, `ExpandRow`) put the label on one side and the control on the other between thin dividers, not stacked cards; a rare action opens inline under its row (`Collapse`; focus into the form on open, back to the row's button on close).
- Render it (headless `chromium --screenshot`) and check desktop and 400px widths before showing it.

### Admin palette and stage colours

The admin shell (`/admin/*`) is warm, not near-black. Paint it with the semantic tokens, which the admin theme maps to the warm values: `bg-surface` (page), `bg-surface-panel`, rows `bg-surface-row`, `bg-surface-lift`, text `text-fg`, secondary `text-fg-muted`, `border-line`/`line-strong`, `bg-skeleton`, `text-destructive`. The raw `admin-*` values are for `design/` only; never white/NN on admin surfaces, never hex. Type, in the admin (rem, so the browser's font-size setting applies): `text-meta` 13, `text-small` 14, `text-body` 16, `text-lead` 18, `text-title` 20, `text-headline` 29, `text-display` 40 (each with its line height; elsewhere body is 15, lead 17, title 19). The admin floor: reading text (answers, notes, record fields, CV-adjacent text) `text-body` in `text-fg`, capped at `max-w-[62ch]` (about 70 Hebrew letters a line; 70ch runs near 88); secondary at least `text-small`; labels at least `text-xs` (12); nothing smaller, and `text-fg-muted` only for metadata. `text-meta` (13) is a label size: short values glanced at beside something else (counts, dates, wait days, stage captions). Anything read on its own, a sentence or a note, is `text-small` (14) or larger. Shared primitives size hints and badges with `text-(length:--fs-label)`/`--fs-tag` (11/10px on the site, 12px in the admin); control heights `h-control` (46) and `h-control-sm` (40). Other roles and public pages keep the standard surfaces.

- **One accent for the primary action** (copper button); colour may also carry **stage meaning**: each stage has a hue (`stage-new` gold, `-contact` copper, `-review` wine, `-sent` green) with `-text` and `-tint` variants, mapped in `components/admin/workspace/workspaceStages.ts` (`WORKSPACE_STAGES[i].hue`; a status's hue and label via `statusHue`/`statusBadgeCls`/`statusLabelKey`). Use that map for circles, labels and counts; no other decoration in those hues.
- Company names are copper via `<CompanyName>` with no overrides. Don't use `!` utilities to fight a component's colour: they sit in a CSS layer and win over any later override.
- Text must reach AA (4.5:1) on its real background (see Contrast above); the lowest pair today is copper on `admin-row` (4.67), so don't darken the row token.

### Job page (`/admin/jobs/:jobId`)

Layers: tokens (`design/`; `design/motion.ts` is the one motion vocabulary, the approve sequence timings are in `pages/admin/job/jobChoreography.ts` and `UNDO_MS` in `contexts/toastContext.ts`) -> primitives (`components/ui/`, `Button` role variants) -> admin patterns (`components/admin/workspace/`: `workspaceStages.ts` the one stage map: every status → stage ("closed" included) → label key and hue, read by every admin status display, so none renders blank, `jobCounts.ts` the open-job definitions) -> the feature (`pages/admin/job/`). Per feature: data hooks (`useJob`, `useJobApplications`, `hooks/useJobCounts` shared store, reset on logout), URL state (`useJobRoute`: `?stage=&candidate=`, a phone's list click pushes), the move/settle/undo machine (`useStageFlow`), pure helpers (`jobPageUtils`, `jobStages` = the `?stage=` param and endpoint counts), presentational components. `AdminJobPage` is layout and wiring only and is keyed by `jobId`. The 900px breakpoint is `wide:`/`max-wide:` (`--breakpoint-wide`); the desk is a size container (`@container/desk`), so the CV's margin button responds to the desk's width (`@min-[904px]/desk:`, which is a 1360px screen; the desk has no padding of its own, `JOB_DESK_INNER_CLS` holds it). The CV sheet (`PdfSheet`) draws a page only as it nears the view and frees the canvas of one far from it (a 10-page CV holds a few pages' bitmaps, not ten); the phone reader also caps a page canvas at two screens' worth of device pixels (`readerPixelBudget`: pdf.js's mobile cap on a phone, never past iOS's 2^24 px canvas limit), since iOS kills a tab whose canvases pass ~384 MB. The desk is `relative`, the containing block of anything absolute on it: an `sr-only` element with no positioned ancestor there was placed against the viewport and made the whole shell scroll. Undo is a Toaster action and the status endpoint takes `expected_status` (409 = changed since: say so quietly, never retry). A press confirms on the button (`ActionButton`, ~0.9s hold, no callbacks after unmount); `settled` only advances when the admin is still on that candidate. Hebrew labels are impersonal (no gendered forms). Status changes are free-form on the backend, so the forward moves live in `jobPageUtils.actionsFor`, and so does the one move out of "closed": `reopen` of a decline (RS's to new, the company's to the company stage; not withdrawn or hired, and only while the job is published), sent with `expected_status`; the page stays on the candidate. An undo sends `notify_candidate: false`, so taking a reopen back does not email the decline a second time. Declining opens `DeclineDialog`: send RS's decline email or not (`notify_candidate`, always with `expected_status`, which the server needs to honour it; a skip is audited "(no email)"), with the exact email from `GET /api/admin/applications/{id}/decline-email` in `EmailFrame` (a sandboxed `srcdoc` frame). `decline_emailed_at` on the application survives a reopen, so a reopened candidate who already got one is told so and the step defaults to no email. The send path is one backend function, `services/admin/decline_email.queue_decline_email`: editable templates and the delayed send wrap it, never a second path. The job's own actions live here too: a job in `PENDING_APPROVAL` shows `PendingApproval` above the columns and `JobPreview` (the job as candidates will read it) in the desk, or on the phone before the stages, since approving publishes it (approve, or reject behind `ConfirmDialog`; the endpoints email the company when it has an account; 400 means already decided), and the header opens `ContactCompanyDialog`. A `CLOSED` job shows `ClosedJob` in the same place: since when (`JobAdminDetail.closed_at`), that it is off the site, and "פרסום מחדש" (the edit form's status `PUT`, from `useJob`; it does not reopen the applications the close moved to "המשרה נסגרה"), only when `JobAdminDetail.can_republish` says the job was on the site when it closed (read from its audit trail; a company job rejected or closed while waiting goes live only through approval, which emails the company); its desk shows the job (`JobPreview` as "פרטי המשרה") until a candidate is picked, a job whose people all closed with it opens on the closed stage, and on a phone the bar shows only over the stages. At desktop width a desk with nobody to open (an empty stage, a job just republished) shows the job's details, never nothing. A company with no account has no inbox: `GET /api/admin/jobs/{id}` (`JobAdminDetail`) says `company_has_account` and gives the profile's contact person, so the header offers "פרטי איש הקשר" instead of a send, and `POST .../contact` answers 409 `company_has_no_account` rather than a silent no-op. Never show "sent" for a send that did not happen. The home's "סגורות" tab is every job that is not published, pending approval first with a label (and the status line names waiting jobs, so they aren't findable only there), so `GET /api/admin/jobs/application-counts` returns every job; the tab is in the URL (`?tab=closed`), and a row there draws its stage strip only when someone is in a stage (`hasPipeline`; closing a job empties its pipeline). "New" means a pending candidate under `LONG_WAIT_DAYS` (30) for the sidebar badge, the home status line, the home's "חדשים:" line and its "דורשות טיפול" order (older ones are listed apart as "ממתינים זמן רב"); the stage circles, the job switcher and the next-job offer count every pending candidate. The definition lives in `components/admin/workspace/jobCounts.ts`. Companies waiting for approval are only those the admin must act on: registered and not yet approved, or approved with a link that expired unused (only a re-approval sends a new one; the nightly token purge doesn't move it back), one predicate (`company_awaiting_approval` in `rs_shared/services/admin/_filters.py`) behind `GET /api/admin/companies/pending/count` and the overview's `pending_companies`. Approved ones with a live link whose owner hasn't activated stay listed on the pending tab, after the others and marked "אישור נשלח", but are not counted; an expired link is counted and marked "הקישור פג תוקף", and its button sends a new link. The list joins only each company's latest unused token, so a company is never listed twice. The count reaches the frontend through `hooks/usePendingCompanies`: the sidebar's companies badge, the home status line and the companies page's pending-tab count all read it, so they agree; the status line links to `/admin/companies?view=pending` (the registration email's address), and approve, reject and delete reload it. Both badge stores are `hooks/sharedStore.ts` (`createSharedStore`: one request per mount wave, newest reload wins); AuthContext resets each on logout.

### UI primitives — always import, never redefine locally

`components/ui/` holds ~35 primitives (dialogs, empty/error states, search input, skeletons, toasts, …) — **check there before writing any new primitive**; if something close exists, extend it instead. The most rule-laden ones:

- **`<Button variant="primary|secondary|quiet|outline|link|confirmed|destructive" size="sm|md|lg|control|control-sm|icon">`** — never write button classes inline. New code uses the role variants and the control heights (`control` 46px, `control-sm` 40px). `ghost` (→ `secondary`), `danger`/`ghost-danger` (→ `destructive`), `ghost-dim` and `success` are legacy: they keep their own raw-colour strings until their last site caller moves, so public pages render the same. `ConfirmDialog` takes `variant="destructive"`. `inactive`: focusable, unavailable, no hover or press; pending wins.
- **`<Icon name size? label?>`** (`components/ui/Icon`) — the one icon family (lucide plus our WhatsApp/LinkedIn marks), 1.5 stroke, by role name from `registry.ts`; glyphs that show direction flip in RTL. Without `label` it is decoration. Never draw an `<svg>` elsewhere; the animated confirmation check is `Icon/CheckDraw`.
- **`<Tooltip label align? side?>`** (`components/ui/Tooltip`) — the label of an icon-only control, never a native `title` (keyboard and touch never see one): shown on hover, keyboard focus, press, and focus on a touch screen (`touchFocus={false}`: only while pressed, where a tapped tip would be left over the content, as in the CV reader's bars). Decoration (`aria-hidden`): the control carries the same words as its name and the classes `group relative`. `side="end"` opens it beside the control (the job page's icon rail).
- **`<Skeleton shape? className>`** — placeholders sized like the content (`bg-skeleton`, pulses only with motion allowed, `aria-hidden`); the surrounding region carries `role="status"`.
- **Semantic tokens and themes** — primitives paint with `action`, `on-action`, `action-disabled`, `on-action-disabled` (neutral in every theme: a disabled button must look disabled; a request in flight uses `<Button pending>`, not `disabled`), `fg`, `fg-muted`, `wash-hover` (hover), `wash-subtle` (a resting tint), `wash-selected`, the `surface*`, `line*`, `skeleton`, `focus` and `destructive` roles, and the role radii `radius-container` (dialogs, panels) and `radius-control` (buttons, inputs; both 2px in the admin theme) (`design/tokens.css`, defaults = the site look). `useThemeScope("admin")` (AppShell, every signed-in `/admin/*` route) puts `data-theme="admin"` on `<html>`, so every portal (dialogs, menus, toasts, the CV overlays) is inside the theme with no code of its own; stage hues exist only there. A nested `data-theme="paper"` (the CV sheet) remaps the same tokens to the light paper palette. A page's look changes by theme, never by a variant named after the page. `EmptyState`/`ErrorState` have a frameless `plain` variant; in the admin every load failure is `components/admin/patterns/LoadError` (a page or section: the retry under the sentence; `variant="inline"` inside a list, a column, a record or a dialog: a link beside it), with the admin's one retry label, `admin:retry` "נסו שוב", and the sentence "לא הצלחנו לטעון את …" (at most a short hint after it). After a retry that worked, focus goes to the reloaded region's visible heading, or its first control, never `<body>` (`loadErrorFocus.ts`; the region is the nearest dialog, section, aside, article or main, or a `data-load-region` around a part that reloads alone).
- **`<Eyebrow>`** — `text-[10px] font-semibold uppercase tracking-widest text-copper` — never write class string inline. `isDim` paints `text-eyebrow-dim`: copper on the site, grey in the admin theme.
- **`<Field>`** — `id` prop → explicit `htmlFor` mode (public/auth); omit → `<label>`-wrap mode (admin dialogs). Never define locally. It wires its single DOM control: `aria-describedby` → `<id>-error`/`<id>-hint`, `aria-invalid`, `aria-required`, and `data-field` (from `name`, `id` or the control's `name`).
- **Form errors** (a11y audit F1/F5, 2026-12): a field error is a `<FieldError>` (polite live region that stays mounted; never `role="alert"`, a submit raises several at once) linked from its control; a hand-built field uses `fieldErrorProps`/`fieldErrorId` from `components/ui/fieldA11y.ts`. A refused submit calls `focusFirstError(errors, order)` (finds `[data-field]`, then `#key`; `data-error-focus` marks a button control). A server refusal that names a field (409 email taken, a 422 `loc`, see `validationErrorFields`) goes under that field and focuses it; only failures that belong to no field are a form-level `role="alert"` (focused, `tabIndex={-1}`, so focus doesn't fall to `<body>`) or toast. A form with its own checks is `noValidate`: the browser's bubble is in its UI language and stops the submit before them. A step change the user asked for focuses the step's `h2` (`tabIndex={-1}`), and the apply wizard's title names the step.
- **`DropdownMenu`** (and so `RowMenu`, `ChoiceMenu`) is a non-modal Radix menu: a modal one set `aria-hidden` on `#root` while focusable controls stayed in it, axe `aria-hidden-focus` (serious). An outside press only closes it, as a modal menu's did (`useOutsidePressCloses`: stopped on `document` in the capture phase, a mouse on its press, a touch on its click so a scroll still works): a click beside a row menu once approved the company under it.
- **Admin list toolbars** (`components/admin/patterns/`): `SearchField` narrows a list, and is the person search dialog's field too, `ChoiceMenu` is one choice among a few (sort, stage, job; the trigger reads "label: current value" as its visible text and name, the menu is a radio group), `ToggleButton` is an on/off filter (`aria-pressed`). All 40px (`h-control-sm`) with the admin's quiet visible focus ring. A list's state (`?q=&sort=&...`) lives in the URL and is written with `replace`; the search field keeps what is typed and the URL follows after a pause. Don't use the public `SearchInput` in the admin. A row's reason for matching a search (`match`) is plain text from the API, never put in the URL.
- **`<PageHeader eyebrow subtitle? action?>`** — page headings on the site and the company and candidate pages. `action` = badges or primary CTAs. The admin uses `PageTitle`.
- **`<PageTitle title eyebrow? subtitle? actions? back? hairline?>`** (`components/admin/patterns`) — every admin page's visible title and h1, not-found and load-error states included (the job page's h1 stays `sr-only`: its visible title is the job switcher): Heebo black in `fg`, `wrap-anywhere` (a company's name stays `<CompanyName inheritWeight>`, copper, 5.0:1 on the page), `text-headline` on a phone and `text-display` from `wide:` (`TITLE_TYPE_CLS`). It carries `data-page-heading` (`focusOnArrival={false}` where the page focuses something else, as the MFA setup does). `hairline` where unruled content follows (the list pages, the MFA setup); tabs and ruled sections draw their own line. The job page's candidate name is a record title: it's an h2 (the job is the h1), in the same `TITLE_TYPE_CLS`, so a name reads the same there as on the person's own page. A person's or company's name, and a job's title, is `dir="auto"` (a Latin name kept its period at the wrong end) on an inline span inside the row or flex item, never on the row itself, so the row and a wrapped name's lines stay aligned to the start; `CompanyName` does it itself. A name in a narrow column also wraps anywhere (`min-w-0` on its flex item).
- **`<HistoryList history>`** (`components/admin/patterns`) — a record's history, on the person page and behind the job page's "היסטוריית פעולות": a quiet dot, the job when the record spans several, what happened, the date. A status move is its two stage words in their hues with an arrow, never badges, and one `sr-only` sentence; other events are impersonal sentences keyed in `historyUtils` (`admin:history.*`). `hooks/useCursorHistory` pages it 50 at a time and keeps what is listed when a later page fails.
- **`<CompanyName name surface? inheritWeight?>`** — `text-copper font-medium` (`inheritWeight`: a heading's weight instead); `surface="raised"` paints `copper-light`, for a name on a raised surface or a row that takes the hover wash (the job switcher: copper read 3.96 there; the home ledger rows). Never plain text. Email templates: `_company(name)` helper.
- **`<ResumeButton>`** from `ResumeViewer`: opens a CV (portals to `document.body`). Wide: `ResumeViewer` (the browser's PDF viewer, for find and text selection). Admin phones and touch devices (`usesPhoneReader`: below `wide:`, or iOS, Android, `pointer: coarse` at any width): `CvReader`, the desk's pdf.js sheet full screen, via `CvButton` or the job sheet, since Android and iOS draw no PDF in an iframe. The choice is made when the reader opens and kept while it is open (a phone turned sideways passes 900px). Download only on open. iOS downloads through `navigator.share()` (Safari ignores `download` on blob URLs), so there is no new-tab original there.
- **`<StatusBadge label colorCls>`** — color maps stay in the calling component
- **`inputCls`, `textareaCls`, `selectCls`** from `@/styles/forms` — never copy inline
- **`formatDate` / `formatDateLong`** from `@/utils/formatDate` — never define locally
- **`EMAIL_RE`, `MOBILE_RE`** (strict Israeli 05XXXXXXXX), **`COMPANY_ID_RE`** from `@/utils/validators`

### Component co-location

ESLint 600-line hard limit. Extract to `pages/<section>/components/`. Parent owns all state/fetching/handlers. Non-React helpers → sibling `*Utils.ts` (never exported from component files — `react-refresh/only-export-components` errors). Cross-page components → `components/ui/` or `components/admin/`.

## Routing and shells

Routes live in `App.tsx`. Guards (`components/guards/`, always import from there):
`/admin/*` → `AdminRoute`, `/company/*` → `CompanyRoute`, `/candidate/*` →
`CandidateRoute`, `/dashboard` → `ProtectedRoute` (role-aware); everything else is public. An unknown
`/admin/*` address renders `AdminNotFoundPage` inside the admin shell (the `/admin/*`
route), never the public 404.

| Condition | Shell |
|---|---|
| `/`, auth pages (`/login`, `/register`, …), `/admin/mfa-setup` | Bare |
| Authenticated (any role) | Header + Sidebar + `bg-page` (painted with the `chrome*` tokens: the site's near-black bar, the admin's text and hairlines; in the admin, log out sits in the nav's foot and the bar has no email or role) |
| Unauthenticated (public) | `PublicShell` (`PublicHeader`, `PublicFooter`; LEGACY until the public redesign) + `bg-page` |

Removed admin routes (`/admin/jobs`, `/admin/review`, `/admin/applications`) redirect to their new home through `pages/admin/legacyRoutes.ts`, one list read by `App.tsx` and its tests; when you remove an admin route, add it there so old bookmarks and emails don't 404. The old application record, `/admin/applications/:id`, needs a fetch to learn its job, so `ApplicationRecordRoute` redirects it instead (job skeleton while loading, `AdminNotFoundPage` for an unknown id, history replaced).

The shell's `<main>` (the pane every plain page scrolls in) is `relative`, the containing block of anything absolute inside it: an `sr-only` heading or live region with no positioned ancestor was placed against the viewport and, below the fold, stretched the document so the whole shell scrolled. It has no z-index, so it is no stacking context; what overlaps it brings its own (the sidebar z-30 from md up; below md the drawer and its scrim z-40, above the page's own fixed bars at z-30 such as the job page's Verdict bar; dialogs z-40/50; toasts z-60).

`/admin/mfa-setup` is bare so no nav can leave the one-time recovery codes behind; it also
holds Back until they're saved (`BrowserRouter` has no `useBlocker`). `/jobs/*` always
renders the public shell regardless of auth state.

## Non-obvious invariants

- **Services** (`services/`): one file per backend domain, all on the shared `axios`
  instance in `api.ts` (JWT bearer header + token storage via `@/utils/token`). Add new
  endpoints to the matching domain file, not a new ad-hoc client.
- **Types** (`types/`): mirror backend schemas, split by domain. `enums.ts` holds
  const-object mirrors of `rs_shared/enums.py`: plain objects, not TS `enum`, since
  `erasableSyntaxOnly` forbids enum runtime code.
- **Toast context split**: `ToastContext.tsx` owns state/timers and renders the provider;
  `toastContext.ts` holds `createContext` + types, so `useToast` imports the context
  without the provider component (keeps `react-refresh/only-export-components` happy).
- **AuthContext**: resolves initial state synchronously from `localStorage`, then
  verifies via `/api/auth/me` (see `auth.md`).
- **`lazyWithRetry`**: drop-in `React.lazy` that recovers from stale-chunk errors after a
  deploy invalidates hashed filenames. Use it for all route-level lazy imports. Its
  `preload()` shares the fetch with the render, and a mount that finds the module loaded
  renders it without suspending (no route skeleton); a failed preload is forgotten, so
  the render fetches again. Preload through the same route object the router renders
  (e.g. `AdminJobRoute` in `preloadJobPage.ts`), not a bare `import()`.
- **`useInfiniteList`** pairs with the backend's `CursorPage[T]` keyset-pagination
  envelope; use both ends together. A list that should come back where it was left opts in with
  `useKeptInfiniteList(scope, …)` (`hooks/useListPlace.ts`; the candidates list today): its
  loaded rows, cursor and `<main>` offset are kept in memory per history entry (`location.key`)
  and restored only on a POP to that entry at the same address, with no request, the offset set
  before the first paint. A PUSH (a nav link) or a filter (a REPLACE) starts at page 1. A list
  left before page 1 settled (loading, failed, or refetching for a new filter) keeps no place,
  since seeding that would show a finished list that never fetches. Memory, not sessionStorage,
  so people's details stay out of storage (a reload starts over); `resetListPlaces()` runs on
  logout and after every erase (`erasePerson`, the search dialog's and the list's, and the person
  page's own). A reset also bumps a generation: a list on screen during it (the search dialog's
  erase over the list) keeps no place when it leaves, unless it has loaded page 1 since (taken as
  of the request's start) or applied the change itself (`markCurrent`, after the row menu's erase
  updates the row; it re-arms only when that erase's reset is the one reset since, so a row an
  earlier dialog erase left on screen still blocks the place). Restored rows are as they were
  when the list was left, like the browser's back-forward cache: a change made elsewhere (a stage
  move, another admin) shows on the next fresh visit; only an erase or a logout resets them. The
  person page's "חזרה למועמדים" goes Back in history when the page was opened from the list
  (`listSearch` in its state), so it restores too.
- **`passwordComplexity.ts`** mirrors the backend password rule and returns an i18n key
  for the first failing rule; change both sides together.

## Error Handling

Never surface raw backend `detail` strings — may be English. Map to Hebrew `t()` keys:
- `429` → `errors.tooManyAttempts`
- `409` → `errors.emailExists` / `errors.alreadyApplied`
- `404` → `errors.notFound` / `errors.unavailable`
- `403` → `errors.accountInactive`
- default → generic Hebrew error key

## Translations

All strings in `frontend/src/locales/he/<namespace>.json` (namespace = filename: about, admin, auth, candidate, common, company, cookies, dashboard, landing, legal, nav, publicJobs, resume, seo, ui).

- Always pass namespace: `useTranslation('admin')` + `t("admin:key")`
- Multiple namespaces: `useTranslation(['admin', 'common'])` + explicit prefix at every call site
- Never call `useTranslation()` without a namespace argument
- Write production-quality Hebrew — warm, direct phrasing. Not literal translations.

## Linting Pitfalls

- `ruff format` must pass separately from `ruff check` — run `uv run ruff format .` to fix
- `no-unused-expressions` — use `if/else` not ternary side-effects
- `react-hooks/set-state-in-effect` — use lazy `useState` initializer, not sync `setState` in `useEffect`
- `max-lines` — 600-line hard limit; extract to co-located components
- `no-magic-numbers` — extract to named constant (HTTP codes and 0/1/2/3 pre-allowed)
- `react-refresh/only-export-components` — utility exports → sibling `*Utils.ts`
