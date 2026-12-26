/**
 * Layer guards (design system). The layers, top to bottom:
 *   1 tokens      src/design/                       may import motion/react only
 *   2 primitives  src/components/ui/                design/, @radix-ui/*, lucide-react (Icon/ only)
 *   3 patterns    src/components/admin/{patterns,status,shell}/
 *   4 features    src/pages/admin/<feature>/        services only from use*.ts hooks
 *
 * Flat config does not merge rule options: for a file, the last matching block's
 * `no-restricted-imports` (and `no-restricted-syntax`) wins outright. So every block is
 * built whole from the ban lists below, and `restricted()` always carries the
 * long-standing `@/types/api` ban.
 *
 * Rollout: each class/markup guard is an error everywhere except the files in LEGACY, which
 * get the same guard as a warning (the debt stays visible). Each later PR deletes the files
 * it fixes from LEGACY; when it is empty, the warning block goes.
 */

const TYPES_API = {
  name: "@/types/api",
  message:
    "Import from the domain-specific type file instead (@/types/enums, @/types/auth, @/types/jobs, @/types/candidates, @/types/companies, @/types/invites, or @/types/health).",
};
const LUCIDE = { name: "lucide-react", message: "Use <Icon name> from @/components/ui/Icon." };
const ADMIN_MOTION = {
  name: "@/components/admin/workspace/adminMotion",
  message: "Moved: import from @/design/motion.",
};
const RADIX = { group: ["@radix-ui/*"], message: "Use the primitive in @/components/ui." };
const upward = (what) => ({
  group: [`@/${what}`, `@/${what}/*`],
  message: `A primitive (components/ui) must not import ${what}: pass it in from the caller.`,
});
const PATTERN_UP = (what) => ({
  group: [`@/${what}`, `@/${what}/*`],
  message: `Admin patterns must not import ${what}.`,
});
const SERVICES_IN_PAGES = {
  group: ["@/services", "@/services/*"],
  message: "A feature's components don't fetch: call services from its use*.ts hooks.",
};

/** `no-restricted-imports` options, always with the `@/types/api` ban. */
export function restricted({ paths = [], patterns = [] } = {}, severity = "error") {
  return [severity, { paths: [TYPES_API, ...paths], patterns }];
}

const TS = "**/*.{ts,tsx}";
const TESTS = ["src/**/__tests__/**", "src/**/*.test.{ts,tsx}", "src/test/**"];
const UI = "src/components/ui/**/*.{ts,tsx}";
const ICON = "src/components/ui/Icon/**/*.{ts,tsx}";
const PATTERNS = "src/components/admin/{patterns,status,shell}/**/*.{ts,tsx}";
const ADMIN_PAGES_TSX = "src/pages/admin/**/*.tsx";
/** Primitives that still reach upward; they move in their own PRs. */
const UI_UPWARD_LEGACY = ["src/components/ui/ResumeViewer.tsx", "src/components/ui/SessionsSection.tsx"];

/**
 * Admin page components that still call services directly (the rest fetch through use*.ts).
 * Each feature PR moves its files out of this list.
 */
