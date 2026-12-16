# CertifyHub — Product Requirements

Status: **Confirmed** · Version 1.0 · 2026-12-10

CertifyHub is a web platform for managing participants, externally delivered training programmes, assessment results, certificate issuance and public verification of digital credentials.

It is **not** a course delivery platform. It manages the credential lifecycle: registration → enrolment → results → approval → issuance → publication → verification.

> **Business promise:** an organisation can manage its certification process from participant registration to independently verifiable digital certificates, without building or maintaining its own certificate infrastructure.

---

## 1. Confirmed product decisions

| Decision             | Direction                                                  |
| -------------------- | ---------------------------------------------------------- |
| Registration         | Self-registration **and** administrator registration/import |
| Results              | Numerical marks and pass/fail, configurable per programme  |
| Organisation         | Single organisation initially; schema is tenant-ready      |
| Certificate issuance | Mandatory administrator approval                            |
| Participant access   | Public achievement pages and a private dashboard            |
| Training delivery    | External — no LMS functionality                             |
| Application          | Web-first, mobile-ready architecture                        |

## 2. Objectives

1. Eliminate manual certificate creation.
2. Reduce errors in participant registration and result processing.
3. Support bulk operations for large participant groups.
4. Issue certificates only after authorised approval.
5. Make every issued certificate independently verifiable.
6. Give participants convenient access to their achievements.
7. Keep a reliable historical record of certification activity.
8. Lay the foundation for multi-organisation SaaS.

### Out of scope for the MVP

Course hosting/delivery, video and learning material, assignments and online exams, payments and subscription billing, native mobile apps, blockchain storage, AI grading, third-party LMS integrations.

## 3. Users and roles

| Role                    | Responsibility                             |
| ----------------------- | ------------------------------------------ |
| `SUPER_ADMIN`           | Full application access                    |
| `ADMIN`                 | Organisation administration                |
| `PROGRAMME_MANAGER`     | Programmes and enrolments                  |
| `REGISTRAR`             | Participant registration and imports       |
| `RESULTS_OFFICER`       | Results uploads and management             |
| `CERTIFICATION_OFFICER` | Certificate review and issuance            |
| `PARTICIPANT`           | Own account, programmes and certificates   |

