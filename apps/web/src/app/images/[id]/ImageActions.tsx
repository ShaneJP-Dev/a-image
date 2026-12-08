"use client";
/* What you can do with an image: download, reuse the prompt, share or hide it, report it, delete it. */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, Copy, Download, Flag, Globe, Lock, Sparkles, Trash2 } from "lucide-react";
import { Button, ButtonAnchor, ButtonLink } from "@/components/Button";
import { Dialog, DialogActions } from "@/components/Dialog";
import { api, ApiError } from "@/lib/api";
import { downloadHref } from "@/lib/format";
import { REPORT_REASONS, type ImageView, type ReportReason } from "@/lib/types";
import styles from "./image.module.css";

export function ImageActions({ image, mine, pro, signedIn, shape, inReview }: {
  image: ImageView; mine: boolean; pro: boolean; signedIn: boolean; shape: string; inReview: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [dialog, setDialog] = useState<"report" | "delete" | null>(null);
  const isPublic = image.visibility === "public";

  const createHref = `/create?${new URLSearchParams({ prompt: image.prompt ?? "", shape }).toString()}`;
  const useThisPrompt = (
    <ButtonLink href={signedIn ? createHref : `/sign-in?next=${encodeURIComponent(createHref)}`} variant="secondary" full icon={Sparkles}>
      Use this prompt
    </ButtonLink>
  );

  async function setVisibility(visibility: "public" | "private") {
    setBusy(true);
    setError(null);
    try {
      await api(`/images/${image.id}`, { method: "PATCH", body: { visibility } });
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "That didn't work. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    setError(null);
    try {
      await navigator.clipboard.writeText(image.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 4000);
    } catch {
      setError("Your browser wouldn't let us copy. Open the image and copy its address instead.");
    }
  }

  return (
    <div className={styles.actions}>
      <ButtonAnchor href={downloadHref(image)} download size="xl" full icon={Download}>Download</ButtonAnchor>

      {mine && pro ? (
        isPublic ? (
          <div className={styles.pair}>
            <Button variant="secondary" icon={Lock} onClick={() => setVisibility("private")} pressed={busy}>Make private</Button>
            {useThisPrompt}
          </div>
        ) : (
          <div className={styles.pair}>
            <Button variant="secondary" icon={Globe} onClick={() => setVisibility("public")} pressed={busy}>Share to gallery</Button>
            <Button variant="secondary" icon={copied ? Check : Copy} onClick={copyLink}>{copied ? "Link copied" : "Copy private link"}</Button>
          </div>
        )
      ) : (
        useThisPrompt
      )}

      {mine && (
        <p className={`t-body-m c-secondary ${styles.note}`}>
          {isPublic ? <Globe aria-hidden /> : <Lock aria-hidden />}
          {!isPublic
            ? "Only you can see this image. A private link works for one hour."
            : inReview
              ? "It'll join the public gallery once a moderator approves it."
              : pro ? "It's in the public gallery. Make it private to take it out." : "It's in the public gallery."}
        </p>
      )}

      <p className="visually-hidden" aria-live="polite">{copied ? "Link copied. It works for one hour." : ""}</p>
      {error && <p className="t-label c-danger" role="alert">{error}</p>}

      <div className={styles.quiet}>
        {mine ? (
          <button type="button" className="link-action danger" onClick={() => setDialog("delete")}><Trash2 size={18} aria-hidden />Delete image</button>
        ) : signedIn ? (
          <button type="button" className="link-action" onClick={() => setDialog("report")}><Flag size={18} aria-hidden />Report this image</button>
        ) : (
          <a className="link-action" href={`/sign-in?next=${encodeURIComponent(`/images/${image.id}`)}`}><Flag size={18} aria-hidden />Sign in to report this image</a>
        )}
      </div>

      <ReportDialog open={dialog === "report"} imageId={image.id} onClose={() => setDialog(null)} />
      <DeleteDialog open={dialog === "delete"} imageId={image.id} onClose={() => setDialog(null)} />
    </div>
  );
}

function ReportDialog({ open, imageId, onClose }: { open: boolean; imageId: string; onClose: () => void }) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (!reason) { setError("Choose what's wrong with it."); return; }
    setBusy(true);
    setError(null);
    try {
      await api(`/images/${imageId}/reports`, { method: "POST", body: { reason } });
      setSent(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "We couldn't send your report. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={sent ? "Thanks for telling us" : "Report this image"} labelledBy="report-title">
      {sent ? (
        <>
          <p className="t-body-m c-secondary">A moderator will take a look. If enough people report it, we hide it straight away until then.</p>
          <DialogActions><Button onClick={onClose} icon={Check}>Done</Button></DialogActions>
        </>
      ) : (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <p className="t-body-m c-secondary">What&apos;s wrong with it? A moderator will look at it, and nobody will know it was you.</p>
          <fieldset className={styles.reasons}>
            <legend className="visually-hidden">Reason</legend>
            {REPORT_REASONS.map(([value, label]) => (
              <label key={value} className={styles.reason}>
                <input type="radio" name="reason" value={value} checked={reason === value} onChange={() => { setReason(value); setError(null); }} />
                {label}
              </label>
            ))}
          </fieldset>
          {error && <p className="t-label c-danger" role="alert">{error}</p>}
          <DialogActions>
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="danger" icon={Flag} pressed={busy}>Send report</Button>
          </DialogActions>
        </form>
      )}
    </Dialog>
  );
}

function DeleteDialog({ open, imageId, onClose }: { open: boolean; imageId: string; onClose: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await api(`/images/${imageId}`, { method: "DELETE" });
      router.replace("/my-images");
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "We couldn't delete it. Please try again.");
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Delete this image?" labelledBy="delete-title">
      <p className="t-body-m c-secondary">It&apos;ll be gone for good, including from the gallery. This can&apos;t be undone.</p>
      {error && <p className="t-label c-danger" role="alert">{error}</p>}
      <DialogActions>
        <Button variant="secondary" onClick={onClose} autoFocus>Keep it</Button>
        <Button variant="danger" icon={Trash2} onClick={remove} pressed={busy}>Delete it</Button>
      </DialogActions>
    </Dialog>
  );
}
