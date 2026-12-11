/** The logged-in user as the blog needs it. */
export interface Viewer {
  id: string;
  name: string;
  role: string;
}

/** Posting, commenting, liking and reporting are for registered users (BLG-01, GEN-09). */
export const isRegisteredUser = (viewer: Viewer | null) =>
  viewer?.role === "user";
