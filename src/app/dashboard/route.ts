import { redirect } from "next/navigation";
import { getCurrentActor } from "@/lib/auth/dal";
import { isStaff } from "@/lib/permissions";

/** Post-login landing: unverified → /verify-email, staff → admin, everyone else → participant portal. */
export async function GET() {
  const actor = await getCurrentActor();
  if (!actor) redirect("/login");
  if (!actor.emailVerified) redirect("/verify-email");
  redirect(isStaff(actor.permissions) ? "/admin/dashboard" : "/portal/dashboard");
}
