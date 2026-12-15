import type { Permission } from "@/lib/permissions";

export type NavItem = { href: string; label: string; permission?: Permission };

/** Admin navigation. Filtering by permission is UX only; pages enforce access. Add an item when its page exists. */
export const ADMIN_NAV: readonly NavItem[] = [
  { href: "/admin/dashboard", label: "Dashboard" },
  { href: "/admin/users", label: "Users", permission: "users.manage" },
  { href: "/admin/roles", label: "Roles", permission: "users.manage" },
];
