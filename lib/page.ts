import { redirect } from "next/navigation";
import { currentUser, familyExists, publicUser } from "./auth";

/**
 * Server-side guard for app pages. There's no in-app onboarding: setup is done in chat with Claude
 * and applied with a setup code; pages show a "not set up yet" state until then.
 */
export async function pageUser(_opts: { needsProgram?: boolean } = {}) {
  const me = await currentUser();
  if (!me) redirect((await familyExists()) ? "/login" : "/setup");
  return publicUser(me);
}
