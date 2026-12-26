// @vitest-environment node
/**
 * The design-system layer guards (eslint.layers.js), run through ESLint itself on snippets
 * placed at real paths, so the flat-config file matching is what is tested.
 */
import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

import { LEGACY } from "../../eslint.layers.js";

import { resolve } from "node:path";


const FRONTEND = resolve(__dirname, "../..");
let eslint: ESLint;

beforeAll(() => {
  eslint = new ESLint({ cwd: FRONTEND });
});

/** The rule ids and severities ESLint reports for `code` as if it lived at `path`. */
async function lint(path: string, code: string): Promise<{ rule: string | null; severity: number }[]> {
  const [result] = await eslint.lintText(code, { filePath: resolve(FRONTEND, path) });
  return result.messages.map((m) => ({ rule: m.ruleId, severity: m.severity }));
}

const errors = async (path: string, code: string) => (await lint(path, code)).filter((m) => m.severity === 2);
const ruleErrors = async (path: string, code: string, rule: string) => (await errors(path, code)).filter((m) => m.rule === rule);

const FEATURE = "src/pages/admin/job/components/__Probe.tsx";
const FEATURE_HOOK = "src/pages/admin/job/__useProbe.ts";
const PRIMITIVE = "src/components/ui/__Probe.tsx";
const ICON_DIR = "src/components/ui/Icon/__Probe.tsx";
const PATTERN = "src/components/admin/patterns/__Probe.tsx";
const SITE = "src/pages/public/__Probe.tsx";

const imp = (from: string) => `import x from "${from}";\nexport const y = x;\n`;
const cls = (c: string) => `export const C = () => <div className="${c}" />;\n`;

describe("import layers", () => {
  it("lucide only inside Icon/", async () => {
    expect(await ruleErrors(FEATURE, imp("lucide-react"), "no-restricted-imports")).toHaveLength(1);
    expect(await ruleErrors(PRIMITIVE, imp("lucide-react"), "no-restricted-imports")).toHaveLength(1);
    expect(await ruleErrors(SITE, imp("lucide-react"), "no-restricted-imports")).toHaveLength(1);
    expect(await ruleErrors(ICON_DIR, imp("lucide-react"), "no-restricted-imports")).toHaveLength(0);
  });

  it("Radix only inside the primitives", async () => {
    expect(await ruleErrors(FEATURE, imp("@radix-ui/react-dialog"), "no-restricted-imports")).toHaveLength(1);
    expect(await ruleErrors(PATTERN, imp("@radix-ui/react-dialog"), "no-restricted-imports")).toHaveLength(1);
    expect(await ruleErrors(PRIMITIVE, imp("@radix-ui/react-dialog"), "no-restricted-imports")).toHaveLength(0);
  });

  it("a primitive never reaches up into admin, layout, pages or services", async () => {
    for (const from of ["@/components/admin/workspace/jobCounts", "@/components/layout/Header", "@/pages/admin/job/announce", "@/services/api"]) {
      expect(await ruleErrors(PRIMITIVE, imp(from), "no-restricted-imports")).toHaveLength(1);
    }
    expect(await ruleErrors(PRIMITIVE, imp("@/design/motion"), "no-restricted-imports")).toHaveLength(0);
  });

  it("admin patterns import neither pages nor services", async () => {
    expect(await ruleErrors(PATTERN, imp("@/pages/admin/job/announce"), "no-restricted-imports")).toHaveLength(1);
    expect(await ruleErrors(PATTERN, imp("@/services/adminJobs"), "no-restricted-imports")).toHaveLength(1);
  });

  it("an admin feature's components fetch through its use*.ts hooks", async () => {
    expect(await ruleErrors(FEATURE, imp("@/services/adminJobs"), "no-restricted-imports")).toHaveLength(1);
    expect(await ruleErrors(FEATURE_HOOK, imp("@/services/adminJobs"), "no-restricted-imports")).toHaveLength(0);
  });

  it("adminMotion has moved, everywhere", async () => {
    expect(await ruleErrors(SITE, imp("@/components/admin/workspace/adminMotion"), "no-restricted-imports")).toHaveLength(1);
  });

  it("every layer block keeps the @/types/api ban (flat config replaces the options)", async () => {
    for (const path of [SITE, PRIMITIVE, ICON_DIR, PATTERN, FEATURE]) {
      expect(await ruleErrors(path, imp("@/types/api"), "no-restricted-imports")).toHaveLength(1);
    }
  });
});

