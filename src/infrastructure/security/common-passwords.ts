import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PASSWORD_MIN } from "@/modules/identity";

/**
 * NCSC's top 100,000 passwords, unmodified. Source, licence and hash:
 * data/common-passwords/README.md. next.config.ts traces the file into the
 * standalone build.
 */
const LIST_PATH = join(process.cwd(), "data", "common-passwords", "PwnedPasswordsTop100k.txt");

/** The line that ends NCSC's notice; passwords follow. */
const NOTICE_END = "--";

const normalise = (password: string) => password.toLowerCase();

function load(): ReadonlySet<string> {
  const lines = readFileSync(LIST_PATH, "utf8").split(/\r?\n/);
  const start = lines.indexOf(NOTICE_END);
  if (start === -1) throw new Error("Common-password list: unexpected format");
  // Shorter entries already fail the minimum length, so they are not kept in memory.
  const entries = new Set(lines.slice(start + 1).filter((p) => p.length >= PASSWORD_MIN).map(normalise));
  if (entries.size === 0) throw new Error("Common-password list: no entries");
  return entries;
}

// Read once per process, on first use. A missing or malformed file throws:
// setting a password then fails rather than silently skipping the check.
let list: ReadonlySet<string> | undefined;

/**
 * Whether the password (ignoring case) is on the common-password list. False
 * does not mean it has never been breached.
 */
export function isCommonPassword(password: string): boolean {
  list ??= load();
  return list.has(normalise(password));
}
