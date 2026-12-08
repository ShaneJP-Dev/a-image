/* Button and ButtonLink: the Figma "Button" component (Style × Size × State). */
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import styles from "./Button.module.css";

type Look = {
  variant?: "primary" | "secondary" | "danger" | "pro";
  size?: "l" | "xl";
  icon?: LucideIcon;
  full?: boolean;
  /** The "Pressed" state: shown while the action runs. */
  pressed?: boolean;
  children: ReactNode;
};

function classes({ variant = "primary", size = "l", full }: Look, extra?: string) {
  return [styles.button, variant !== "primary" && styles[variant], size === "xl" && styles.xl, full && styles.full, extra].filter(Boolean).join(" ");
}

export function Button({ variant, size, icon: Icon, full, pressed, children, className, disabled, ...rest }: Look & ComponentProps<"button">) {
  return (
    <button
      type="button"
      {...rest}
      className={classes({ variant, size, full, children }, className)}
      disabled={disabled}
      aria-disabled={pressed || undefined}
      aria-busy={pressed || undefined}
      data-pressed={pressed || undefined}
      onClick={pressed ? undefined : rest.onClick}
    >
      {Icon && <Icon className={styles.icon} aria-hidden strokeWidth={2.25} />}
      <span>{children}</span>
    </button>
  );
}

export function ButtonLink({ variant, size, icon: Icon, full, children, className, ...rest }: Omit<Look, "pressed"> & ComponentProps<typeof Link>) {
  return (
    <Link {...rest} className={classes({ variant, size, full, children }, className)}>
      {Icon && <Icon className={styles.icon} aria-hidden strokeWidth={2.25} />}
      <span>{children}</span>
    </Link>
  );
}

/** A plain <a> styled as a button, for downloads that must not go through client-side routing. */
export function ButtonAnchor({ variant, size, icon: Icon, full, children, className, ...rest }: Omit<Look, "pressed"> & ComponentProps<"a">) {
  return (
    <a {...rest} className={classes({ variant, size, full, children }, className)}>
      {Icon && <Icon className={styles.icon} aria-hidden strokeWidth={2.25} />}
      <span>{children}</span>
    </a>
  );
}
