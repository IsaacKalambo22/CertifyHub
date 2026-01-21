// Runs the production server exactly as the Docker image does: .next/standalone
// plus the static files the Dockerfile copies next to it.
import { cpSync, existsSync } from "node:fs";

const root = ".next/standalone";
if (!existsSync(`${root}/server.js`)) {
  console.error("No production build found. Run `pnpm build` before `pnpm test:e2e`.");
  process.exit(1);
}
cpSync(".next/static", `${root}/.next/static`, { recursive: true });
if (existsSync("public")) cpSync("public", `${root}/public`, { recursive: true });

await import(new URL(`../../../${root}/server.js`, import.meta.url).href);