describe("class and markup guards", () => {
  it.each([
    ["white/NN", cls("text-white/60")],
    ["black/NN", cls("bg-black/40")],
    ["px type", cls("text-[15px]")],
    ["raw surface", cls("bg-card")],
    ["admin raw colour", cls("text-admin-muted")],
    ["paper raw colour", cls("bg-paper")],
    ["hex", cls("bg-[#123456]")],
    ["physical side", cls("ml-2")],
    ["physical align", cls("text-right")],
    ["stage hue", cls("text-stage-new-text")],
    ["svg", "export const C = () => <svg viewBox='0 0 24 24' />;\n"],
    ["title on a DOM element", 'export const C = () => <button title="x" />;\n'],
    ["a template literal", "const on = true;\nexport const C = () => <div className={`p-2 ${on ? 'a' : 'b'} text-white/50`} />;\n"],
  ])("%s is an error in an admin feature", async (_name, code) => {
    expect(await ruleErrors(FEATURE, code, "no-restricted-syntax")).not.toHaveLength(0);
  });

  it.each([
    ["semantic colour", cls("text-fg-muted bg-surface-row border-line")],
    ["type scale", cls("text-body")],
    ["logical sides", cls("ms-2 pe-3 text-start border-s")],
    ["centring", cls("left-1/2 -translate-x-1/2")],
    ["an iframe's accessible name", 'export const C = () => <iframe title="CV" />;\n'],
    ["a component's title prop", 'const Dialog = (p: { title: string }) => <p>{p.title}</p>;\nexport const C = () => <Dialog title="x" />;\n'],
  ])("%s is fine", async (_name, code) => {
    expect(await ruleErrors(FEATURE, code, "no-restricted-syntax")).toHaveLength(0);
  });

  it("stage hues are named in the stage map only", async () => {
    const code = 'export const H = "text-stage-new-text bg-stage-new";\n';
    expect(await ruleErrors("src/components/admin/workspace/workspaceStages.ts", code, "no-restricted-syntax")).toHaveLength(0);
    expect(await ruleErrors("src/components/admin/workspace/__probe.ts", code, "no-restricted-syntax")).toHaveLength(1);
  });

  it("svg is drawn in Icon/ only", async () => {
    const code = "export const C = () => <svg viewBox='0 0 24 24' />;\n";
    expect(await ruleErrors(ICON_DIR, code, "no-restricted-syntax")).toHaveLength(0);
    expect(await ruleErrors(PRIMITIVE, code, "no-restricted-syntax")).toHaveLength(1);
  });

  it("does not police the public site yet", async () => {
    expect(await ruleErrors(SITE, cls("text-white/60 text-[15px]"), "no-restricted-syntax")).toHaveLength(0);
  });

  it("a LEGACY file gets a warning, not an error", async () => {
    expect(LEGACY.length).toBeGreaterThan(0);
    const messages = await lint(LEGACY[0], cls("text-white/60"));
    const guard = messages.filter((m) => m.rule === "no-restricted-syntax");
    expect(guard).not.toHaveLength(0);
    expect(guard.every((m) => m.severity === 1)).toBe(true);
  });
});

describe("interaction feedback", () => {
  it("warns on a clickable DOM element with no preset", async () => {
    const bare = "export const C = () => <div onClick={() => {}} />;\n";
    const preset =
      'import { interactive } from "@/design/interactive";\nexport const C = () => <div className={`p-2 ${interactive.row}`} onClick={() => {}} />;\n';
    const warn = (await lint(FEATURE, bare)).filter((m) => m.rule === "layers/interactive-onclick");
    expect(warn).toEqual([{ rule: "layers/interactive-onclick", severity: 1 }]);
    expect((await lint(FEATURE, preset)).filter((m) => m.rule === "layers/interactive-onclick")).toHaveLength(0);
  });
});

describe("removed tokens", () => {
  it("is an error anywhere, LEGACY included, for a colour or breakpoint that no longer exists", async () => {
    for (const path of [FEATURE, SITE, LEGACY[0]]) {
      for (const c of ["text-ink", "hover:bg-ink/14", "bg-canvas", "border-line-2", "xwide:px-4"]) {
        expect(await ruleErrors(path, cls(c), "layers/no-removed-token"), `${path}: ${c}`).toHaveLength(1);
      }
    }
  });

  it("leaves live tokens and prose alone", async () => {
    for (const c of ["text-fg hover:bg-fg/14", "bg-surface", "border-line", "text-ink-muted-but-not", "No ink on the sheet"]) {
      expect(await ruleErrors(FEATURE, cls(c), "layers/no-removed-token"), c).toHaveLength(0);
    }
  });
});
