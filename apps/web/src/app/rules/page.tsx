import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { Ban, Flag, Image as ImageIcon, MessageSquareText, ShieldCheck, Users } from "lucide-react";
import styles from "./rules.module.css";

export const metadata: Metadata = { title: "The rules", description: "What you can and can't make on A-Image, and how we keep the gallery safe." };

const NOT_ALLOWED = [
  ["Sexual or explicit images", "No nudity, porn or sexualised content of anyone."],
  ["Anything sexualising children", "Never. Accounts that try are suspended and reported."],
  ["Graphic violence and gore", "Action and drama are fine; blood, injuries and cruelty aren't."],
  ["Self-harm", "If you're struggling, please reach out to someone you trust or a local helpline."],
  ["Hate and harassment", "Nothing that attacks people for who they are, or targets a real person."],
  ["Spam and copied work", "Don't flood the gallery, or pass off someone else's art or brand as yours."],
] as const;

const CHECKS = [
  { icon: MessageSquareText, title: "1. Your prompt", text: "We check what you type before anything is made. If it breaks a rule, we tell you which one, and it doesn't count towards your limit." },
  { icon: ImageIcon, title: "2. The image", text: "Every finished image is checked again. If the check isn't sure, a moderator looks at it before anyone else can see it." },
  { icon: Users, title: "3. The community", text: "Anyone signed in can report a gallery image. Three reports hide it straight away until a moderator decides." },
];

export default function Rules() {
  return (
    <div className="page narrow stack" style={{ "--gap": "28px" } as CSSProperties}>
      <header className="stack" style={{ "--gap": "12px" } as CSSProperties}>
        <h1 className="t-display-l">The rules</h1>
        <p className="t-body-l c-secondary">
          A-Image is for everyone, so the gallery has to be a place anyone can browse. These rules apply to every image, public or private.
        </p>
      </header>

      <section className="stack" aria-labelledby="not-allowed">
        <h2 id="not-allowed" className="t-heading-m">Not allowed</h2>
        <ul className={styles.rules}>
          {NOT_ALLOWED.map(([title, text]) => (
            <li key={title} className="raised">
              <Ban aria-hidden className="c-danger" />
              <div>
                <h3 className="t-heading-s">{title}</h3>
                <p className="t-body-m c-secondary">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="stack" aria-labelledby="checks">
        <h2 id="checks" className="t-heading-m">Three safety checks</h2>
        <ol className={styles.checks}>
          {CHECKS.map(({ icon: Icon, title, text }) => (
            <li key={title} className="panel">
              <span className="tile accent" style={{ "--size": "44px" } as CSSProperties} aria-hidden><Icon size={20} strokeWidth={2.25} /></span>
              <h3 className="t-heading-s">{title}</h3>
              <p className="t-body-m c-secondary">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="panel stack" style={{ "--gap": "12px" } as CSSProperties} aria-labelledby="if">
        <h2 id="if" className="t-heading-m row" style={{ "--gap": "12px" } as CSSProperties}><ShieldCheck aria-hidden className="c-accent" />If something slips through</h2>
        <p className="t-body-m c-secondary">
          Open the image and choose <Flag aria-hidden size={16} style={{ verticalAlign: "-2px" }} /> Report this image. Moderators remove anything that breaks these rules, and can suspend accounts that keep breaking them.
        </p>
      </section>
    </div>
  );
}