export const LEGACY_SERVICES = [
  "src/pages/admin/AdminApplicationsPage.tsx",
  "src/pages/admin/AdminCandidatesPage.tsx",
  "src/pages/admin/AdminCompaniesPage.tsx",
  "src/pages/admin/MfaSetupPage.tsx",
  "src/pages/admin/components/ApplicationActivityPanel.tsx",
  "src/pages/admin/components/ApplicationNotesDialog.tsx",
  "src/pages/admin/components/ApplicationRecordHeader.tsx",
  "src/pages/admin/components/ApplicationRecordPane.tsx",
  "src/pages/admin/components/CandidateActivityPanel.tsx",
  "src/pages/admin/components/CandidateApplicationsPanel.tsx",
  "src/pages/admin/components/CandidateRecordPane.tsx",
  "src/pages/admin/components/CompanyActiveTab.tsx",
  "src/pages/admin/components/CompanyDetailDialog.tsx",
  "src/pages/admin/components/CompanyInvitesTab.tsx",
  "src/pages/admin/components/CompanyJobsPanel.tsx",
  "src/pages/admin/components/CompanyPendingTab.tsx",
  "src/pages/admin/components/CompanyRecordPane.tsx",
  "src/pages/admin/components/CreateCompanyDialog.tsx",
  "src/pages/admin/components/EditCompanyDialog.tsx",
  "src/pages/admin/components/InviteFormDialog.tsx",
  "src/pages/admin/components/JobCreateDialog.tsx",
  "src/pages/admin/components/JobDialog.tsx",
  "src/pages/admin/components/JobEditForm.tsx",
  "src/pages/admin/components/MfaRecoveryCard.tsx",
  "src/pages/admin/job/components/ContactCompanyDialog.tsx",
  "src/pages/admin/job/components/JobDialogs.tsx",
  "src/pages/admin/job/components/OtherApplications.tsx",
  "src/pages/admin/job/components/PendingApproval.tsx",
];

/**
 * Files that still break a class or markup guard below (raw colours, px type sizes, old
 * surface names, hex, physical sides, svg, title=). Each later PR deletes the files it fixes.
 */
export const LEGACY = [
  "src/components/admin/ActiveFilterChip.tsx",
  "src/components/admin/ActivityTimeline.tsx",
  "src/components/admin/FilterPanelShell.tsx",
  "src/components/admin/FunnelIcon.tsx",
  "src/components/admin/MobileEntityCard.tsx",
  "src/components/admin/MobileListSkeleton.tsx",
  "src/components/admin/RailRow.tsx",
  "src/components/admin/RailToggleIcon.tsx",
  "src/components/admin/SearchableMultiSelect.tsx",
  "src/components/admin/SortControl.tsx",
  "src/components/admin/SortableColumnHeader.tsx",
  "src/components/admin/StatusSegmentedControl.tsx",
  "src/components/admin/workspace/StagePipeline.tsx",
  "src/components/ui/CheckboxField.tsx",
  "src/components/ui/CookieConsent.tsx",
  "src/components/ui/Dialog.tsx",
  "src/components/ui/DropdownMenu.tsx",
  "src/components/ui/EmptyState.tsx",
  "src/components/ui/ErrorState.tsx",
  "src/components/ui/Eyebrow.tsx",
  "src/components/ui/FeaturedRibbon.tsx",
  "src/components/ui/Field.tsx",
  "src/components/ui/FilterPill.tsx",
  "src/components/ui/InfiniteScrollFooter.tsx",
  "src/components/ui/JobRequirementsInput.tsx",
  "src/components/ui/JobTagsInput.tsx",
  "src/components/ui/KebabButton.tsx",
  "src/components/ui/LegalProse.tsx",
  "src/components/ui/NoResults.tsx",
  "src/components/ui/PageHeader.tsx",
  "src/components/ui/RangeSlider.tsx",
  "src/components/ui/ResumeViewer.tsx",
  "src/components/ui/RouteErrorBoundary.tsx",
  "src/components/ui/SalaryRangeField.tsx",
  "src/components/ui/SearchInput.tsx",
  "src/components/ui/SessionsSection.tsx",
  "src/components/ui/SettingsCard.tsx",
  "src/components/ui/SignatureCanvas.tsx",
  "src/components/ui/TableSkeleton.tsx",
  "src/components/ui/Toaster.tsx",
  "src/components/ui/interaction.ts",
  "src/pages/admin/AdminApplicationsPage.tsx",
  "src/pages/admin/AdminCandidatesPage.tsx",
  "src/pages/admin/AdminCompaniesPage.tsx",
  "src/pages/admin/MfaSetupPage.tsx",
  "src/pages/admin/components/AdminIcons.tsx",
  "src/pages/admin/components/ApplicationActivityPanel.tsx",
  "src/pages/admin/components/ApplicationAnswerFields.tsx",
  "src/pages/admin/components/ApplicationNotesDialog.tsx",
  "src/pages/admin/components/ApplicationRecordHeader.tsx",
  "src/pages/admin/components/ApplicationRecordPane.tsx",
  "src/pages/admin/components/ApplicationRelationsPanel.tsx",
  "src/pages/admin/components/ApplicationsRailList.tsx",
  "src/pages/admin/components/ApplicationsTable.tsx",
  "src/pages/admin/components/CandidateActivityPanel.tsx",
  "src/pages/admin/components/CandidateApplicationsPanel.tsx",
  "src/pages/admin/components/CandidateContactInfo.tsx",
  "src/pages/admin/components/CandidateRecordPane.tsx",
  "src/pages/admin/components/CandidatesFilterPanel.tsx",
  "src/pages/admin/components/CandidatesRailList.tsx",
  "src/pages/admin/components/CandidatesTable.tsx",
  "src/pages/admin/components/ClosedApplicationsSection.tsx",
  "src/pages/admin/components/CompanyActiveTab.tsx",
  "src/pages/admin/components/CompanyDetailDialog.tsx",
  "src/pages/admin/components/CompanyInvitesTab.tsx",
  "src/pages/admin/components/CompanyJobsPanel.tsx",
  "src/pages/admin/components/CompanyPendingTab.tsx",
  "src/pages/admin/components/CompanyRecordPane.tsx",
  "src/pages/admin/components/InviteFormDialog.tsx",
  "src/pages/admin/components/JobCreateDialog.tsx",
  "src/pages/admin/components/JobDialog.tsx",
  "src/pages/admin/components/JobEditForm.tsx",
  "src/pages/admin/components/JobFormHelpers.tsx",
  "src/pages/admin/components/MfaRecoveryCard.tsx",
  "src/pages/admin/components/RecoveryCodesList.tsx",
  "src/pages/admin/components/StatusChangeBadges.tsx",
  "src/pages/admin/home/components/HomeHeading.tsx",
  "src/pages/admin/home/components/JobLedger.tsx",
  "src/pages/admin/home/components/JobLedgerRow.tsx",
  "src/pages/admin/job/components/Verdict.tsx",
];

