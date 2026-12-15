# Common-password list

`PwnedPasswordsTop100k.txt` is the UK National Cyber Security Centre's list of the 100,000 most common passwords in the Have I Been Pwned "Pwned Passwords" data set. CertifyHub rejects these as new passwords (see `src/infrastructure/security/common-passwords.ts`).

| | |
| --- | --- |
| Publisher | National Cyber Security Centre (NCSC), UK |
| Data | Pwned Passwords by Troy Hunt, <https://haveibeenpwned.com> |
| Original URL | <https://www.ncsc.gov.uk/static-assets/documents/PwnedPasswordsTop100k.txt> (withdrawn by NCSC; 404 since July 2025) |
| Retrieved from | <https://web.archive.org/web/20230722175555id_/https://www.ncsc.gov.uk/static-assets/documents/PwnedPasswordsTop100k.txt> |
| Retrieved on | 2026-12-15 |
| Size | 937,493 bytes, CRLF line endings |
| SHA-256 | `f68c289c93bbaefd6f6700c7ba3035077ffe4d402b571708ff595258f2d93e15` |
| SHA-1 (base32) | `QVGLE6ZSRPQAUJ2EHW24I5MHAXVTRMLI`: the digest the Internet Archive recorded for captures of the live NCSC URL between 2022 and June 2025 |
| Changes made | None. The file is byte-for-byte as published, including NCSC's notice at the top |

## Licence and attribution

NCSC website content is Crown copyright and, unless stated otherwise, reusable under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/) ([NCSC terms and conditions](https://www.ncsc.gov.uk/section/about-this-website/terms-and-conditions), read 2026-12-15). The file itself carries no separate licence statement. Have I Been Pwned states that Pwned Passwords has no licensing or attribution requirements ([API documentation](https://haveibeenpwned.com/API/v3), read 2026-12-15).

> Contains public sector information licensed under the Open Government Licence v3.0. Source: National Cyber Security Centre, using Pwned Passwords data from Have I Been Pwned.

**Why not the SecLists copy?** `100k-most-used-passwords-NCSC.txt` in the MIT-licensed SecLists repository derives from this file but has been edited (entries removed and de-duplicated, 99,840 left). SecLists' MIT licence covers that project's own work, not NCSC's. We use the original.

## What this does and doesn't do

The list stops predictable passwords. It is a small sample of known breached passwords: a password that passes the check may still have appeared in a breach.

The list contains offensive words, because people use them as passwords.

## Updating

Replace the file deliberately: record the new source, date and hash here, and update the hash in `tests/unit/common-passwords.test.ts`.
