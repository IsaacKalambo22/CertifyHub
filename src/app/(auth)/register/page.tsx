import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/layouts/auth-shell";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = {
  title: "Create an account",
  description: "Create a CertifyHub account to view and share your certificates.",
};

export default function RegisterPage() {
  return (
    <AuthShell
      wide
      title="Create an account"
      description="For participants: see your programmes and certificates in one place."
      footer={
        <>
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <RegisterForm />
    </AuthShell>
  );
}
