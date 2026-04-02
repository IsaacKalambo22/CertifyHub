import { profileSchema } from "../domain/registration";
import type { ActorRef, IdentityDeps, RequestContext } from "./deps";

export type UpdateProfileResult =
  | { status: "invalid"; fieldErrors: Record<string, string[] | undefined> }
  | { status: "updated"; fields: Array<"firstName" | "lastName"> }
  | { status: "unchanged" };

/** The signed-in user edits their own name. Email changes are not offered in M2. */
export async function updateProfile(
  deps: IdentityDeps,
  actor: ActorRef,
  raw: unknown,
  ctx: Pick<RequestContext, "ip">,
): Promise<UpdateProfileResult> {
  const parsed = profileSchema.safeParse(raw);
  if (!parsed.success) return { status: "invalid", fieldErrors: parsed.error.flatten().fieldErrors };

  return deps.store.transaction(async (r): Promise<UpdateProfileResult> => {
    const user = await r.users.findById(actor.userId);
    if (!user || user.status !== "ACTIVE") return { status: "unchanged" };

    const fields = (["firstName", "lastName"] as const).filter((f) => user[f] !== parsed.data[f]);
    if (fields.length === 0) return { status: "unchanged" };

    await r.users.updateName(user.id, parsed.data);
    await r.audit.record({
      action: "user.profile_updated",
      organisationId: actor.organisationId,
      actorId: user.id,
      entityType: "User",
      entityId: user.id,
      metadata: { fields: [...fields] },
      ip: ctx.ip,
    });
    return { status: "updated", fields: [...fields] };
  });
}

/** Ends every session of the signed-in user, including the current one. */
export async function signOutEverywhere(deps: IdentityDeps, actor: ActorRef, ctx: Pick<RequestContext, "ip">): Promise<void> {
  await deps.store.transaction(async (r) => {
    await r.users.incrementSessionVersion(actor.userId);
    await r.audit.record({
      action: "user.sessions_revoked",
      organisationId: actor.organisationId,
      actorId: actor.userId,
      entityType: "User",
      entityId: actor.userId,
      metadata: { reason: "user_request" },
      ip: ctx.ip,
    });
  });
}
