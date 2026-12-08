"use client";
/* Navigation: the TopBar (desktop) and MobileHeader + BottomNav (phones) from the design. */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ImageIcon, LayoutGrid, ShieldCheck, Sparkles, User, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { Me } from "@/lib/types";
import { ButtonLink } from "./Button";
import { Logo, QuotaPill } from "./ui";
import styles from "./Nav.module.css";

const isActive = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

function Item({ href, icon: Icon, children, path }: { href: string; icon: LucideIcon; children: ReactNode; path: string }) {
  return (
    <Link href={href} className={styles.item} aria-current={isActive(path, href) ? "page" : undefined}>
      <Icon aria-hidden strokeWidth={2.25} />{children}
    </Link>
  );
}

export function Shell({ me, children }: { me: Me | null; children: ReactNode }) {
  const path = usePathname() ?? "/";
  const initial = (me?.user.displayName || me?.user.email || "?").trim().charAt(0).toUpperCase();
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className={styles.bar}>
        <div className={styles.left}><Logo href={me ? "/create" : "/"} /></div>
        {me ? (
          <>
            <nav className={styles.nav} aria-label="Main">
              <Item href="/create" icon={Sparkles} path={path}>Create</Item>
              <Item href="/gallery" icon={LayoutGrid} path={path}>Gallery</Item>
              <Item href="/my-images" icon={ImageIcon} path={path}>My images</Item>
              {me.user.role === "admin" && <Item href="/review" icon={ShieldCheck} path={path}>Review</Item>}
            </nav>
            <div className={styles.right}>
              <QuotaPill quota={me.quota} />
              <Link href="/account" className={styles.avatar} aria-current={isActive(path, "/account") ? "page" : undefined} aria-label="Your account">
                <span aria-hidden>{initial}</span>
              </Link>
            </div>
          </>
        ) : (
          <div className={styles.right}>
            <span className={styles.signedOutGallery}><Item href="/gallery" icon={LayoutGrid} path={path}>Gallery</Item></span>
            {path !== "/sign-in" && <ButtonLink href="/sign-in" variant="secondary" icon={User}>Sign in</ButtonLink>}
          </div>
        )}
      </header>

      <main id="main" className={me ? styles.withBottomNav : undefined} tabIndex={-1}>{children}</main>

      {me && (
        <nav className={styles.bottom} aria-label="Main">
          <Link href="/gallery" className={styles.tab} aria-current={isActive(path, "/gallery") ? "page" : undefined}><LayoutGrid aria-hidden strokeWidth={2} />Gallery</Link>
          <ButtonLink href="/create" icon={Sparkles} aria-current={isActive(path, "/create") ? "page" : undefined}>Create</ButtonLink>
          <Link href="/my-images" className={styles.tab} aria-current={isActive(path, "/my-images") ? "page" : undefined}><ImageIcon aria-hidden strokeWidth={2} />My images</Link>
        </nav>
      )}
    </>
  );
}
