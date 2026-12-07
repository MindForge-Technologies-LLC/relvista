import "server-only";
import { cookies } from "next/headers";

export const WORKSPACE_COOKIE = "crm_workspace";

/** Call only after checking the user's current membership in this workspace. */
export async function rememberWorkspace(slug: string) {
  (await cookies()).set(WORKSPACE_COOKIE, slug, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}
