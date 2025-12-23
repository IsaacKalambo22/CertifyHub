import { forbidden } from "next/navigation";

export const metadata = { title: "No access", robots: { index: false } };

/**
 * Raises the 403 while this page is prerendered, so it is always served with
 * that status. proxy.ts renders it in place of pages the user may not see.
 */
export default function ForbiddenPage() {
  forbidden();
}
