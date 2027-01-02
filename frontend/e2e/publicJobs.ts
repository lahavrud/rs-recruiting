import type { components } from "../src/types/generated";

type JobPublicRead = components["schemas"]["JobPublicRead"];

/**
 * Three published jobs from scripts/seed_mock_data.py, as GET /api/public/jobs returns them.
 * Typed against the generated API schema, so a contract change breaks `tsc`, not the mock.
 */
export const PUBLIC_JOBS: JobPublicRead[] = [
  {
    id: 11,
    title: "מנהל פעילות ניקיון",
    short_description: "ניהול 12 נכסים פעילים וצוות של 80+ עובדים בירושלים.",
    description: "ניהול ניקיון ב-12 נכסים וצוות של 80+ עובדים.",
    requirements: [
      {
        text: "5+ שנות ניסיון בניהול ניקיון",
      },
      {
        text: "שליטה בעברית ובערבית",
      },
      {
        text: "ניסיון ניהול צוותים גדולים",
      },
    ],
    tags: ["ניהול בכיר", "רכב צמוד"],
    is_featured: true,
    category: "nihul-veachzakat-mivnim",
    location: "ירושלים",
    salary_min: 16000,
    salary_max: 22000,
    created_at: "2026-12-01T09:00:00Z",
    my_application: null,
  },
  {
    id: 6,
    title: "מנהל מבצעי ביטחון",
    short_description: "ניהול אבטחת 8 מבנים מסחריים וצוות של 40 מאבטחים.",
    description: "ניהול אבטחת 8 מבנים מסחריים ו-40 מאבטחים.",
    requirements: [
      {
        text: "5+ שנות ניסיון בתחום הביטחון",
      },
      {
        text: "רישיון מנהל ביטחון ממשרד הפנים",
      },
      {
        text: "כושר ניהולי גבוה",
      },
    ],
    tags: ["רכב צמוד", "ניהול בכיר", "כוננות"],
    is_featured: true,
    location: "תל אביב",
    salary_min: 18000,
    salary_max: 24000,
    created_at: "2026-12-01T09:00:00Z",
    my_application: null,
  },
  {
    id: 1,
    title: "מנהל מתקנים בכיר",
    short_description: "אחריות מלאה על קמפוס מסחרי פעיל בלב תל אביב.",
    description: "ניהול קמפוס מסחרי — מיזוג, חשמל, אינסטלציה וניקיון.",
    requirements: [
      {
        text: "5+ שנות ניסיון בניהול מתקנים",
      },
      {
        text: "תואר הנדסה",
      },
      {
        text: "ניסיון בניהול צוותים רב-תחומיים",
      },
    ],
    tags: ["רכב צמוד", "ניהול בכיר", "קמפוס מסחרי"],
    is_featured: true,
    location: "תל אביב",
    salary_min: 18000,
    salary_max: 25000,
    created_at: "2026-12-01T09:00:00Z",
    my_application: null,
  },
];
