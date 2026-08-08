import "server-only";
import { headers } from "next/headers";
import { env } from "@/config/env";
import { extractClientIp } from "./client-ip";

/** The client IP for rate limiting and audit, from the configured proxy header (or null). */
export async function getClientIp(): Promise<string | null> {
  return extractClientIp(await headers(), env.CLIENT_IP_HEADER);
}

export function getClientIpFrom(requestHeaders: Headers): string | null {
  return extractClientIp(requestHeaders, env.CLIENT_IP_HEADER);
}
