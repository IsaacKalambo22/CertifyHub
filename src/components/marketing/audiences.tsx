import { BadgeCheck, Briefcase, Building2, GraduationCap, School, UserRound, type LucideIcon } from "lucide-react";
import { Container, SectionHeading } from "./section-heading";

const AUDIENCES: { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: GraduationCap,
    title: "Training institutions",
    body: "Run cohort after cohort with consistent records, results and certificates.",
  },
  {
    icon: Briefcase,
    title: "Professional training providers",
    body: "Issue credentials clients and employers can check for themselves.",
  },
  {
    icon: School,
    title: "Educational organisations",
    body: "Keep a durable, auditable register of every certificate you have issued.",
  },
  {
    icon: Building2,
    title: "Corporate training departments",
    body: "Track staff certification across programmes in one organised place.",
  },
  {
    icon: BadgeCheck,
    title: "Certification bodies",
    body: "Enforce approval before issuance and revoke or reissue with full history.",
  },
  {
    icon: UserRound,
    title: "Participants",
    body: "Access, download and share certificates that prove what you achieved.",
  },
];

export function Audiences() {
  return (
    <section aria-labelledby="who-its-for" className="border-y border-slate-200/70 bg-slate-50/70 py-20 sm:py-28">
      <Container>
        <SectionHeading id="who-its-for" eyebrow="Who it’s for" title="Built for the organisations that certify, and the people they certify.">
          CertifyHub works alongside the way you already deliver training, whether that’s in a classroom, on site or
          online.
        </SectionHeading>

        <ul className="mt-14 grid gap-px overflow-hidden rounded-2xl border border-slate-200 bg-slate-200 sm:grid-cols-2 lg:grid-cols-3">
          {AUDIENCES.map(({ icon: Icon, title, body }) => (
            <li key={title} className="bg-white p-6 sm:p-7">
              <Icon className="size-6 text-primary" aria-hidden />
              <h3 className="mt-4 font-semibold text-slate-900">{title}</h3>
              <p className="mt-1.5 text-[15px] leading-relaxed text-muted-foreground">{body}</p>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
