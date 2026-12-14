"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, Crown, Download, LogOut, Trash2 } from "lucide-react";
import { Button, ButtonAnchor } from "@/components/Button";
import { Dialog, DialogActions } from "@/components/Dialog";
import { api, ApiError, signOut } from "@/lib/api";
import styles from "./account.module.css";

const PERKS = ["200 images a day", "Private by default: share only the ones you choose", "Cancel any time"];

/** Starts checkout and sends the browser to the payment page. */
export function useUpgrade() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function upgrade() {
    setBusy(true);
    setError(null);
    try {
      const { url } = await api<{ url: string }>("/billing/checkout", { method: "POST" });
      window.location.assign(url);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "We couldn't start the upgrade. Please try again.");
      setBusy(false);
    }
  }
  return { upgrade, busy, error };
}

export function ProCard({ headingLevel = 2 }: { headingLevel?: 1 | 2 }) {
  const { upgrade, busy, error } = useUpgrade();
  const H = headingLevel === 1 ? "h1" : "h2";
  return (
    <section className={`panel ${styles.pro}`} aria-labelledby="pro-title">
      <div className="row" style={{ "--gap": "10px" } as React.CSSProperties}>
        <span className={styles.proTile} aria-hidden><Crown size={20} strokeWidth={2.25} /></span>
        <H id="pro-title" className="t-heading-m">Go Pro</H>
      </div>
      <ul className={styles.perks}>
        {PERKS.map((p) => <li key={p}><Check aria-hidden size={18} strokeWidth={2.5} />{p}</li>)}
      </ul>
      <Button variant="pro" size="xl" full icon={Crown} onClick={upgrade} pressed={busy}>{busy ? "Opening checkout…" : "Upgrade to Pro"}</Button>
      {error && <p className="t-label c-danger" role="alert">{error}</p>}
    </section>
  );
}

export function DataActions() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function deleteAccount() {
    setBusy(true);
    setError(null);
    try {
      await api("/me", { method: "DELETE" });
      await signOut();
      router.replace("/");
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "We couldn't delete your account. Please try again.");
      setBusy(false);
    }
  }

  return (
    <section className={`panel ${styles.data}`} aria-labelledby="data-title">
      <h2 id="data-title" className="t-heading-m">Your data</h2>
      <p className="t-body-m c-secondary">
        Download everything we keep about you, or delete your account and every image you&apos;ve made. Deleting can&apos;t be undone.
      </p>
      <div className="row">
        <ButtonAnchor href="/api/v1/me/export" download="a-image-export.json" variant="secondary" icon={Download}>Download my data</ButtonAnchor>
        <button type="button" className="link-action danger" onClick={() => setOpen(true)}><Trash2 size={18} aria-hidden />Delete my account</button>
      </div>
      <Dialog open={open} onClose={() => setOpen(false)} title="Delete your account?" labelledBy="delete-account-title">
        <p className="t-body-m c-secondary">
          This deletes your account and every image you&apos;ve made, for good. If you&apos;re on Pro, cancel your subscription first.
        </p>
        {error && <p className="t-label c-danger" role="alert">{error}</p>}
        <DialogActions>
          <Button variant="secondary" onClick={() => setOpen(false)} autoFocus>Keep my account</Button>
          <Button variant="danger" icon={Trash2} onClick={deleteAccount} pressed={busy}>Delete everything</Button>
        </DialogActions>
      </Dialog>
    </section>
  );
}

export function SignOutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button variant="secondary" icon={LogOut} pressed={busy} onClick={async () => {
      setBusy(true);
      await signOut();
      router.replace("/");
      router.refresh();
    }}>Sign out</Button>
  );
}
