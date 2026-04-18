"use server";

import { revalidatePath } from "next/cache";
import { signOut } from "@/lib/auth/auth";
import { requireActor } from "@/lib/auth/dal";
import { getClientIp } from "@/lib/http/request-context";
import { identityDeps, signOutEverywhere, updateProfile } from "@/modules/identity/server";

export type ProfileState = {
  message?: string;
  fieldErrors?: Partial<Record<"firstName" | "lastName", string[]>>;
  values?: { firstName: string; lastName: string };
};

const text = (formData: FormData, key: string) => {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
};

export async function updateProfileAction(_prev: ProfileState, formData: FormData): Promise<ProfileState> {
  const actor = await requireActor();
  const values = { firstName: text(formData, "firstName"), lastName: text(formData, "lastName") };
  const result = await updateProfile(identityDeps, { userId: actor.userId, organisationId: actor.organisationId }, values, {
    ip: await getClientIp(),
  });

  switch (result.status) {
    case "invalid":
      return { values, fieldErrors: result.fieldErrors };
    case "unchanged":
      return { values, message: "No changes to save." };
    case "updated":
      revalidatePath("/account");
      return { values, message: "Your name has been updated." };
  }
}

export async function signOutEverywhereAction(): Promise<void> {
  const actor = await requireActor();
  await signOutEverywhere(identityDeps, { userId: actor.userId, organisationId: actor.organisationId }, { ip: await getClientIp() });
  await signOut({ redirectTo: "/login?notice=signed-out-everywhere" });
}
