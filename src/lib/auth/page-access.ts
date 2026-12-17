import "server-only";
import { identityStore } from "@/modules/identity/server";
import { participantDeps } from "@/modules/participants/server";
import { programmeDeps } from "@/modules/programmes/server";
import { enrolmentDeps } from "@/modules/enrolments/server";
import { importDeps } from "@/modules/imports/server";
import { hasPermissions, isStaff } from "@/lib/permissions";
import { resolveActor } from "./actor";
import { matchPageRule, type PageRule } from "./page-rules";

export type PageAccess =
  | { outcome: "allow" }
  | { outcome: "redirect"; to: "/login" | "/verify-email" | "/portal/dashboard" }
  | { outcome: "forbidden" }
  | { outcome: "not_found" };

export type SessionClaim = { userId: string; sessionVersion: number } | null;

/**
 * Decides the HTTP outcome for a protected page before rendering starts.
 * Permission is checked before existence, so someone without access gets the
 * same 403 whether or not the record exists; a record in another organisation
 * is the same 404 as one that doesn't exist.
 *
 * This only chooses the status code. Pages, Server Actions and use cases
 * authorise independently and must never rely on it.
 */
export async function decidePageAccess(pathname: string, claim: SessionClaim, organisationId: string): Promise<PageAccess> {
  const actor = claim && (await resolveActor(claim.userId, claim.sessionVersion, organisationId));
  if (!actor) return { outcome: "redirect", to: "/login" };
  if (!actor.emailVerified) return { outcome: "redirect", to: "/verify-email" };

  const match = matchPageRule(pathname);
  if (!match) return { outcome: "allow" }; // no such page: the router answers 404

  const { rule, recordId, validRecordId } = match;
  if (rule.staffOnly && !isStaff(actor.permissions)) return { outcome: "redirect", to: "/portal/dashboard" };
  if (rule.permission && !hasPermissions(actor.permissions, rule.permission)) return { outcome: "forbidden" };
  if (recordId !== null && !(validRecordId && (await recordExists(rule.record!, recordId, organisationId)))) {
    return { outcome: "not_found" };
  }
  return { outcome: "allow" };
}

async function recordExists(kind: NonNullable<PageRule["record"]>, id: string, organisationId: string): Promise<boolean> {
  const { users, roles } = identityStore.repositories;
  switch (kind) {
    case "user":
      return (await users.findMember(organisationId, id)) !== null;
    case "role":
      return (await roles.findByKey(id)) !== null;
    case "participant":
      return (await participantDeps.store.repositories.participants.find(organisationId, id)) !== null;
    case "programme":
      return (await programmeDeps.store.repositories.programmes.find(organisationId, id)) !== null;
    case "enrolment":
      return (await enrolmentDeps.store.repositories.enrolments.find(organisationId, id)) !== null;
    case "import":
      return (await importDeps.store.repositories.imports.find(organisationId, id)) !== null;
  }
}
