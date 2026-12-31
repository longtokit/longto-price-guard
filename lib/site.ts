/** Public address of this deployment. Override it for previews or another host. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://stellar.longtokit.xyz").replace(/\/$/, "");