Roles are bundles of permissions. Code checks **permissions**, never role names (see [SECURITY.md](SECURITY.md#2-authorisation)).

## 4. Core journeys

Detailed step-by-step flows and state machines live in [WORKFLOWS.md](WORKFLOWS.md).

- **A — Programme creation:** admin creates a programme, configures grading and template, publishes it.
- **B — Participant registration:** self-registration or admin create/import; enrolment into a programme.
- **C — Results:** training happens externally; results officer downloads a template, uploads results, the system validates and matches them, an authorised user confirms the batch.
- **D — Issuance:** system lists eligible enrolments, a preparer builds an issuance batch, a *different* certification officer approves it, the system renders PDFs and publishes certificates, participants are notified.
- **E — Verification:** anyone scans the QR code or opens the link and sees the certificate's current status and approved public details.

## 5. Functional requirements

### 5.1 Identity and authentication

- Email + password registration, login, logout.
- Password visibility toggle (Eye/EyeOff) that keeps native password-field behaviour.
- Forgot password / reset password with expiring single-use tokens.
- Email verification.
- Account activation and deactivation.
- Admins can create accounts, invite users by email, and create participant records **without** login accounts.
- Participants can later **claim** an existing participant record (matched by verified email or an invitation/claim token).
- Importing a participant who already has an account must not create a duplicate account.

**Acceptance criteria**

- Unauthenticated or unauthorised users cannot reach protected admin pages or actions.
- A participant cannot read another participant's private records.
- Every Server Action independently checks authentication and authorisation.
- Hiding a button is never an access-control mechanism.
- A deactivated user loses access immediately, including through an existing session.

### 5.2 Participants

| Field              | Rule                              |
| ------------------ | --------------------------------- |
| Participant number | System generated, unique per org  |
| First name         | Required                          |
| Middle name        | Optional                          |
| Last name          | Required                          |
| Email              | Optional, unique per org when set |
| Phone              | Optional                          |
| Gender             | Optional                          |
| Date of birth      | Optional                          |
| Nationality        | Optional                          |
| Address            | Optional                          |
| Profile photo      | Optional                          |
| Linked user        | Optional                          |
| Status             | `ACTIVE` / `INACTIVE` / `ARCHIVED` |

National ID numbers and similar sensitive data are not collected. Gender, date of birth, nationality and address are shown only to staff with `participants.update`.

**Possible duplicates.** The participant number and the email (ignoring case) are unique in the organisation. The same name and date of birth, or the same last name and phone number, give a warning: staff either use the existing record or save with a reason, which is audited. Records are never merged automatically.

Operations: create, edit, view profile, search/filter, bulk import, bulk enrol, export, view programme history, view certificate history, activate/deactivate.

A participant record exists independently of a login account.

### 5.3 Programmes

A programme is an externally delivered course, workshop, assessment or certification activity.

Fields: code (unique per org), title, description, provider, start date, end date, registration deadline, completion date, capacity (empty: unlimited), delivery mode (in person, online or blended), location, grading configuration, certificate template, self-enrolment flag, status.

Status: `DRAFT → PUBLISHED → IN_PROGRESS → COMPLETED → ARCHIVED`. A programme cannot be archived while an issuance batch is incomplete.

### 5.4 Enrolments

- A participant may enrol in many programmes.
- Fields: enrolment number, participant, programme, registration date, source (`SELF`, `ADMIN`, `IMPORT`), status. There is one status; the assessment outcome comes from the result (M4).
- Status: `REGISTERED`, `ENROLLED`, `IN_PROGRESS`, `COMPLETED`, `WITHDRAWN`, `CANCELLED`.
- Self-enrolment only into `PUBLISHED` programmes with self-enrolment enabled and before the registration deadline. It starts as `REGISTERED`; staff confirm it.
- Account registration and programme registration are separate operations.

### 5.5 Results

Each programme has exactly one grading mode.

- **NUMERICAL:** minimum, maximum and passing score; optional grade boundaries; decimal precision. Outcome is calculated by the server.
- **PASS_FAIL:** outcome entered or imported directly.

Results import: select programme → download template → upload CSV/XLSX → map columns → preview → validate references, ranges, duplicates → review unmatched → confirm → lock the batch.

Matching uses participant number first, then email. **Never** names alone.

Imported results start as `DRAFT` and become `CONFIRMED` only through an authorised confirmation. Corrections create a new version with a reason; history is never overwritten.

### 5.6 Certificates

Fields: certificate number, verification token, public (share) token, participant, programme, issue date, completion date, template + version, status, current PDF version, issued by, issuance batch, predecessor (for reissues).

Lifecycle and generation rules: see [WORKFLOWS.md §5](WORKFLOWS.md#5-certificate-issuance).

- Passing does not issue a certificate. Eligible enrolments enter a certification queue.
- An authorised certification officer approves the batch; the preparer cannot approve their own batch.
- If an underlying result changes after approval but before issuance, the affected item's approval is invalidated.
- A failed PDF render never yields a certificate that appears issued; failures are retryable per item.

### 5.7 Verification (`/verify/[token]`)

Public, no login. Returns one of:

| Status      | Message               |
| ----------- | --------------------- |
| `ISSUED`    | Authentic certificate |
| `REVOKED`   | Certificate revoked   |
| `EXPIRED`   | Certificate expired   |
| `NOT_FOUND` | Certificate not found |

Only organisation-approved public fields are shown (configurable: holder name, programme, dates, issuer). The QR code encodes only the canonical verification URL. A QR code is a pointer, not proof.

Every verification request is counted (not QR generations).

### 5.8 Participant portal

Sections: overview, my programmes, my results (if published), my certificates, profile, account settings.

Participants can view enrolments and published outcomes, download certificates, open and copy achievement links, share to LinkedIn (standard share URL only), and request corrections to personal details. They cannot edit results or certificates.

### 5.9 Achievement pages (`/credentials/[token]`)

Shareable page per certificate: achievement title, holder, issuer, completion and issue dates, certificate reference, verification link, download (if permitted), Open Graph metadata. Participants can opt out where organisation policy allows. Opting out does **not** affect verification.

## 6. Bulk import

One reusable import engine for participants, enrolments and results. Pipeline, statuses and rules: [WORKFLOWS.md §3](WORKFLOWS.md#3-import-pipeline).

## 7. Business rules (invariants)

Every rule must have automated tests.

| ID     | Rule                                                                       |
| ------ | -------------------------------------------------------------------------- |
| BR-001 | Every participant has a unique participant number (per organisation).      |
| BR-002 | A participant may exist without a login account.                           |
| BR-003 | A participant can have multiple enrolments.                                |
| BR-004 | No duplicate *active* enrolments of one participant in one programme.      |
| BR-005 | A programme has exactly one grading mode.                                  |
| BR-006 | Numerical scores respect the configured range.                             |
| BR-007 | Certificate eligibility is calculated on the server.                       |
| BR-008 | Only authorised users can approve issuance.                                |
| BR-009 | No certificate is issued without an approved issuance record.              |
| BR-010 | Each certificate number is unique.                                         |
| BR-011 | Each verification token is unique.                                         |
| BR-012 | Revoked certificates are never presented as valid.                         |
| BR-013 | Issued certificate history is preserved.                                   |
| BR-014 | A reissue keeps a link to the original certificate.                        |
| BR-015 | Public verification exposes no private participant information.            |
| BR-016 | Every important administrative operation is audited.                       |
| BR-017 | Imports never silently overwrite official records.                         |
| BR-018 | Every organisation-owned record is scoped to its organisation.             |
| BR-019 | The preparer of an issuance batch cannot approve it (default policy).      |
| BR-020 | A result change after approval invalidates the affected issuance approval. |

## 8. Reporting

**Dashboard:** total/active participants; total/ongoing/completed programmes; enrolments; pending results; eligible awaiting certification; certificates awaiting approval; issued; revoked; verification requests.

**Reports** (CSV and XLSX export): participants, enrolments, results, certification, verification, imports, audit — each with the filters in the blueprint.

## 9. Non-functional requirements

| Category        | Target                                                         |
| --------------- | -------------------------------------------------------------- |
| Performance     | Common dashboard/directory operations < 2 s under normal load  |
| Scalability     | Large participant databases and bulk operations                |
| Accessibility   | WCAG 2.2 AA                                                    |
| Responsiveness  | Desktop, tablet and mobile browsers                            |
| Security        | Least privilege, server-side authorisation                     |
| Reliability     | Transactional issuance, recoverable background operations      |
| Data integrity  | Constraints, unique identifiers, audit history                 |
| Portability     | Docker deployment, S3-compatible storage                       |

These are engineering targets, confirmed only by testing.

## 10. Operational defaults

| Area                    | Default                                                   |
| ----------------------- | --------------------------------------------------------- |
| Participant email       | Optional for admin-created records                        |
| Participant number      | Generated (`P-000001` style, per organisation)            |
| Certificate number      | Configurable prefix + year + sequence (`CH-2026-000001`)  |
| Certificate expiry      | None by default; optional per programme                   |
| Public verification     | Enabled for issued certificates                           |
| Achievement publication | Participant preference, subject to organisation policy    |
| Results correction      | Authorised, versioned, with reason                        |
| Reissuance              | New certificate number linked to the original             |
| Approval                | A different user from the batch preparer                  |
| Self-enrolment          | Per-programme setting                                     |
| Email notifications     | Invitation and certificate-issued                         |
| Organisation            | One seeded organisation                                   |
| Import side effects     | No login account or invitation unless explicitly selected |

## 11. MVP acceptance checklist

- [ ] Admins can create and manage programmes.
- [ ] Participants can register themselves.
- [ ] Admins can register participants individually.
- [ ] CSV and Excel imports work with validation and error reports.
- [ ] Participants can be enrolled in programmes.
- [ ] Numerical and pass/fail results are supported.
- [ ] Results can be imported and corrected with audit history.
- [ ] Eligibility is calculated correctly.
- [ ] Issuance requires authorised approval.
- [ ] Certificates are generated as professional PDFs.
- [ ] Every certificate has a unique reference and QR code.
- [ ] Public verification works without login.
- [ ] Revoked certificates show their correct status.
- [ ] Participants can download and share achievements.
- [ ] Role and permission boundaries are tested.
- [ ] Critical operations are audited.
- [ ] Production backup and recovery procedures are documented.

Critical end-to-end scenarios are listed in [ARCHITECTURE.md §9](ARCHITECTURE.md#9-testing-strategy).
