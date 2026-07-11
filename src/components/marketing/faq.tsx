import { ChevronDown } from "lucide-react";
import { Container, SectionHeading } from "./section-heading";

const QUESTIONS: { q: string; a: string }[] = [
  {
    q: "What is CertifyHub?",
    a: "CertifyHub is a platform for managing the certification process after training: participant records, programmes, results, certificate approval and issuance, and public verification of the certificates you issue.",
  },
  {
    q: "Is CertifyHub an online learning platform?",
    a: "No. CertifyHub does not deliver courses or host learning content. Training happens wherever you already run it; CertifyHub manages what comes after, from recording results to issuing and verifying certificates.",
  },
  {
    q: "Who can issue certificates?",
    a: "Only staff with the right permissions within your organisation. Issuance follows an approval step: one officer prepares a batch of eligible participants and a different officer approves it before any certificate is generated.",
  },
  {
    q: "How can certificates be verified?",
    a: "Every certificate has a unique certificate number and a QR code that links to a public verification page. The page shows whether the certificate is valid or has been revoked, along with the details your organisation has chosen to make public.",
  },
  {
    q: "Can participants access their certificates?",
    a: "Yes. Participants will have their own portal where they can see their programmes and published outcomes, and view their certificates.",
  },
  {
    q: "Are certificates downloadable?",
    a: "Yes. Certificates are produced as PDF documents that participants can download, and each one can also be shared through a verifiable achievement link.",
  },
  {
    q: "Can organisations manage their own programmes?",
    a: "Yes. Your staff create and manage your programmes, choose numerical or pass/fail grading for each one, and enrol participants individually or in bulk.",
  },
  {
    q: "Is CertifyHub available today?",
    a: "CertifyHub is in active development and its capabilities are being released in stages. Secure sign-in, participant account registration with email verification and role-based access are available now; participant and programme management, results, certificate issuance and verification follow in upcoming releases.",
  },
];

export function Faq() {
  return (
    <section aria-labelledby="faq" className="py-20 sm:py-28">
      <Container className="grid gap-12 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
        <SectionHeading id="faq" eyebrow="FAQ" title="Questions, answered." align="left">
          What CertifyHub does, what it doesn’t, and where it is today.
        </SectionHeading>

        <div className="divide-y divide-slate-200 border-y border-slate-200">
          {QUESTIONS.map(({ q, a }) => (
            <details key={q} className="group py-1">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 rounded-lg py-4 text-left font-medium text-slate-900 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
                {q}
                <ChevronDown
                  className="size-5 shrink-0 text-slate-400 transition-transform group-open:rotate-180 motion-reduce:transition-none"
                  aria-hidden
                />
              </summary>
              <p className="pr-10 pb-5 text-[15px] leading-relaxed text-muted-foreground">{a}</p>
            </details>
          ))}
        </div>
      </Container>
    </section>
  );
}
