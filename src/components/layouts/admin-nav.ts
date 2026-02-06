import type { Permission } from "@/lib/permissions";

export type NavItem = { href: string; label: string; permission?: Permission };

/** Admin navigation. Filtering by permission is UX only; pages enforce access. */
export const ADMIN_NAV: readonly NavItem[] = [
  { href: "/admin/dashboard", label: "Dashboard" },
  { href: "/admin/participants", label: "Participants", permission: "participants.read" },
  { href: "/admin/programmes", label: "Programmes", permission: "programmes.read" },
  { href: "/admin/enrolments", label: "Enrolments", permission: "enrolments.read" },
  { href: "/admin/results", label: "Results", permission: "results.read" },
  { href: "/admin/certificates", label: "Certificates", permission: "certificates.read" },
  { href: "/admin/users", label: "Users", permission: "users.manage" },
  { href: "/admin/roles", label: "Roles", permission: "users.manage" },
  { href: "/admin/audit-logs", label: "Audit log", permission: "audit.read" },
  { href: "/admin/settings", label: "Settings", permission: "settings.manage" },
];
