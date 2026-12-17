import { getCurrentActor } from "@/lib/auth/dal";
import { importTypesFor } from "@/modules/imports";
import { importTemplate } from "@/modules/imports/server";

/** A blank CSV with the columns of an import type the actor may run. */
export async function GET(request: Request) {
  const actor = await getCurrentActor();
  if (!actor?.emailVerified) return new Response("Sign in first.", { status: 401 });
  const wanted = new URL(request.url).searchParams.get("type");
  const type = importTypesFor(actor.permissions).find((t) => t.toLowerCase() === wanted);
  if (!type) return new Response("Not allowed.", { status: 403 });
  const { fileName, csv } = importTemplate(type);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
