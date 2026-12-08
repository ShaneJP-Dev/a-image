import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { RotateCcw, ShieldCheck, WifiOff } from "lucide-react";
import { ButtonLink } from "@/components/Button";
import { Body, Outcome } from "@/components/Outcome";
import { getMe, serverApi } from "@/lib/server";
import type { ReviewItem } from "@/lib/types";
import { ReviewQueue } from "./ReviewQueue";

export const metadata: Metadata = { title: "Review queue", robots: { index: false } };

export default async function Review() {
  const me = await getMe();
  if (!me) redirect("/sign-in?next=/review");
  if (me.user.role !== "admin") notFound();
  const res = await serverApi<{ items: ReviewItem[] }>("/v1/admin/review");
  return (
    <div className="page narrow stack" style={{ "--gap": "28px", maxWidth: 1200 } as React.CSSProperties}>
      {res.ok ? (
        <ReviewQueue initial={res.data.items} selfId={me.user.id} />
      ) : (
        <div className="panel">
          <Outcome as="h1" tone="neutral" icon={WifiOff} title="We couldn't load the review queue"
            actions={<ButtonLink href="/review" icon={RotateCcw}>Try again</ButtonLink>}>
            <Body>Something went wrong on our side. Nothing has been approved or removed.</Body>
          </Outcome>
        </div>
      )}
      <p className="t-caption c-muted row" style={{ "--gap": "8px" } as React.CSSProperties}>
        <ShieldCheck aria-hidden size={16} />Only moderators can see this page.
      </p>
    </div>
  );
}
