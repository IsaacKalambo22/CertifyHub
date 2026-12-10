import { redirect } from "next/navigation";
import { getCurrentActor } from "@/lib/auth/dal";
import { isStaff } from "@/lib/permissions";

/** Post-login landing: staff → admin, everyone else → participant portal. */
export async function GET() {
  const actor = await getCurrentActor();
  if (!actor) redirect("/login");
  redirect(isStaff(actor.permissions) ? "/admin/dashboard" : "/portal/dashboard");
}
