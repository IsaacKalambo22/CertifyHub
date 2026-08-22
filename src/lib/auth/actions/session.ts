"use server";

import { AuthError } from "next-auth";
import { signIn, signOut, TooManySignInAttempts } from "@/lib/auth/auth";
import { safeCallbackPath } from "@/lib/auth/safe-redirect";
import { loginSchema } from "@/modules/identity";

export type LoginState = {
  error?: string;
  fieldErrors?: Partial<Record<"email" | "password", string[]>>;
  email?: string;
};

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  const email = String(formData.get("email") ?? "");
  if (!parsed.success) {
    return { email, fieldErrors: parsed.error.flatten().fieldErrors };
  }

  try {
    await signIn("credentials", {
      ...parsed.data,
      redirectTo: safeCallbackPath(formData.get("callbackUrl")),
    });
  } catch (error) {
    // signIn throws a redirect on success; only Auth.js errors mean a failed login.
    if (error instanceof TooManySignInAttempts) {
      return { email, error: "Too many sign-in attempts. Wait a few minutes and try again." };
    }
    if (error instanceof AuthError) {
      return { email, error: "Invalid email or password." };
    }
    throw error;
  }
  return {};
}

export async function logoutAction(): Promise<void> {
  await signOut({ redirectTo: "/login" });
}
