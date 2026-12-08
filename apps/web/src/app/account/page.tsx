import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { QuotaMeter } from "@/components/ui";
import { getMe } from "@/lib/server";
import { DataActions, ProCard, SignOutButton } from "./AccountActions";
import styles from "./account.module.css";

export const metadata: Metadata = { title: "Your account" };

export default async function Account() {
  const me = await getMe();
  if (!me) redirect("/sign-in?next=/account");
  const pro = me.user.plan === "pro";
  return (
    <div className={`page narrow ${styles.account}`}>
      <header className="stack" style={{ "--gap": "8px" } as React.CSSProperties}>
        <h1 className="t-display-l">Your account</h1>
        <p className="t-body-l c-secondary">{me.user.email}</p>
      </header>

      <div className={pro ? styles.single : styles.plans}>
        <section className={`panel ${styles.plan}`} aria-labelledby="plan-title">
          <p className={styles.eyebrow}>Your plan</p>
          <h2 id="plan-title" className="t-heading-m">{pro ? "Pro" : "Free"}</h2>
          <p className="t-body-m c-secondary">
            {pro
              ? `${me.quota.limit} images a day. Your images are private until you share them.`
              : `${me.quota.limit} images a day. Your images are shared in the public gallery.`}
          </p>
          <QuotaMeter quota={me.quota} resetNote="More at midnight UTC" />
        </section>
        {!pro && <ProCard />}
      </div>

      <DataActions />
      <div><SignOutButton /></div>
    </div>
  );
}
