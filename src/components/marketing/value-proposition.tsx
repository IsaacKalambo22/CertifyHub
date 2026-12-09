import { CircleCheck, CircleX } from "lucide-react";
import { Container, SectionHeading } from "./section-heading";

const BEFORE = [
  "Participant details spread across spreadsheets, inboxes and paper forms",
  "Certificates prepared one by one in document templates",
  "No reliable record of who received which certificate, and when",
  "Employers verify credentials by email or phone, if at all",
];

const AFTER = [
  "One organised register of participants, programmes and enrolments",
  "Certificates generated from confirmed results, after an approval step",
  "A permanent issuance history, including revocations and reissues",
  "Anyone can check a certificate instantly through its link or QR code",
];

export function ValueProposition() {
  return (
    <section aria-labelledby="value-title" className="border-y border-slate-200/70 bg-slate-50/70 py-20 sm:py-28">
      <Container>
        <SectionHeading id="value-title" eyebrow="Why CertifyHub" title="Certification shouldn’t depend on spreadsheets and goodwill.">
          Training ends, but the record has to last. CertifyHub brings the work that follows a programme into one
          accountable process, from results to a certificate the world can trust.
        </SectionHeading>

        <div className="mt-14 grid gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-7 sm:p-8">
            <h3 className="text-base font-semibold text-slate-900">The usual way</h3>
            <ul className="mt-5 grid gap-4">
              {BEFORE.map((item) => (
                <li key={item} className="flex gap-3 text-[15px] leading-relaxed text-slate-600">
                  <CircleX className="mt-0.5 size-5 shrink-0 text-slate-400" aria-hidden />
                  {item}
                </li>
              ))}
            </ul>
          </div>

          <div className="relative overflow-hidden rounded-2xl border border-primary/20 bg-white p-7 shadow-lg shadow-primary/5 sm:p-8">
            <div aria-hidden className="absolute inset-x-0 top-0 h-1 bg-linear-to-r from-primary via-blue-500 to-emerald-500" />
            <h3 className="text-base font-semibold text-slate-900">With CertifyHub</h3>
            <ul className="mt-5 grid gap-4">
              {AFTER.map((item) => (
                <li key={item} className="flex gap-3 text-[15px] leading-relaxed text-slate-700">
                  <CircleCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Container>
    </section>
  );
}
