"use client";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { ArrowRight, Mail } from "lucide-react";
import { Button } from "@/components/Button";
import { ApiError, signIn } from "@/lib/api";
import styles from "./sign-in.module.css";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SignInForm({ next }: { next: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const ids = { input: useId(), error: useId() };

  async function submit() {
    const value = email.trim();
    if (!EMAIL.test(value)) {
      setError("Enter your email address, like name@example.com.");
      input.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signIn(value);
      router.replace(next);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "We couldn't sign you in. Please try again.");
      setBusy(false);
      input.current?.focus();
    }
  }

  return (
    <form className={styles.form} onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
      <label htmlFor={ids.input} className="t-label">Your email</label>
      <div className={styles.field} data-invalid={error ? true : undefined}>
        <Mail aria-hidden size={20} strokeWidth={2} />
        <input
          ref={input}
          id={ids.input}
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => { setEmail(e.target.value); if (error) setError(null); }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? ids.error : undefined}
          required
        />
      </div>
      {error && <p id={ids.error} className="t-label c-danger" role="alert">{error}</p>}
      <Button type="submit" size="xl" full icon={ArrowRight} pressed={busy}>{busy ? "Signing you in…" : "Continue"}</Button>
    </form>
  );
}
