import { redirect } from "next/navigation";
import { getCurrentActor } from "@/lib/auth/dal";
import { landingPath } from "@/lib/auth/landing";

/** "Back to dashboard" links: sends each user to their own starting page. */
export async function GET() {
  const actor = await getCurrentActor();
  if (!actor) redirect("/login");
  redirect(landingPath(actor));
}
