import { ClipboardCheck, Download, FileBadge, Layers, QrCode, Users, type LucideIcon } from "lucide-react";
import { Container, SectionHeading } from "./section-heading";

const FEATURES: { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: Users,
    title: "Participant management",
    body: "Register participants individually or import them from CSV and Excel, with duplicate detection and a unique participant number for each person.",
  },
  {
    icon: Layers,
    title: "Programme management",
    body: "Organise externally delivered programmes, set their grading rules and enrol participants, keeping each cohort’s record in one place.",
  },
  {
    icon: ClipboardCheck,
    title: "Results management",
    body: "Record numerical scores or pass/fail outcomes. Eligibility is calculated on the server from each programme’s rules, not typed in by hand.",
  },
  {
    icon: FileBadge,
    title: "Certificate issuance",
    body: "Prepare issuance batches from eligible participants. A second officer approves them before branded PDF certificates are generated.",
  },
  {
    icon: QrCode,
    title: "QR code verification",
    body: "Every certificate carries a unique number and a QR code linking to a public verification page that always shows its current status.",
  },
  {
    icon: Download,
    title: "Participant certificate access",
    body: "Participants sign in to view their programmes and outcomes, download their certificates and share a verifiable achievement link.",
  },
];

export function Features() {
  return (
    <section aria-labelledby="features" className="py-20 sm:py-28">
      <Container>
        <SectionHeading id="features" eyebrow="Features" title="Everything between the final assessment and a trusted certificate.">
          Six connected capabilities cover the whole certification lifecycle, built on server-side checks, clear roles
          and an audit trail.
        </SectionHeading>

        <ul className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, body }) => (
            <li
              key={title}
              className="group rounded-2xl border border-slate-200 bg-white p-6 transition-[border-color,box-shadow] duration-200 hover:border-primary/25 hover:shadow-lg hover:shadow-slate-900/5"
            >
              <span className="flex size-11 items-center justify-center rounded-xl bg-primary/8 text-primary ring-1 ring-primary/10 transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                <Icon className="size-5" aria-hidden />
              </span>
              <h3 className="mt-5 text-base font-semibold text-slate-900">{title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{body}</p>
            </li>
          ))}
        </ul>

        <p className="mx-auto mt-10 max-w-2xl rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-4 text-center text-sm leading-relaxed text-slate-600">
          CertifyHub is in active development and these capabilities are being released in stages. Secure sign-in
          and role-based access are in place today.
        </p>
      </Container>
    </section>
  );
}
