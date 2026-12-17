import { BookOpen, FileUp, GraduationCap, LayoutDashboard, ShieldUser, Users, type LucideIcon } from "lucide-react";
import type { Permission } from "@/lib/permissions";
import { importTypesFor } from "@/modules/imports";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  permission?: Permission;
  /** For pages that need one of several permission sets. */
  when?: (permissions: ReadonlySet<string>) => boolean;
};

/** Admin navigation. Filtering by permission is UX only; pages enforce access. Add an item when its page exists. */
export const ADMIN_NAV: readonly NavItem[] = [
  { href: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/admin/participants", label: "Participants", icon: GraduationCap, permission: "participants.read" },
  { href: "/admin/programmes", label: "Programmes", icon: BookOpen, permission: "programmes.read" },
  { href: "/admin/imports", label: "Imports", icon: FileUp, when: (p) => importTypesFor(p).length > 0 },
  { href: "/admin/users", label: "Users", icon: Users, permission: "users.manage" },
  { href: "/admin/roles", label: "Roles", icon: ShieldUser, permission: "users.manage" },
];
