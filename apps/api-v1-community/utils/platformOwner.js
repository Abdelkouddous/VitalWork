/** Emails allowed to act as platform owner: ADMIN_EMAIL only, comma-separated. Nobody when it is not set. */
export const ownerEmails = () =>
  (process.env.ADMIN_EMAIL || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

export const isOwnerEmail = (email) => ownerEmails().includes((email || "").trim().toLowerCase());
