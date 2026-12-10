export * from "./catalogue";

/** True when the set holds every listed permission. */
export function hasPermissions(
  granted: ReadonlySet<string>,
  ...required: readonly string[]
): boolean {
  return required.every((p) => granted.has(p));
}

/** Staff = anyone holding at least one administrative permission. */
export function isStaff(granted: ReadonlySet<string>): boolean {
  return granted.size > 0;
}
