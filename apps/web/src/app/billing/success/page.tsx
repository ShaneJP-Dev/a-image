import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getMe } from "@/lib/server";
import { UpgradeStatus } from "./UpgradeStatus";

export const metadata: Metadata = { title: "Welcome to Pro" };

export default async function BillingSuccess({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await getMe();
  if (!me) redirect("/sign-in?next=/billing/success");
  const fake = (await searchParams).fake_checkout;
  return (
    <div className="page narrow" style={{ maxWidth: 560 }}>
      <div className="panel">
        <UpgradeStatus alreadyPro={me.user.plan === "pro"} fakeCheckout={typeof fake === "string" && process.env.NODE_ENV !== "production" ? fake : undefined} />
      </div>
    </div>
  );
}
