import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { Logo } from "@/components/ui";
import { getMe, safeNext } from "@/lib/server";
import { SignInForm } from "./SignInForm";
import styles from "./sign-in.module.css";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignIn({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const next = safeNext((await searchParams).next);
  if (await getMe()) redirect(next);
  return (
    <div className="page">
      <div className={`panel ${styles.card}`}>
        <Logo />
        <h1 className="t-display-l">Sign in to start creating</h1>
        <p className="t-body-l c-secondary">Use your email. New here? We&apos;ll make your free account as you go.</p>
        <SignInForm next={next} />
        <p className={`t-caption c-secondary ${styles.note}`}>
          <ShieldCheck aria-hidden size={18} strokeWidth={2.25} />
          Free images are shared in the public gallery after they pass our safety checks.
        </p>
      </div>
    </div>
  );
}
