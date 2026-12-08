"use client";
/*
 * A masonry feed with "Show more". Each page gets its own masonry block, so loading more
 * never reshuffles the images someone is already looking at.
 */
import { useRef, useState } from "react";
import { LayoutGrid, RotateCcw } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { badgeFor } from "@/lib/format";
import type { ImageView, Page } from "@/lib/types";
import { Button } from "./Button";
import { RelativeDay } from "./RelativeDay";
import { ImageCard, Masonry } from "./ui";
import styles from "./Feed.module.css";

export function Feed({ endpoint, first, kind, label }: {
  endpoint: "/gallery" | "/me/images";
  first: Page<ImageView>;
  kind: "gallery" | "mine";
  label: string;
}) {
  const [pages, setPages] = useState<ImageView[][]>([first.items]);
  const [cursor, setCursor] = useState(first.nextCursor);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const blocks = useRef<(HTMLUListElement | null)[]>([]);

  async function more() {
    if (!cursor) return;
    setBusy(true);
    setError(null);
    try {
      const next = await api<Page<ImageView>>(`${endpoint}?limit=24&cursor=${encodeURIComponent(cursor)}`);
      const index = pages.length;
      // Skip anything already on screen (a new image can shift the pages while someone scrolls).
      const seen = new Set(pages.flat().map((i) => i.id));
      setPages((p) => [...p, next.items.filter((i) => !seen.has(i.id))]);
      setCursor(next.nextCursor);
      // Keyboard users carry on from the first new image.
      requestAnimationFrame(() => blocks.current[index]?.querySelector("a")?.focus());
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "We couldn't load more images.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.feed}>
      {pages.map((items, p) => items.length > 0 && (
        <Masonry key={p} label={p === 0 ? label : `${label}, more`} ref={(el) => { blocks.current[p] = el; }}>
          {items.map((image, i) => (
            <li key={image.id}>
              <ImageCard
                image={image}
                priority={p === 0 && i < 4}
                badge={kind === "mine" ? badgeFor(image) : undefined}
                byline={kind === "mine" ? <RelativeDay iso={image.createdAt} /> : image.owner ? `by ${image.owner.displayName}` : undefined}
              />
            </li>
          ))}
        </Masonry>
      ))}
      {error && (
        <p className={`t-body-m c-danger ${styles.error}`} role="alert">
          {error}
        </p>
      )}
      {cursor && (
        <div className={styles.more}>
          <Button variant="secondary" icon={error ? RotateCcw : LayoutGrid} onClick={more} pressed={busy}>
            {busy ? "Loading…" : error ? "Try again" : "Show more"}
          </Button>
        </div>
      )}
    </div>
  );
}
