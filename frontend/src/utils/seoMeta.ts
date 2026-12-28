/**
 * Title and description builders for job pages. The crawler prerender
 * (services/api/rs_api/api/seo/_meta.py) has the same logic in Python; both
 * read the templates from locales/he/seo.json and both are tested against
 * seoMeta.cases.json, so the two cannot drift.
 */
import seo from "@/locales/he/seo.json";

export const BRAND = "RS Recruiting";
const SUFFIX = ` | ${BRAND}`;
const TITLE_MAX = 60;
const DESC_MAX = 155;
const MIN_TITLE_KEEP = 15;
const MIN_SHORT_KEEP = 40;
const FALLBACK_SHORT_LEN = 90;
const MAX_TAGS = 2;
const MIN_TAG_LEN = 4;

const ELLIPSIS = "…";

const fill = (tpl: string, vars: Record<string, string>) =>
  tpl.replace(/\{\{(\w+)\}\}/g, (_, k: string) => vars[k] ?? "");

/** Collapse tabs, newlines and runs of spaces. */
export const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/**
 * One spelling per city at render time only ("בני-ברק " and "בני ברק" -> "בני ברק").
 * A hyphen with no space around it becomes a space; the stored value is untouched.
 */
export function normalizeCity(raw: string | null | undefined): string {
  return clean(raw).replace(/(?<=\S)[-־–](?=\S)/g, " ");
}

function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const sp = cut.lastIndexOf(" ");
  return (sp > max / 2 ? cut.slice(0, sp) : cut).replace(/[\s,.:;-]+$/, "") + ELLIPSIS;
}

export function withBrand(title: string): string {
  const t = clean(title);
  return t.includes(BRAND) ? t : `${t}${SUFFIX}`;
}

/** "דרושים {title} ב{city} | RS Recruiting", cut down to about 60 characters. */
export function jobTitleTag(title: string, location: string | null | undefined): string {
  const t = clean(title);
  let city = normalizeCity(location);
  const plain = fill(seo.job.title, { title: t });
  if (!city) {
    return [plain + SUFFIX, plain].find((c) => c.length <= TITLE_MAX) ?? shorten(plain, TITLE_MAX);
  }
  // "ב" glues onto a Hebrew city; a Latin one needs "ב-".
  if (!/^[\u05D0-\u05EA]/.test(city)) city = `-${city}`;
  const full = fill(seo.job.titleCity, { title: t, city });
  if (full.length + SUFFIX.length <= TITLE_MAX) return full + SUFFIX;
  if (full.length <= TITLE_MAX) return full;
  // Keep the city (it is the keyword) and shorten the role name instead.
  const room = TITLE_MAX - (full.length - t.length);
  if (room >= MIN_TITLE_KEEP) {
    return fill(seo.job.titleCity, { title: shorten(t, room), city });
  }
  return shorten(plain, TITLE_MAX);
}

export interface JobMetaInput {
  short_description?: string | null;
  description?: string | null;
  location?: string | null;
  tags?: string[] | null;
  salary_min?: number | null;
  salary_max?: number | null;
}

const num = (n: number) => n.toLocaleString("en-US");

/** "{short}. {city} · שכר X–Y ₪ · {2 tags}. הגשה מהירה וליווי אישי." */
export function jobDescription(job: JobMetaInput): string {
  const city = normalizeCity(job.location);
  let short = clean(job.short_description);
  if (!short) short = shorten(clean(job.description), FALLBACK_SHORT_LEN);
  short = short.replace(/[.\s]+$/, "");

  const tags: string[] = [];
  for (const raw of job.tags ?? []) {
    const tag = clean(raw);
    if (tag.length < MIN_TAG_LEN || normalizeCity(tag) === city || tags.includes(tag)) continue;
    tags.push(tag);
    if (tags.length === MAX_TAGS) break;
  }
  const meta = [
    city,
    job.salary_min && job.salary_max
      ? fill(seo.job.salary, { min: num(job.salary_min), max: num(job.salary_max) })
      : "",
    tags.join(", "),
  ]
    .filter(Boolean)
    .join(" · ");

  const build = (s: string, cta: boolean) =>
    [meta ? `${s}. ${meta}.` : `${s}.`, cta ? seo.job.cta : ""].filter(Boolean).join(" ");

  for (const cta of [true, false]) {
    const out = build(short, cta);
    if (out.length <= DESC_MAX) return out;
  }
  const overhead = build("", false).length;
  const room = Math.max(DESC_MAX - overhead, MIN_SHORT_KEEP);
  return build(shorten(short, room), false);
}
