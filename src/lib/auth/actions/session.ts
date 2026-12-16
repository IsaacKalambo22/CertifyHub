"use server";

import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { signIn, signOut, TooManySignInAttempts } from "@/lib/auth/auth";
import { landingPathAfterSignIn } from "@/lib/auth/landing";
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
    await signIn("credentials", { ...parsed.data, redirect: false });
  } catch (error) {
    if (error instanceof TooManySignInAttempts) {
      return { email, error: "Too many sign-in attempts. Wait a few minutes and try again." };
    }
    if (error instanceof AuthError) {
      return { email, error: "Invalid email or password." };
    }
    throw error;
  }
  const requested = safeCallbackPath(formData.get("callbackUrl"), "");
  redirect(await landingPathAfterSignIn(parsed.data.email, requested || null));
}

/** Ends this session. The caller then loads /login as a new document (see SignOutButton). */
export async function logoutAction(): Promise<void> {
  await signOut({ redirect: false });
}