// ── Class and markup guards ────────────────────────────────────────────────

/** A guard over string and template-literal text: both carry class names. */
function onText(re, message) {
  return [
    { selector: `Literal[value=${re}]`, message },
    { selector: `TemplateElement[value.raw=${re}]`, message },
  ];
}

const G = {
  rawWhite: onText(
    String.raw`/\b(text|bg|border|ring|divide|outline|fill|stroke|placeholder)-(white|black)\/\d+/`,
    "Paint with a semantic token (text-fg, text-fg-muted, bg-wash-*, border-line, …), not white/NN or black/NN.",
  ),
  pxType: onText(String.raw`/\btext-\[\d+(\.\d+)?px\]/`, "Use the type scale (text-meta, text-small, text-body, text-lead, text-title, text-headline, text-display)."),
  surface: onText(
    String.raw`/\b(bg|border|text)-(card|card-raised|well|page|void|section|admin-[a-z]+|paper[a-z0-9-]*)\b/`,
    "Use a surface token (bg-surface, bg-surface-panel, bg-surface-row, bg-surface-raised, …); raw surfaces belong to design/.",
  ),
  hex: onText(String.raw`/#[0-9a-fA-F]{3,8}\b/`, "No hex in components: add or use a token in design/."),
  physical: onText(
    String.raw`/\b(ml|mr|pl|pr|right|rounded-[lr]|border-[lr]|scroll-m[lr]|scroll-p[lr])-|\bleft-(?!1\/2)|\b(rounded|border)-[lr]\b|\btext-(left|right)\b/`,
    "Use logical sides (ms/me, ps/pe, start/end, text-start/end, border-s/e, rounded-s/e) so RTL holds; left-1/2 centring is fine.",
  ),
  stage: onText(
    String.raw`/[a-z]-stage-(new|contact|review|sent)\b/`,
    "Stage hues come from workspaceStages.ts (or components/admin/status), not from a component.",
  ),
  svg: [{ selector: 'JSXOpeningElement[name.name="svg"]', message: "Use <Icon name>; glyphs live in components/ui/Icon." }],
  title: [
    {
      // (An iframe's title is its accessible name, not a tooltip.)
      selector: 'JSXOpeningElement[name.name=/^(?!iframe$)[a-z]/] > JSXAttribute[name.name="title"]',
      message: "A native title is not a tooltip (no keyboard, no touch, late): use the Tooltip primitive.",
    },
  ],
};
const ALL = Object.keys(G);
const syntax = (keys, severity = "error") => [severity, ...keys.flatMap((k) => G[k])];
const without = (...drop) => ALL.filter((k) => !drop.includes(k));

