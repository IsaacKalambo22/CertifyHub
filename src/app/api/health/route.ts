import { connection } from "next/server";
import { db } from "@/infrastructure/database/client";

/** Liveness + database reachability for the reverse proxy / Dokploy. */
export async function GET() {
  await connection();
  try {
    await db.$queryRaw`SELECT 1`;
    return Response.json({ status: "ok", database: "ok" });
  } catch {
    return Response.json({ status: "degraded", database: "unreachable" }, { status: 503 });
  }
}
