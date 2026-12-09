import { BadgeCheck, EyeOff, Link2, RefreshCcw, ShieldCheck } from "lucide-react";
import { QrIllustration } from "./qr-illustration";
import { Container, SectionHeading } from "./section-heading";

const POINTS = [
  {
    icon: Link2,
    title: "One link, one certificate",
    body: "Each certificate has its own unguessable verification address, encoded in its QR code.",
  },
  {
    icon: RefreshCcw,
    title: "Always the current status",
    body: "If a certificate is revoked or reissued, its verification page says so immediately.",
  },
  {
    icon: EyeOff,
    title: "Only what’s meant to be public",
    body: "Verifiers see the holder, programme, dates and issuer, never private participant records.",
  },
];

const DETAILS = [
  ["Holder", "Amara Banda"],
  ["Programme", "Data Analytics Foundations"],
  ["Issued", "14 March 2026"],
  ["Issuer", "Example Training Institute"],
] as const;

function CertificatePreview() {
  return (
    <div className="relative rounded-xl bg-white p-2 shadow-2xl shadow-slate-900/10 ring-1 ring-slate-200">
      <div className="relative aspect-[1.414/1] rounded-lg border-2 border-primary/15 bg-[radial-gradient(120%_90%_at_50%_0%,var(--color-blue-50),white_60%)] p-[6%]">
        <div className="absolute inset-[3%] rounded-md border border-primary/10" aria-hidden />
        <div className="relative flex h-full flex-col items-center text-center">
          <span className="flex size-[9%] min-h-7 min-w-7 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <ShieldCheck className="size-1/2" />
          </span>
          <p className="mt-[3%] text-[clamp(0.5rem,1.4vw,0.7rem)] font-semibold tracking-[0.25em] text-primary uppercase">
            Certificate of completion
          </p>
          <p className="mt-[2%] text-[clamp(0.5rem,1.2vw,0.65rem)] text-slate-500">This certifies that</p>
          <p className="mt-[1.5%] font-serif text-[clamp(1rem,3.2vw,1.75rem)] text-slate-900 italic">Amara Banda</p>
          <p className="mt-[1.5%] max-w-[75%] text-[clamp(0.5rem,1.2vw,0.65rem)] leading-snug text-slate-500">
            has successfully completed the programme
          </p>
          <p className="mt-[1%] text-[clamp(0.6rem,1.6vw,0.85rem)] font-semibold text-slate-800">
            Data Analytics Foundations
          </p>

          <div className="mt-auto flex w-full items-end justify-between">
            <div className="flex items-end gap-2">
              <QrIllustration className="size-[clamp(2.25rem,8vw,3.75rem)]" />
              <div className="text-left">
                <p className="text-[clamp(0.45rem,1vw,0.6rem)] text-slate-500">Certificate no.</p>
                <p className="font-mono text-[clamp(0.5rem,1.1vw,0.65rem)] font-medium text-slate-800">CH-2026-000142</p>
              </div>
            </div>
            <div className="text-right">
              <div className="mb-1 ml-auto h-px w-[min(7rem,20vw)] bg-slate-300" />
              <p className="text-[clamp(0.45rem,1vw,0.6rem)] text-slate-500">Programme director</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function VerificationResult() {
  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10">
      <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-2.5">
        <span className="size-2 rounded-full bg-slate-300" />
        <span className="truncate font-mono text-[11px] text-slate-500">verify.example/c/7Qm2…Xa9</span>
      </div>
      <div className="p-4">
        <div className="flex items-center gap-3 rounded-lg bg-emerald-50 px-3 py-2.5 ring-1 ring-emerald-200">
          <BadgeCheck className="size-5 shrink-0 text-emerald-600" />
          <div>
            <p className="text-sm font-semibold text-emerald-800">Valid certificate</p>
            <p className="text-[11.5px] text-emerald-700">Issued and not revoked</p>
          </div>
        </div>
        <dl className="mt-3 grid gap-2 text-[12.5px]">
          {DETAILS.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4">
              <dt className="text-slate-500">{k}</dt>
              <dd className="text-right font-medium text-slate-800">{v}</dd>
            </div>
          ))}
          <div className="flex justify-between gap-4">
            <dt className="text-slate-500">Reference</dt>
            <dd className="font-mono font-medium text-slate-800">CH-2026-000142</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}

export function VerificationShowcase() {
  return (
    <section aria-labelledby="verification-title" className="relative overflow-hidden py-20 sm:py-28">
      <Container className="grid items-center gap-14 lg:grid-cols-2 lg:gap-16">
        <div>
          <SectionHeading id="verification-title" eyebrow="Verification" title="Proof of achievement in a single scan." align="left">
            A certificate is only as good as the ability to check it. Anyone holding a CertifyHub certificate, or a
            copy of it, can confirm it is genuine in seconds, without contacting the issuer.
          </SectionHeading>

          <ul className="mt-10 grid gap-6">
            {POINTS.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
                  <Icon className="size-5" aria-hidden />
                </span>
                <div>
                  <h3 className="font-semibold text-slate-900">{title}</h3>
                  <p className="mt-1 text-[15px] leading-relaxed text-muted-foreground">{body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <figure>
          <div aria-hidden className="relative isolate sm:pb-44">
            <div className="absolute -inset-x-4 -top-6 bottom-10 -z-10 rounded-[2rem] bg-linear-to-br from-blue-50 via-slate-50 to-emerald-50 sm:-inset-x-6" />
            <CertificatePreview />
            <div className="relative -mt-6 ml-auto w-[min(19rem,92%)] sm:absolute sm:-right-4 sm:bottom-0 sm:mt-0">
              <VerificationResult />
            </div>
          </div>
          <figcaption className="mt-6 text-center text-xs text-muted-foreground lg:text-left">
            Illustrative example with fictional data. The QR graphic is decorative and not scannable.
          </figcaption>
        </figure>
      </Container>
    </section>
  );
}
