import type { CSSProperties } from "react";
import { redirect } from "next/navigation";
import { Download, LayoutGrid, ShieldCheck, Sparkles, Square } from "lucide-react";
import { ButtonLink } from "@/components/Button";
import { getMe } from "@/lib/server";
import styles from "./welcome.module.css";

// Showcase images from the Figma design. They're decorative, so they carry no alt text.
const COLUMNS = [
  [["robot", 1, 1], ["capetown", 16, 9], ["cabin", 1, 1]],
  [["tokyo", 9, 16], ["lighthouse", 16, 9]],
  [["astronaut", 9, 16], ["fox", 9, 16]],
] as const;

const STEPS = [
  { icon: Sparkles, title: "1. Describe it", text: "Write what you want to see, in your own words." },
  { icon: Square, title: "2. Pick a shape", text: "Square, Wide or Tall. That's it: no settings to learn." },
  { icon: Download, title: "3. Get your image", text: "Download it, share it, or find it in the gallery." },
];

export default async function Welcome() {
  if (await getMe()) redirect("/create");
  return (
    <div className="page">
      <section className={styles.hero}>
        <div className={styles.pitch}>
          <span className={styles.pill}><Sparkles aria-hidden size={18} strokeWidth={2.25} />Free: 10 images a day</span>
          <h1 className="t-display-xl">Type it.<br /><span className="c-accent">See it.</span></h1>
          <p className="t-body-l c-secondary">
            Describe anything and get an image in about 10 seconds. Free images join the public gallery. Pro keeps yours private.
          </p>
          <div className={styles.actions}>
            <ButtonLink href="/sign-in" size="xl" icon={Sparkles}>Start creating, free</ButtonLink>
            <ButtonLink href="/gallery" variant="secondary" icon={LayoutGrid}>Browse the gallery</ButtonLink>
          </div>
          <p className={`t-body-m c-secondary ${styles.trust}`}>
            <ShieldCheck aria-hidden size={20} strokeWidth={2.25} />Every image passes three safety checks before anyone sees it
          </p>
        </div>

        <div className={styles.collage} aria-hidden>
          {COLUMNS.map((col, i) => (
            <div key={i} className={styles.column}>
              {col.map(([name, w, h]) => (
                <img key={name} src={`/showcase/${name}.webp`} alt="" width={w * 100} height={h * 100} style={{ aspectRatio: `${w} / ${h}` }} fetchPriority={i === 1 ? "high" : undefined} />
              ))}
            </div>
          ))}
        </div>
      </section>

      <section className={styles.how} aria-labelledby="how-title">
        <h2 id="how-title" className="t-heading-m">How it works</h2>
        <ol className={styles.steps}>
          {STEPS.map(({ icon: Icon, title, text }) => (
            <li key={title} className="panel">
              <span className="tile accent" style={{ "--size": "44px" } as CSSProperties} aria-hidden><Icon size={20} strokeWidth={2.25} /></span>
              <h3 className="t-heading-s">{title}</h3>
              <p className="t-body-m c-secondary">{text}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
