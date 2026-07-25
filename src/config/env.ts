import "server-only";
import { z } from "zod";

/** Treats an empty or blank value (e.g. `SMTP_URL=` in .env) as unset. */
const optional = <T extends z.ZodType>(inner: T) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), inner.optional());

/**
 * The only place that reads process.env. Parsed once, fails fast on boot.
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.url(),
  DATABASE_URL: z.string().min(1),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters"),
  ORGANISATION_SLUG: z.string().min(1).default("default"),
  // Email is optional: without it, sends fail truthfully ("not configured") and the UI offers a resend.
  SMTP_URL: optional(z.string().regex(/^smtps?:\/\/\S+$/, "SMTP_URL must start with smtp:// or smtps://")),
  EMAIL_FROM: optional(z.string().min(3)),
  // Header set by the trusted reverse proxy with the client IP (e.g. x-real-ip). Unset: per-IP limits are skipped.
  CLIENT_IP_HEADER: optional(z.string().regex(/^[A-Za-z0-9-]+$/).transform((v) => v.toLowerCase())),
});

export const env = schema.parse(process.env);
export type Env = z.infer<typeof schema>;
