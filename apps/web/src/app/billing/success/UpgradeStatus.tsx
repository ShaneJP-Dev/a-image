"use client";
/*
 * After checkout the plan changes when the payment provider's webhook arrives, which can take a
 * few seconds. This waits for it. In development the pretend checkout sends that webhook from here.
 */
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Clock, Crown, ImageIcon, RotateCcw, Sparkles } from "lucide-react";
import { ButtonLink } from "@/components/Button";
import { Body, Outcome } from "@/components/Outcome";
import { api } from "@/lib/api";
import type { Me } from "@/lib/types";

export function UpgradeStatus({ alreadyPro, fakeCheckout }: { alreadyPro: boolean; fakeCheckout?: string }) {
  const router = useRouter();
  const [state, setState] = useState<"waiting" | "pro" | "slow">(alreadyPro ? "pro" : "waiting");
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (alreadyPro) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const started = Date.now();
    (async () => {
      if (fakeCheckout) {
        await fetch("/api/dev/fake-checkout", {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ userId: fakeCheckout }),
        }).catch(() => undefined);
      }
      const check = async () => {
        if (stopped) return;
        const me = await api<Me>("/me").catch(() => null);
        if (me?.user.plan === "pro") { setState("pro"); router.refresh(); return; }
        if (Date.now() - started > 30_000) { setState("slow"); return; }
        timer = setTimeout(check, 1500);
      };
      await check();
    })();
    return () => { stopped = true; clearTimeout(timer); };
  }, [alreadyPro, fakeCheckout, router]);

  useEffect(() => { if (state !== "waiting") heading.current?.focus(); }, [state]);

  if (state === "pro") {
    return (
      <Outcome as="h1" tone="pro" icon={Crown} title="Welcome to Pro" headingRef={heading}
        actions={<>
          <ButtonLink href="/create" size="xl" icon={Sparkles}>Make an image</ButtonLink>
          <ButtonLink href="/my-images" variant="secondary" icon={ImageIcon}>See my images</ButtonLink>
        </>}>
        <Body>You can now make 200 images a day, and new images stay private until you share them.</Body>
      </Outcome>
    );
  }
  if (state === "slow") {
    return (
      <Outcome as="h1" tone="review" icon={Clock} title="Your payment is still coming through" headingRef={heading}
        actions={<ButtonLink href="/billing/success" icon={RotateCcw}>Check again</ButtonLink>}>
        <Body>This usually takes a few seconds. If your plan hasn&apos;t changed in a few minutes, contact us and we&apos;ll sort it out. You won&apos;t be charged twice.</Body>
      </Outcome>
    );
  }
  return (
    <Outcome as="h1" tone="pro" icon={Clock} title="Switching on Pro…">
      <Body>Your payment went through. We&apos;re updating your account; this takes a few seconds.</Body>
      <p className="visually-hidden" aria-live="polite">Switching on Pro</p>
    </Outcome>
  );
}
