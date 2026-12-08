import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Clock, RectangleHorizontal, RectangleVertical, ShieldCheck, Square } from "lucide-react";
import { StatusBadge } from "@/components/ui";
import { badgeFor, madeOn, shapeOf } from "@/lib/format";
import { getMe, serverApi } from "@/lib/server";
import type { ImageView } from "@/lib/types";
import { ImageActions } from "./ImageActions";
import styles from "./image.module.css";

type Props = { params: Promise<{ id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const getImage = cache(async (id: string) => (UUID.test(id) ? serverApi<{ image: ImageView }>(`/v1/images/${id}`) : null));
const SHAPE_ICONS = { square: Square, wide: RectangleHorizontal, tall: RectangleVertical } as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const res = await getImage((await params).id);
  if (!res?.ok) return { title: "Image not found" };
  const { image } = res.data;
  const prompt = image.prompt ?? "An image";
  return {
    title: prompt.length > 60 ? `${prompt.slice(0, 57)}…` : prompt,
    // Only images in the public gallery should ever show up in search results.
    robots: image.visibility === "public" && (!image.moderation || image.moderation.status === "approved") ? undefined : { index: false },
  };
}

export default async function ImagePage({ params }: Props) {
  const { id } = await params;
  const [me, res] = await Promise.all([getMe(), getImage(id)]);
  if (!res) notFound();
  if (!res.ok) {
    if (res.status === 404 || res.status === 403) notFound();
    throw new Error("Couldn't load this image.");
  }
  const { image } = res.data;
  const mine = !!me && image.owner?.id === me.user.id;
  const shape = shapeOf(image.width, image.height);
  const ShapeIcon = SHAPE_ICONS[shape.slug];
  const status = image.moderation ? badgeFor(image) : "Public";
  const inReview = status === "In review";
  const name = mine ? "You" : image.owner?.displayName ?? "Someone";

  return (
    <div className={`page ${styles.layout}`}>
      <div className={`panel ${styles.stage}`}>
        <img src={image.url} alt={image.prompt ?? "An image made with A-Image"} width={image.width} height={image.height} fetchPriority="high" />
      </div>

      <aside className={styles.side} aria-label="About this image">
        <div className={styles.owner}>
          <span className={styles.avatar} aria-hidden>{name.charAt(0).toUpperCase()}</span>
          <div className="grow">
            <p className="t-heading-s">{name}</p>
            <p className="t-caption c-muted">Made <time dateTime={image.createdAt}>{madeOn(image.createdAt)}</time></p>
          </div>
          <StatusBadge status={status} />
        </div>

        <div className={styles.prompt}>
          <h1>
            <span className={styles.promptLabel}>Prompt</span>
            <span className="t-heading-s">{image.prompt ?? "No prompt saved"}</span>
          </h1>
        </div>

        <dl className={styles.facts}>
          <div><dt><ShapeIcon aria-hidden />Shape</dt><dd>{shape.name}</dd></div>
          <div>
            <dt>{inReview ? <Clock aria-hidden className={styles.review} /> : <ShieldCheck aria-hidden className={styles.passed} />}Safety</dt>
            <dd>{inReview ? "Waiting for a moderator" : "Passed all three checks"}</dd>
          </div>
        </dl>

        <ImageActions image={image} mine={mine} pro={me?.user.plan === "pro"} signedIn={!!me} shape={shape.slug} inReview={inReview} />
      </aside>
    </div>
  );
}
