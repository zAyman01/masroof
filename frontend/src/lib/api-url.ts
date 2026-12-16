/**
 * The API origin. It is a build-time variable because the browser calls the API directly - there
 * is no server to read it at runtime. Both services must stay on one registrable domain so the
 * session cookie keeps being same-site.
 */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:3001";
