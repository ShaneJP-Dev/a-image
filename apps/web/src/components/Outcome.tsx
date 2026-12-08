/* The "what happened" card from the Outcomes screen: a coloured tile, a heading, plain words and next steps. */
import type { LucideIcon } from "lucide-react";
import type { ReactNode, Ref } from "react";
import styles from "./Outcome.module.css";

export type Tone = "review" | "danger" | "neutral" | "pro" | "accent";

export function Outcome({ tone, icon: Icon, title, children, actions, headingRef, as: Heading = "h2" }: {
  tone: Tone;
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  headingRef?: Ref<HTMLHeadingElement>;
  as?: "h1" | "h2";
}) {
  return (
    <section className={styles.outcome} aria-label={title}>
      <span className={`${styles.tile} ${styles[tone]}`} aria-hidden><Icon strokeWidth={2.25} /></span>
      <Heading className="t-heading-m" ref={headingRef} tabIndex={-1}>{title}</Heading>
      {children}
      {actions && <div className={styles.actions}>{actions}</div>}
    </section>
  );
}

export function Body({ children }: { children: ReactNode }) {
  return <p className={`t-body-m c-secondary ${styles.body}`}>{children}</p>;
}
