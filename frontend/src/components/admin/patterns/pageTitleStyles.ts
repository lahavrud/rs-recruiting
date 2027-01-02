/**
 * The admin's title type: Heebo black in `fg`, on the scale (`text-headline` 29 on a phone,
 * `text-display` 40 from `wide:`), each size with its own line height. `PageTitle` sets every page's
 * visible title in it; the job page's candidate name (a record title, an h2 on the desk) uses it
 * directly, so a person's name reads the same on the job page and on their own page.
 * `wrap-anywhere`: a long Latin word in a name breaks instead of running into the contact icons.
 */
export const TITLE_TYPE_CLS = "font-display text-headline font-black text-fg wrap-anywhere wide:text-display";
