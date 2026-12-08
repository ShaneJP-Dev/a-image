"use client";
/* The moderator's queue: why each image is here, and Approve / Remove / Suspend. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, CircleCheck, EyeOff, Flag, Lock, ShieldCheck, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/Button";
import { Dialog, DialogActions } from "@/components/Dialog";
import { Body, Outcome } from "@/components/Outcome";
import { RelativeDay } from "@/components/RelativeDay";
import { api, ApiError } from "@/lib/api";
import { REPORT_REASONS, type ReviewItem } from "@/lib/types";
import styles from "./review.module.css";

const REASON_LABEL = new Map<string, string>(REPORT_REASONS.map(([v, l]) => [v, l.toLowerCase()]));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function ReviewQueue({ initial, selfId }: { initial: ReviewItem[]; selfId: string }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<{ id: string; text: string } | null>(null);
  const [suspend, setSuspend] = useState<ReviewItem | null>(null);

  async function decide(item: ReviewItem, decision: "approve" | "remove") {
    setBusy(`${item.image.id}:${decision}`);
    setError(null);
    try {
      await api(`/admin/images/${item.image.id}/decision`, { method: "POST", body: { decision } });
      const left = items.filter((i) => i.image.id !== item.image.id);
      setItems(left);
      setMessage(`${decision === "approve" ? "Approved" : "Removed"}. ${left.length ? `${plural(left.length, "image")} left.` : "The queue is clear."}`);
    } catch (e) {
      setError({ id: item.image.id, text: e instanceof ApiError ? e.message : "That didn't go through. Please try again." });
    } finally {
      setBusy(null);
    }
  }

  async function suspendOwner(item: ReviewItem) {
    setBusy(`${item.image.id}:suspend`);
    setError(null);
    try {
      await api(`/admin/users/${item.owner.id}/ban`, { method: "POST" });
      // Their images leave the gallery, so their other queue entries are settled too.
      const left = items.filter((i) => i.owner.id !== item.owner.id);
      setItems(left);
      setMessage(`${item.owner.displayName} is suspended. ${left.length ? `${plural(left.length, "image")} left.` : "The queue is clear."}`);
      setSuspend(null);
      router.refresh();
    } catch (e) {
      setError({ id: item.image.id, text: e instanceof ApiError ? e.message : "That didn't go through. Please try again." });
      setSuspend(null);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <header className="header">
        <div className="stack" style={{ "--gap": "8px" } as React.CSSProperties}>
          <h1 className="t-display-l">Review queue</h1>
          <p className="t-body-l c-secondary">
            {items.length ? `${plural(items.length, "image is", "images are")} waiting. ` : ""}
            Approve puts an image back in the gallery; Remove takes it down for good.
          </p>
        </div>
        <span className="chip"><ShieldCheck aria-hidden size={16} color="var(--color-text-accent)" />Moderator</span>
      </header>

      <p className="visually-hidden" aria-live="polite">{message}</p>

      {items.length === 0 ? (
        <div className="panel">
          <Outcome tone="accent" icon={CircleCheck} title="All clear">
            <Body>Nothing is waiting for review. Flagged images and reported ones will show up here.</Body>
          </Outcome>
        </div>
      ) : (
        <ul className={styles.list}>
          {items.map((item) => {
            const { image } = item;
            const labels = (image.moderation?.labels ?? []).filter((l) => l !== "user_reports");
            const hidden = (image.moderation?.labels ?? []).includes("user_reports");
            const reasons = item.reasons.map((r) => REASON_LABEL.get(r) ?? r).join(", ");
            const titleId = `item-${image.id}`;
            return (
              <li key={image.id} className={`panel ${styles.item}`}>
                <Link href={`/images/${image.id}`} className={styles.thumb} aria-label={`Open image: ${image.prompt ?? "untitled"}`}>
                  <img src={image.url} alt="" width={image.width} height={image.height} loading="lazy" />
                </Link>
                <div className={styles.info}>
                  <h2 id={titleId} className="t-heading-s">{image.prompt ?? "No prompt saved"}</h2>
                  <p className="t-caption c-muted">by {item.owner.displayName} · <RelativeDay iso={image.createdAt} /></p>
                  <div className={styles.chips}>
                    {labels.length > 0 && (
                      <span className="chip"><TriangleAlert aria-hidden size={16} color="var(--color-status-review)" />Image check unsure: {labels.join(", ").replace(/_/g, " ")}</span>
                    )}
                    {item.openReports > 0 && (
                      <span className="chip"><Flag aria-hidden size={16} color="var(--color-text-danger)" />{plural(item.openReports, "report")}: {reasons}</span>
                    )}
                    {hidden && <span className="chip"><EyeOff aria-hidden size={16} />Hidden from gallery</span>}
                  </div>
                  {error?.id === image.id && <p className="t-label c-danger" role="alert">{error.text}</p>}
                </div>
                <div className={styles.decide}>
                  <Button icon={Check} full onClick={() => decide(item, "approve")} pressed={busy === `${image.id}:approve`} disabled={!!busy && busy !== `${image.id}:approve`}>Approve</Button>
                  <Button variant="danger" icon={X} full onClick={() => decide(item, "remove")} pressed={busy === `${image.id}:remove`} disabled={!!busy && busy !== `${image.id}:remove`}>Remove</Button>
                  {item.owner.id !== selfId && (
                    <button type="button" className="link-action" onClick={() => setSuspend(item)}><Lock aria-hidden size={16} />Suspend user</button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={!!suspend} onClose={() => setSuspend(null)} title={`Suspend ${suspend?.owner.displayName ?? "this user"}?`} labelledBy="suspend-title">
        <p className="t-body-m c-secondary">
          They won&apos;t be able to make or report images, and all their images leave the gallery. Their account email is {suspend?.owner.email}.
        </p>
        <DialogActions>
          <Button variant="secondary" onClick={() => setSuspend(null)} autoFocus>Cancel</Button>
          <Button variant="danger" icon={Lock} onClick={() => suspend && suspendOwner(suspend)} pressed={!!suspend && busy === `${suspend.image.id}:suspend`}>Suspend</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
