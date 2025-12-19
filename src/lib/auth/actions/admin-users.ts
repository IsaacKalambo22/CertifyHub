"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/dal";
import { DomainError } from "@/lib/errors";
import { getClientIp } from "@/lib/http/request-context";
import type { RoleChangeRejection } from "@/modules/identity";
import {
  changeUserRole,
  identityDeps,
  inviteUser,
  resendInvitation,
  revokeInvitation,
  setUserStatus,
} from "@/modules/identity/server";
import { tooManyAttempts } from "./messages";

/** Result shape shared by the admin forms. */
export type AdminActionState = { ok?: string; error?: string; fieldErrors?: Record<string, string[] | undefined> };

/** The invite form also gets its values back, so a rejected form doesn't have to be retyped. */
export type InviteFormState = AdminActionState & {
  values?: { firstName: string; lastName: string; email: string; roleKeys: string[] };
};

const REJECTIONS: Record<RoleChangeRejection, string> = {
  SELF_ROLE_CHANGE: "You can’t change your own roles or status.",
  MISSING_USERS_MANAGE: "You don’t have permission to manage users.",
  PRIVILEGED_ROLE_REQUIRES_PERMISSION: "Only a super administrator can grant or revoke the administrator roles.",
  SUPER_ADMIN_ONLY: "Only a super administrator can grant or revoke the super administrator role.",
  ROLE_EXCEEDS_ACTOR_PERMISSIONS: "You can only grant roles whose permissions you hold yourself.",
};

const text = (formData: FormData, key: string) => {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
};

/** Runs an admin action: permission first, domain errors become messages (never stack traces). */
async function guarded(work: (actor: { userId: string; organisationId: string }) => Promise<AdminActionState>): Promise<AdminActionState> {
  try {
    const actor = await requirePermission("users.manage");
    return await work({ userId: actor.userId, organisationId: actor.organisationId });
  } catch (error) {
    if (error instanceof DomainError) return { error: error.message };
    throw error;
  }
}

const userPath = (id: string) => `/admin/users/${encodeURIComponent(id)}`;

export async function inviteUserAction(_prev: InviteFormState, formData: FormData): Promise<InviteFormState> {
  const values = {
    firstName: text(formData, "firstName"),
    lastName: text(formData, "lastName"),
    email: text(formData, "email"),
    roleKeys: formData.getAll("roleKeys").filter((v): v is string => typeof v === "string"),
  };
  let target: string | null = null;
  const state = await guarded(async (actor) => {
    const result = await inviteUser(
      identityDeps,
      actor,
      values,
      { organisationId: actor.organisationId, ip: await getClientIp() },
    );
    switch (result.status) {
      case "invalid":
        return { fieldErrors: result.fieldErrors };
      case "rate_limited":
        return { error: tooManyAttempts(result.retryAfterSeconds) };
      case "email_in_use":
        return { fieldErrors: { email: ["A user with this email address already exists."] } };
      case "unknown_role":
        return { fieldErrors: { roleKeys: ["Choose roles from the list."] } };
      case "role_not_allowed":
        return { fieldErrors: { roleKeys: [REJECTIONS[result.reason]] } };
      case "invited":
        target = `${userPath(result.userId)}?notice=${result.emailSent ? "invited" : "invited-email-failed"}`;
        return {};
    }
  });
  if (target) {
    revalidatePath("/admin/users");
    redirect(target);
  }
  return { ...state, values };
}

export async function resendInvitationAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const userId = text(formData, "userId");
  return guarded(async (actor) => {
    const result = await resendInvitation(identityDeps, actor, userId, { organisationId: actor.organisationId, ip: await getClientIp() });
    revalidatePath(userPath(userId));
    switch (result.status) {
      case "rate_limited":
        return { error: tooManyAttempts(result.retryAfterSeconds) };
      case "not_found":
        return { error: "This user isn’t waiting for an invitation (they may already have set up their account)." };
      case "role_not_allowed":
        return { error: REJECTIONS[result.reason] };
      case "resent":
        return result.emailSent
          ? { ok: "A new invitation was sent. Any earlier link no longer works." }
          : { error: "A new invitation was created, but the email couldn’t be sent. Try resending in a few minutes." };
    }
  });
}

export async function revokeInvitationAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const userId = text(formData, "userId");
  return guarded(async (actor) => {
    const result = await revokeInvitation(identityDeps, actor, text(formData, "invitationId"), { organisationId: actor.organisationId, ip: await getClientIp() });
    revalidatePath(userPath(userId));
    switch (result.status) {
      case "revoked":
        return { ok: "Invitation revoked." };
      case "not_found":
        return { error: "This invitation is no longer pending." };
      case "role_not_allowed":
        return { error: REJECTIONS[result.reason] };
    }
  });
}

export async function changeRoleAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const userId = text(formData, "userId");
  const grant = text(formData, "grant") === "1";
  return guarded(async (actor) => {
    const result = await changeUserRole(identityDeps, actor, { userId, roleKey: text(formData, "roleKey"), grant }, { ip: await getClientIp() });
    revalidatePath(userPath(userId));
    revalidatePath("/admin/roles", "layout");
    switch (result.status) {
      case "assigned":
        return { ok: "Role assigned." };
      case "revoked":
        return { ok: "Role revoked." };
      case "unchanged":
        return { ok: "No change was needed." };
      case "not_found":
        return { error: "That user or role was not found." };
      case "last_role":
        return { error: "This is the user’s only role. Assign another role first, or disable the account." };
      case "role_not_allowed":
        return { error: REJECTIONS[result.reason] };
    }
  });
}

export async function setStatusAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const userId = text(formData, "userId");
  const status = text(formData, "status") === "ACTIVE" ? "ACTIVE" : "DISABLED";
  return guarded(async (actor) => {
    const result = await setUserStatus(identityDeps, actor, { userId, status }, { ip: await getClientIp() });
    revalidatePath(userPath(userId));
    revalidatePath("/admin/users");
    switch (result.status) {
      case "changed":
        if (result.to === "DISABLED") return { ok: "Account disabled. The user was signed out everywhere." };
        return result.to === "INVITED"
          ? { ok: "Account restored. This person never set a password, so send them a new invitation." }
          : { ok: "Account re-enabled." };
      case "unchanged":
        return { ok: "No change was needed." };
      case "self":
        return { error: REJECTIONS.SELF_ROLE_CHANGE };
      case "not_found":
        return { error: "That user was not found." };
      case "role_not_allowed":
        return { error: REJECTIONS[result.reason] };
    }
  });
}
