/* Small shared pieces: Logo, StatusBadge, QuotaPill, QuotaMeter, ImageCard, Masonry. */
import Link from "next/link";
import { Clock, Crown, Globe, Lock, Sparkles, type LucideIcon } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { imagesLeft, leftLabel, type BadgeStatus } from "@/lib/format";
import type { ImageView, Quota } from "@/lib/types";
import styles from "./ui.module.css";

export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className={styles.logo} aria-label="A-Image home">
      <span className={styles.logoTile}><Sparkles size={18} strokeWidth={2.25} aria-hidden /></span>
      <span className={styles.logoWord} aria-hidden>A-Image</span>
    </Link>
  );
}

const BADGES: Record<BadgeStatus, { icon: LucideIcon; cls: string }> = {
  Public: { icon: Globe, cls: styles.public! },
  Private: { icon: Lock, cls: styles.private! },
  "In review": { icon: Clock, cls: styles.review! },
  Pro: { icon: Crown, cls: styles.pro! },
};
export function StatusBadge({ status }: { status: BadgeStatus }) {
  const { icon: Icon, cls } = BADGES[status];
  return <span className={`${styles.badge} ${cls}`}><Icon aria-hidden strokeWidth={2.25} />{status}</span>;
}

const isLow = (q: Quota) => imagesLeft(q) <= Math.max(2, Math.floor(q.limit * 0.1));

export function QuotaPill({ quota }: { quota: Quota }) {
  const pct = Math.round((imagesLeft(quota) / quota.limit) * 100);
  return (
    <span className={styles.quotaPill} role="status" aria-label={`${leftLabel(quota)}, out of ${quota.limit}`}>
      <span className={styles.long} aria-hidden>{leftLabel(quota)}</span>
      <span className={styles.short} aria-hidden>{leftLabel(quota, true)}</span>
      <span className={`${styles.track} ${isLow(quota) ? styles.low : ""}`} aria-hidden><span style={{ width: `${pct}%` }} /></span>
    </span>
  );
}

export function QuotaMeter({ quota, resetNote }: { quota: Quota; resetNote: ReactNode }) {
  const left = imagesLeft(quota);
  return (
    <div className={styles.meter}>
      <div className={styles.meterTop}>
        <span className="t-heading-s">{leftLabel(quota)}</span>
        <span className="t-caption c-muted">of {quota.limit}</span>
        <span className={`t-caption c-muted ${styles.meterNote}`}>{resetNote}</span>
      </div>
      <div
        className={`${styles.meterTrack} ${isLow(quota) ? styles.low : ""}`}
        role="meter" aria-label="Images left today" aria-valuemin={0} aria-valuemax={quota.limit} aria-valuenow={left}
      >
        <span style={{ width: `${(left / quota.limit) * 100}%` }} />
      </div>
    </div>
  );
}

export function ImageCard({ image, byline, badge, priority }: { image: ImageView; byline?: ReactNode; badge?: BadgeStatus; priority?: boolean }) {
  return (
    <Link href={`/images/${image.id}`} className={styles.card} style={{ aspectRatio: `${image.width} / ${image.height}` }}>
      {/* Plain <img>: files come from the API with signed, short-lived links that an image optimiser can't cache. */}
      <img src={image.url} alt={image.prompt ?? "An image made with A-Image"} width={image.width} height={image.height} loading={priority ? "eager" : "lazy"} decoding="async" />
      {badge && <span className={styles.cardBadge}><StatusBadge status={badge} /></span>}
      {(image.prompt || byline) && (
        <span className={styles.caption} aria-hidden>
          {image.prompt && <span className={styles.captionPrompt}>{image.prompt}</span>}
          {byline && <span className={styles.captionBy}>{byline}</span>}
        </span>
      )}
    </Link>
  );
}

export function Masonry({ children, label, ref }: { children: ReactNode; label: string; ref?: Ref<HTMLUListElement> }) {
  return <ul ref={ref} className={styles.masonry} aria-label={label}>{children}</ul>;
}

export const uiStyles = styles;
