import { getCurrentActor } from "@/lib/auth/dal";
import { ForbiddenError } from "@/lib/errors";
import { importDeps, importProblemReport } from "@/modules/imports/server";

/** The rows of an import that weren't (or won't be) imported, with reasons, as CSV. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await getCurrentActor();
  if (!actor?.emailVerified) return new Response("Sign in first.", { status: 401 });
  const { id } = await params;
  try {
    const report = await importProblemReport(importDeps, { userId: actor.userId, organisationId: actor.organisationId }, id);
    if (!report) return new Response("Not found.", { status: 404 });
    return new Response(report.csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${report.fileName}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof ForbiddenError) return new Response("Not allowed.", { status: 403 });
    throw error;
  }
}
