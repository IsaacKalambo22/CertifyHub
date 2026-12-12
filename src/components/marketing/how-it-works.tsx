import { ClipboardCheck, FileBadge, Layers, ScanLine, Stamp, UserPlus, type LucideIcon } from "lucide-react";
import { Container, SectionHeading } from "./section-heading";

const STEPS: { icon: LucideIcon; title: string; body: string }[] = [
  { icon: UserPlus, title: "Register participants", body: "Add people one at a time or import a whole cohort from a spreadsheet." },
  { icon: Layers, title: "Organise programmes", body: "Set up each programme with its grading rules and enrol its participants." },
  { icon: ClipboardCheck, title: "Record results", body: "Enter or import scores and outcomes; eligibility follows the programme’s rules." },
  { icon: Stamp, title: "Review and approve", body: "One officer prepares the batch, and a different officer approves it." },
  { icon: FileBadge, title: "Generate and issue", body: "Certificates are rendered as PDFs with a unique number and QR code." },
  { icon: ScanLine, title: "Verify anywhere", body: "Employers and institutions confirm a certificate through its link or QR code." },
];

export function HowItWorks() {
  return (
    <section aria-labelledby="how-it-works" className="border-y border-slate-200/70 bg-slate-50/70 py-20 sm:py-28">
      <Container>
        <SectionHeading id="how-it-works" eyebrow="How it works" title="A clear path from registration to verification.">
          The certification lifecycle in six steps, with an approval checkpoint before anything is issued.
        </SectionHeading>

        <ol className="relative mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {STEPS.map(({ icon: Icon, title, body }, i) => (
            <li key={title} className="relative rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex items-center justify-between">
                <span className="flex size-10 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground tabular-nums shadow-sm shadow-primary/30">
                  {i + 1}
                </span>
                <Icon className="size-5 text-slate-400" aria-hidden />
              </div>
              <h3 className="mt-5 text-base font-semibold text-slate-900">{title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{body}</p>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}