const SCOPED = ["src/pages/admin/**/*.{ts,tsx}", "src/components/admin/**/*.{ts,tsx}", UI];
/** Where stage hues may be named: the one stage map and the status patterns. */
const STAGE_OK = ["src/components/admin/workspace/workspaceStages.ts", "src/components/admin/status/**/*.{ts,tsx}"];

// ── Interaction feedback (design/interactive.ts) ───────────────────────────

const FEEDBACK = /^(interactive|pressGive|interactiveRow|interactiveOverlay|buttonClass)$/;

/** A DOM element with onClick must take its feedback from a preset (`interactive.*`, `buttonClass`, …). */
const interactiveOnClick = {
  meta: {
    type: "suggestion",
    docs: { description: "Clickable DOM elements take their hover and press feedback from design/interactive.ts." },
    messages: {
      missing:
        "A clickable <{{tag}}> needs its feedback from a preset: className with interactive.* (or buttonClass), or use a primitive.",
    },
    schema: [],
  },
  create(context) {
    /** Does this className expression name a feedback preset anywhere inside it? */
    function namesPreset(node) {
      let found = false;
      (function walk(n) {
        if (!n || found || typeof n.type !== "string") return;
        if (n.type === "Identifier" && FEEDBACK.test(n.name)) {
          found = true;
          return;
        }
        for (const key of Object.keys(n)) {
          if (key === "parent") continue;
          const v = n[key];
          if (Array.isArray(v)) v.forEach(walk);
          else if (v && typeof v.type === "string") walk(v);
        }
      })(node);
      return found;
    }
    return {
      JSXOpeningElement(node) {
        if (node.name.type !== "JSXIdentifier" || !/^[a-z]/.test(node.name.name)) return;
        const attrs = node.attributes.filter((a) => a.type === "JSXAttribute");
        if (!attrs.some((a) => a.name.name === "onClick")) return;
        const cls = attrs.find((a) => a.name.name === "className");
        if (cls && cls.value && namesPreset(cls.value)) return;
        context.report({ node, messageId: "missing", data: { tag: node.name.name } });
      },
    };
  },
};

/**
 * Colour names DS-1 removed. Tailwind emits nothing for a utility with no token behind it
 * and says nothing, so `hover:bg-ink/14` silently lost its hover; this makes it an error.
 */
