import { z } from "zod";
import { newPasswordSchema, PASSWORD_MAX } from "./credentials";

export const NAME_MAX = 100;

/** A first or last name: trimmed, 1–100 characters, no control characters. `required` is the message when it's missing. */
export const personNameSchema = (label: string, required = `Enter your ${label}`) =>
  z
    .string({ error: required })
    .trim()
    .min(1, required)
    .max(NAME_MAX, `Use at most ${NAME_MAX} characters`)
    .refine((v) => !/[\p{Cc}\p{Cf}]/u.test(v), "Remove unsupported characters");

export const emailSchema = z
  .string({ error: "Enter a valid email address" })
  .trim()
  .toLowerCase()
  .max(254, "Enter a valid email address")
  .pipe(z.email("Enter a valid email address"));

const passwordsMatch = {
  check: (v: { password: string; confirmPassword: string }) => v.password === v.confirmPassword,
  params: { path: ["confirmPassword"], error: "Passwords do not match" },
};

/** Self-registration. Role and organisation are never taken from the form. */
export const registrationSchema = z
  .object({
    firstName: personNameSchema("first name"),
    lastName: personNameSchema("last name"),
    email: emailSchema,
    password: newPasswordSchema,
    confirmPassword: z.string(),
  })
  .refine(passwordsMatch.check, passwordsMatch.params);
export type RegistrationInput = z.infer<typeof registrationSchema>;

/** Setting a password when accepting an invitation. */
export const acceptInvitationSchema = z
  .object({ password: newPasswordSchema, confirmPassword: z.string() })
  .refine(passwordsMatch.check, passwordsMatch.params);
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;

/** Setting a new password from a reset link (same rules as accepting an invitation). */
export const resetPasswordSchema = acceptInvitationSchema;
export type ResetPasswordInput = AcceptInvitationInput;

/** Changing the password while signed in: the current one is required. */
export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password").max(PASSWORD_MAX),
    password: newPasswordSchema,
    confirmPassword: z.string(),
  })
  .refine(passwordsMatch.check, passwordsMatch.params);
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const profileSchema = z.object({
  firstName: personNameSchema("first name"),
  lastName: personNameSchema("last name"),
});
export type ProfileInput = z.infer<typeof profileSchema>;

/** An administrator's invitation. Role keys are checked against the database and the grant policy. */
export const invitationSchema = z.object({
  firstName: personNameSchema("first name"),
  lastName: personNameSchema("last name"),
  email: emailSchema,
  roleKeys: z
    .array(z.string().regex(/^[A-Z_]{1,64}$/, "Unknown role"))
    .min(1, "Choose at least one role")
    .max(10)
    .transform((keys) => [...new Set(keys)]),
});
export type InvitationInput = z.infer<typeof invitationSchema>;

/** The emailed code as typed or pasted: spaces and hyphens are ignored. */
export const verificationCodeSchema = z
  .string({ error: "Enter the 6-digit code from the email" })
  .max(32, "Enter the 6-digit code from the email")
  .transform((v) => v.replace(/[\s-]/g, ""))
  .pipe(z.string().regex(/^[0-9]{6}$/, "Enter the 6-digit code from the email"));

/** Email verification codes: short-lived, and few tries each (on top of the per-account daily limit). */
export const EMAIL_CODE_TTL_MINUTES = 15;
export const EMAIL_CODE_MAX_ATTEMPTS = 5;
/** How long the registering browser may enter or request codes without signing in. */
export const PENDING_VERIFICATION_TTL_MINUTES = 120;

/** Token lifetimes (WORKFLOWS.md: invitations expire after 7 days). */
export const INVITATION_TTL_HOURS = 7 * 24;
/** SECURITY.md: password reset links expire after 30 minutes. */
export const PASSWORD_RESET_TTL_MINUTES = 30;
export const minutesFrom = (now: Date, minutes: number) => new Date(now.getTime() + minutes * 60 * 1000);

export const hoursFrom = (now: Date, hours: number) => new Date(now.getTime() + hours * 60 * 60 * 1000);
