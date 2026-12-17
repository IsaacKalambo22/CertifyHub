import { Badge } from "@/components/ui/badge";

const DATE = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });
const DATE_TIME = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

/** Stored timestamps, shown in UTC so server output is deterministic. */
export const formatDate = (d: Date | null | undefined) => (d ? DATE.format(d) : "—");
export const formatDateTime = (d: Date | null | undefined) => (d ? `${DATE_TIME.format(d)} UTC` : "—");

const STATUS: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  ACTIVE: { label: "Active", variant: "default" },
  INVITED: { label: "Invited", variant: "secondary" },
  INACTIVE: { label: "Inactive", variant: "secondary" },
  ARCHIVED: { label: "Archived", variant: "outline" },
  DISABLED: { label: "Disabled", variant: "destructive" },
  DRAFT: { label: "Draft", variant: "outline" },
  PUBLISHED: { label: "Published", variant: "default" },
  IN_PROGRESS: { label: "In progress", variant: "secondary" },
  COMPLETED: { label: "Completed", variant: "secondary" },
  REGISTERED: { label: "Awaiting confirmation", variant: "outline" },
  ENROLLED: { label: "Enrolled", variant: "default" },
  WITHDRAWN: { label: "Withdrawn", variant: "outline" },
  CANCELLED: { label: "Cancelled", variant: "outline" },
};

export function StatusBadge({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, variant: "outline" as const };
  return <Badge variant={s.variant}>{s.label}</Badge>;
}

export const fullName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`.trim();
