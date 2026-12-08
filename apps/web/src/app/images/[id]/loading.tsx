import styles from "./image.module.css";

/* Skeleton in the shape of the image page. */
export default function Loading() {
  return (
    <div className={`page ${styles.layout}`} aria-busy="true">
      <p className="visually-hidden" role="status">Loading the image…</p>
      <div className="skeleton" style={{ minHeight: 560, borderRadius: 32 }} />
      <div className={styles.side}>
        <div className="skeleton" style={{ height: 52, borderRadius: 26, width: "60%" }} />
        <div className="skeleton" style={{ height: 120 }} />
        <div className="skeleton" style={{ height: 56, borderRadius: 16 }} />
        <div className="skeleton" style={{ height: 68, borderRadius: 20 }} />
      </div>
    </div>
  );
}