const REMOVED_TOKEN =
  /(?:^|[\s:"'`])(?:text|bg|border|ring|divide|outline|fill|stroke|placeholder|decoration|caret|accent|from|via|to|shadow)-(ink(?:-[23])?|canvas|subtle|line-2|surface-dark)(?![\w-])|\bxwide:/;

const noRemovedToken = {
  meta: {
    type: "problem",
    docs: { description: "No utilities on colour tokens or breakpoints that no longer exist." },
    messages: { removed: "`{{name}}` no longer exists, so Tailwind emits nothing for it. Use a semantic token (text-fg, bg-surface, …)." },
    schema: [],
  },
  create(context) {
    function check(node, text) {
      const m = REMOVED_TOKEN.exec(text);
      if (m) context.report({ node, messageId: "removed", data: { name: m[1] ?? "xwide" } });
    }
    return {
      Literal(node) {
        if (typeof node.value === "string") check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.raw);
      },
    };
  },
};

export const layersPlugin = {
  rules: { "interactive-onclick": interactiveOnClick, "no-removed-token": noRemovedToken },
};

// ── The config blocks ──────────────────────────────────────────────────────

export const layerConfigs = [
  // Every file: lucide and Radix only through the primitives; adminMotion has moved.
  {
    files: [`src/${TS}`],
    rules: { "no-restricted-imports": restricted({ paths: [LUCIDE, ADMIN_MOTION], patterns: [RADIX] }) },
  },
  // The composition root mounts Radix's DirectionProvider (the app is RTL).
  {
    files: ["src/main.tsx"],
    rules: { "no-restricted-imports": restricted({ paths: [LUCIDE, ADMIN_MOTION] }) },
  },
  // Primitives: may use Radix, never reach up into admin, layout, pages or services.
  {
    files: [UI],
    ignores: [ICON, ...UI_UPWARD_LEGACY, ...TESTS],
    rules: {
      "no-restricted-imports": restricted({
        paths: [LUCIDE, ADMIN_MOTION],
        patterns: ["components/admin", "components/layout", "pages", "services"].map(upward),
      }),
    },
  },
  // Icon/ is the one place lucide is imported.
  {
    files: [ICON],
    ignores: TESTS,
    rules: {
      "no-restricted-imports": restricted({
        paths: [ADMIN_MOTION],
        patterns: ["components/admin", "components/layout", "pages", "services"].map(upward),
      }),
    },
  },
  // Admin patterns: no pages, no services, no Radix or lucide.
  {
    files: [PATTERNS],
    ignores: TESTS,
    rules: {
      "no-restricted-imports": restricted({
        paths: [LUCIDE, ADMIN_MOTION],
        patterns: [RADIX, PATTERN_UP("pages"), PATTERN_UP("services")],
      }),
    },
  },
  // Admin feature components don't fetch; their use*.ts hooks do.
  {
    files: [ADMIN_PAGES_TSX],
    ignores: [...LEGACY_SERVICES, ...TESTS],
    rules: {
      "no-restricted-imports": restricted({ paths: [LUCIDE, ADMIN_MOTION], patterns: [RADIX, SERVICES_IN_PAGES] }),
    },
  },
  // …except the legacy ones, as a warning (a second rule name, so the error-level bans above still hold).
  ...(LEGACY_SERVICES.length
    ? [
        {
          files: LEGACY_SERVICES,
          rules: { "@typescript-eslint/no-restricted-imports": ["warn", { patterns: [SERVICES_IN_PAGES] }] },
        },
      ]
    : []),

  // Class and markup guards in the admin and the primitives.
  { files: SCOPED, ignores: [...LEGACY, ...STAGE_OK, ICON, ...TESTS], rules: { "no-restricted-syntax": syntax(ALL) } },
  { files: STAGE_OK, ignores: [...LEGACY, ...TESTS], rules: { "no-restricted-syntax": syntax(without("stage")) } },
  { files: [ICON], ignores: [...LEGACY, ...TESTS], rules: { "no-restricted-syntax": syntax(without("svg")) } },
  ...(LEGACY.length ? [{ files: LEGACY, rules: { "no-restricted-syntax": syntax(ALL, "warn") } }] : []),

  // Removed colour tokens and breakpoints, everywhere (an error: the class silently does nothing).
  { files: [`src/${TS}`], ignores: TESTS, plugins: { layers: layersPlugin }, rules: { "layers/no-removed-token": "error" } },

  // Clickable DOM elements in the admin take their feedback from a preset (a warning while the admin moves).
  {
    files: ["src/pages/admin/**/*.tsx", "src/components/admin/**/*.tsx", "src/components/layout/**/*.tsx"],
    ignores: TESTS,
    plugins: { layers: layersPlugin },
    rules: { "layers/interactive-onclick": "warn" },
  },
];
