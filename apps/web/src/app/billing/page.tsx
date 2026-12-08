import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Crown, ImageIcon, Sparkles } from "lucide-react";
import { ButtonLink } from "@/components/Button";
import { Body, Outcome } from "@/components/Outcome";
import { getMe } from "@/lib/server";
import { ProCard } from "../account/AccountActions";

export const metadata: Metadata = { title: "Go Pro" };

/** Where "Go Pro" buttons lead, and where checkout sends people back if they cancel. */
export default async function Billing() {
  const me = await getMe();
  if (!me) redirect("/sign-in?next=/billing");
  return (
    <div className="page narrow stack" style={{ "--gap": "28px", maxWidth: 640 } as React.CSSProperties}>
      {me.user.plan === "pro" ? (
        <div className="panel">
          <Outcome as="h1" tone="pro" icon={Crown} title="You're on Pro"
            actions={<>
              <ButtonLink href="/create" icon={Sparkles}>Make an image</ButtonLink>
              <ButtonLink href="/my-images" variant="secondary" icon={ImageIcon}>See my images</ButtonLink>
            </>}>
            <Body>{me.quota.limit} images a day, private until you share them.</Body>
          </Outcome>
        </div>
      ) : (
        <>
          <p className="t-body-l c-secondary">
            You&apos;re on the free plan: {me.quota.limit} images a day, shared in the public gallery. Nothing is charged until you confirm on the next page.
          </p>
          <ProCard headingLevel={1} />
        </>
      )}
    </div>
  );
}
