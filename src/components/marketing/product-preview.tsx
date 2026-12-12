import { BadgeCheck, ClipboardCheck, FileBadge, LayoutDashboard, Layers, ShieldCheck, Users } from "lucide-react";
import { cn } from "@/lib/utils";

/*
 * Static, illustrative product mock-up for the homepage. Fictional sample data only;
 * nothing here is read from the application or the database.
 */

const ROWS = [
  { name: "Amara Banda", result: "86%", outcome: "Eligible" },
  { name: "Daniel Phiri", result: "Pass", outcome: "Eligible" },
  { name: "Grace Mwale", result: "48%", outcome: "Not eligible" },
  { name: "Joseph Tembo", result: "91%", outcome: "Eligible" },
  { name: "Ruth Nkhoma", result: "74%", outcome: "Eligible" },
] as const;

const NAV = [
  { icon: LayoutDashboard, label: "Overview" },
  { icon: Users, label: "Participants" },
  { icon: Layers, label: "Programmes" },
  { icon: ClipboardCheck, label: "Results" },
  { icon: FileBadge, label: "Certificates", active: true },
];

function initials(name: string) {
  return name
    .split(" ")
    .map((p) => p[0])
    .join("");
}

export function ProductPreview() {
  return (
    <figure className="relative">
      <div aria-hidden className="relative">
        {/* App window */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-900/10 ring-1 ring-slate-900/5">
          <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50/80 px-4 py-2.5">
            <span className="size-2.5 rounded-full bg-slate-300" />
            <span className="size-2.5 rounded-full bg-slate-300" />
            <span className="size-2.5 rounded-full bg-slate-300" />
            <span className="ml-3 hidden truncate rounded-md bg-white px-3 py-1 text-[11px] text-slate-500 ring-1 ring-slate-200 sm:block">
              certifyhub.example/admin/certificates
            </span>
          </div>

          <div className="flex">
            <div className="hidden w-40 shrink-0 border-r border-slate-200 bg-slate-50/60 p-3 sm:block">
              <div className="mb-3 flex items-center gap-1.5 px-1.5 text-[12px] font-semibold text-primary">
                <ShieldCheck className="size-3.5" />
                CertifyHub
              </div>
              <ul className="grid gap-0.5">
                {NAV.map(({ icon: Icon, label, active }) => (
                  <li
                    key={label}
                    className={cn(
                      "flex items-center gap-2 rounded-md px-2 py-1.5 text-[11.5px] text-slate-600",
                      active && "bg-white font-medium text-slate-900 shadow-sm ring-1 ring-slate-200",
                    )}
                  >
                    <Icon className={cn("size-3.5", active ? "text-primary" : "text-slate-400")} />
                    {label}
                  </li>
                ))}
              </ul>
            </div>

            <div className="min-w-0 flex-1 p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-medium text-slate-500">Issuance batch</p>
                  <p className="text-sm font-semibold text-slate-900">Data Analytics Foundations · Cohort 3</p>
                </div>
                <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200">
                  Awaiting approval
                </span>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2.5">
                {[
                  { label: "Eligible", value: "4", tone: "text-emerald-700" },
                  { label: "Not eligible", value: "1", tone: "text-slate-900" },
                  { label: "Pass mark", value: "50%", tone: "text-slate-900" },
                ].map((s) => (
                  <div key={s.label} className="rounded-lg border border-slate-200 p-2.5">
                    <p className="text-[10.5px] text-slate-500">{s.label}</p>
                    <p className={cn("mt-0.5 truncate text-sm font-semibold", s.tone)}>{s.value}</p>
                  </div>
                ))}
              </div>

              <div className="mt-4 overflow-hidden rounded-lg border border-slate-200">
                <div className="grid grid-cols-[1fr_auto_auto] gap-3 bg-slate-50 px-3 py-2 text-[10.5px] font-medium text-slate-500">
                  <span>Participant</span>
                  <span className="w-12 text-right">Result</span>
                  <span className="w-20 text-right">Outcome</span>
                </div>
                <ul className="divide-y divide-slate-100">
                  {ROWS.map((row) => (
                    <li key={row.name} className="grid grid-cols-[1fr_auto_auto] items-center gap-3 px-3 py-2 text-[12px]">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[9.5px] font-semibold text-primary">
                          {initials(row.name)}
                        </span>
                        <span className="truncate text-slate-800">{row.name}</span>
                      </span>
                      <span className="w-12 text-right tabular-nums text-slate-600">{row.result}</span>
                      <span className="w-20 text-right">
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10.5px] font-medium",
                            row.outcome === "Eligible"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-slate-100 text-slate-600",
                          )}
                        >
                          {row.outcome}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-4 flex items-center justify-between gap-3">
                <p className="text-[11px] text-slate-500">Prepared by the registrar · approval by a second officer</p>
                <span className="shrink-0 rounded-md bg-primary px-3 py-1.5 text-[11px] font-medium text-primary-foreground">
                  Approve batch
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Floating verification result */}
        <div className="absolute -top-7 -right-3 hidden w-60 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xl shadow-slate-900/10 sm:block lg:-right-6">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200">
              <BadgeCheck className="size-4.5" />
            </span>
            <div>
              <p className="text-[12.5px] font-semibold text-slate-900">Certificate verified</p>
              <p className="font-mono text-[11px] text-slate-500">CH-2026-000142</p>
            </div>
          </div>
        </div>
      </div>
      <figcaption className="mt-5 text-center text-xs text-muted-foreground sm:text-right">
        Illustrative preview with fictional sample data.
      </figcaption>
    </figure>
  );
}
