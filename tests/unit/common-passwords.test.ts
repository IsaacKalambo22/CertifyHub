import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { isCommonPassword } from "@/infrastructure/security/common-passwords";
import { PASSWORD_MIN } from "@/modules/identity";

vi.mock("server-only", () => ({}));
vi.mock("node:fs", async (original) => {
  const fs = await original<typeof import("node:fs")>();
  return { ...fs, readFileSync: vi.fn(fs.readFileSync) };
});

const FILE = "data/common-passwords/PwnedPasswordsTop100k.txt";

describe("common-password list", () => {
  it("is the unmodified NCSC file recorded in data/common-passwords/README.md", () => {
    const sha256 = createHash("sha256").update(readFileSync(FILE)).digest("hex");
    expect(sha256).toBe("f68c289c93bbaefd6f6700c7ba3035077ffe4d402b571708ff595258f2d93e15");
    expect(readFileSync("data/common-passwords/README.md", "utf8")).toContain(sha256);
  });

  it.each(["1234567890", "qwertyuiop", "1q2w3e4r5t"])("blocks %s", (password) => {
    expect(isCommonPassword(password)).toBe(true);
  });

  it.each(["QWERTYUIOP", "QwErTyUiOp", "1Q2W3E4R5T"])("ignores case: %s", (password) => {
    expect(isCommonPassword(password)).toBe(true);
  });

  it("matches entries that the list itself spells with capitals", () => {
    const entry = readFileSync(FILE, "utf8").split("\r\n").slice(6).find((p) => p.length >= PASSWORD_MIN && p !== p.toLowerCase())!;
    expect(entry).toBeTruthy();
    expect(isCommonPassword(entry)).toBe(true);
    expect(isCommonPassword(entry.toLowerCase())).toBe(true);
    expect(isCommonPassword(entry.toUpperCase())).toBe(true);
  });

  it.each(["correct horse battery staple", "a perfectly fine passphrase", "qwertyuiop but longer", " qwertyuiop "])(
    "allows %j",
    (password) => {
      expect(isCommonPassword(password)).toBe(false);
    },
  );

  it("never treats NCSC's notice as passwords", () => {
    for (const line of readFileSync(FILE, "utf8").split("\r\n").slice(0, 6)) expect(isCommonPassword(line)).toBe(false);
  });

  it("reads the file once, on first use", async () => {
    vi.resetModules();
    const fresh = await import("@/infrastructure/security/common-passwords");
    const read = vi.mocked(readFileSync).mockClear();
    for (let i = 0; i < 100; i++) fresh.isCommonPassword(`candidate ${i}`);
    expect(read).toHaveBeenCalledTimes(1);
  });
});
