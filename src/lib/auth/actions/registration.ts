"use server";

import { getCurrentOrganisationId } from "@/lib/auth/dal";
import { getClientIp } from "@/lib/http/request-context";
import { identityDeps, registerUser } from "@/modules/identity/server";
import { tooManyAttempts } from "./messages";

type Field = "firstName" | "lastName" | "email" | "password" | "confirmPassword";

export type RegisterState = {
  /** Set once the request was accepted; the same for new and existing addresses. */
  done?: { emailSent: boolean; email: string };
  error?: string;
  fieldErrors?: Partial<Record<Field, string[]>>;
  values?: { firstName: string; lastName: string; email: string };
};

const text = (formData: FormData, key: string) => {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
};

export async function registerAction(_prev: RegisterState, formData: FormData): Promise<RegisterState> {
  const values = { firstName: text(formData, "firstName"), lastName: text(formData, "lastName"), email: text(formData, "email") };
  // Only these fields are read: role and organisation are decided on the server.
  const result = await registerUser(
    identityDeps,
    { ...values, password: text(formData, "password"), confirmPassword: text(formData, "confirmPassword") },
    { organisationId: await getCurrentOrganisationId(), ip: await getClientIp() },
  );

  switch (result.status) {
    case "invalid":
      return { values, fieldErrors: result.fieldErrors };
    case "rate_limited":
      return { values, error: tooManyAttempts(result.retryAfterSeconds) };
    case "accepted":
      return { done: { emailSent: result.emailSent, email: values.email.trim() } };
  }
}
