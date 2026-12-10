import "server-only";
import { z } from "zod";

/**
 * The only place that reads process.env. Parsed once, fails fast on boot.
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.url(),
  DATABASE_URL: z.string().min(1),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters"),
  ORGANISATION_SLUG: z.string().min(1).default("default"),
});

export const env = schema.parse(process.env);
export type Env = z.infer<typeof schema>;
