/**
 * Central permission catalogue (ADR-004). Code checks permissions, never role names.
 * The seed and the Permission type are both derived from this file.
 */
export const PERMISSIONS = {
  "participants.read": "View participants",
  "participants.create": "Create participants",
  "participants.update": "Edit participants",
  "participants.import": "Bulk import participants",
  "participants.export": "Export participant records",
  "programmes.read": "View programmes",
  "programmes.create": "Create programmes",
  "programmes.update": "Edit programmes and change their status",
  "programmes.publish": "Publish programmes",
  "enrolments.read": "View enrolments",
  "enrolments.manage": "Create and change enrolments",
  "results.read": "View results",
  "results.import": "Import results",
  "results.update": "Enter and correct results",
  "results.approve": "Confirm results",
  "certificates.read": "View certificates",
  "certificates.review": "Prepare issuance batches",
  "certificates.issue": "Approve certificate issuance",
  "certificates.revoke": "Revoke certificates",
  "certificates.reissue": "Reissue certificates",
  "templates.manage": "Manage certificate templates",
  "users.manage": "Manage users and role assignments",
  "users.assign_privileged": "Grant or revoke the ADMIN and SUPER_ADMIN roles",
  "settings.manage": "Manage organisation settings",
  "audit.read": "View audit logs",
  "reports.read": "View and export reports",
} as const;

export type Permission = keyof typeof PERMISSIONS;

export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export const ROLE_KEYS = [
  "SUPER_ADMIN",
  "ADMIN",
  "PROGRAMME_MANAGER",
  "REGISTRAR",
  "RESULTS_OFFICER",
  "CERTIFICATION_OFFICER",
  "PARTICIPANT",
] as const;

export type RoleKey = (typeof ROLE_KEYS)[number];

/** Roles that only an actor holding `users.assign_privileged` may grant or revoke (ADR-004, M2). */
export const PRIVILEGED_ROLE_KEYS: readonly RoleKey[] = ["SUPER_ADMIN", "ADMIN"];

type RoleDefinition = { name: string; description: string; permissions: readonly Permission[] };

/** Default permission bundles. See docs/SECURITY.md §2. */
export const ROLES: Record<RoleKey, RoleDefinition> = {
  SUPER_ADMIN: {
    name: "Super administrator",
    description: "Full application access",
    permissions: ALL_PERMISSIONS,
  },
  ADMIN: {
    name: "Administrator",
    description: "Organisation administration",
    // Everything except granting privileged roles, so an ADMIN can never create another ADMIN or SUPER_ADMIN.
    permissions: ALL_PERMISSIONS.filter((p) => p !== "users.assign_privileged"),
  },
  PROGRAMME_MANAGER: {
    name: "Programme manager",
    description: "Programme and enrolment management",
    permissions: [
      "programmes.read",
      "programmes.create",
      "programmes.update",
      "programmes.publish",
      "enrolments.read",
      "enrolments.manage",
      "participants.read",
      "results.read",
      "reports.read",
    ],
  },
  REGISTRAR: {
    name: "Registrar",
    description: "Participant registration and imports",
    permissions: [
      "participants.read",
      "participants.create",
      "participants.update",
      "participants.import",
      "participants.export",
      "enrolments.read",
      "enrolments.manage",
      "programmes.read",
    ],
  },
  RESULTS_OFFICER: {
    name: "Results officer",
    description: "Results uploads and management",
    permissions: [
      "results.read",
      "results.import",
      "results.update",
      "enrolments.read",
      "participants.read",
      "programmes.read",
    ],
  },
  CERTIFICATION_OFFICER: {
    name: "Certification officer",
    description: "Certificate review and issuance",
    permissions: [
      "certificates.read",
      "certificates.review",
      "certificates.issue",
      "certificates.revoke",
      "certificates.reissue",
      "results.read",
      "enrolments.read",
      "participants.read",
      "programmes.read",
    ],
  },
  PARTICIPANT: {
    name: "Participant",
    description: "Own account and certificates (ownership-based access)",
    permissions: [],
  },
};

export function isPermission(value: string): value is Permission {
  return Object.hasOwn(PERMISSIONS, value);
}
