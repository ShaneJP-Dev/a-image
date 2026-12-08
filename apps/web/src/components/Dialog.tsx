"use client";
/* A modal built on the native <dialog>: focus is trapped, Escape closes it, and focus returns afterwards. */
import { useEffect, useRef, type ReactNode } from "react";
import styles from "./ui.module.css";

export function Dialog({ open, onClose, title, children, labelledBy = "dialog-title" }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; labelledBy?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby={labelledBy}
      onClose={onClose}
      onClick={(e) => {
        // Only a click on the backdrop itself, not on the dialog's own padding.
        if (e.target !== ref.current) return;
        const r = ref.current.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose();
      }}
    >
      {open && (
        <>
          <h2 id={labelledBy} className="t-heading-m">{title}</h2>
          {children}
        </>
      )}
    </dialog>
  );
}

export function DialogActions({ children }: { children: ReactNode }) {
  return <div className={styles.dialogActions}>{children}</div>;
}
