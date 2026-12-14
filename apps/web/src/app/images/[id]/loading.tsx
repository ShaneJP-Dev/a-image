import styles from "./image.module.css";

/* Skeleton in the shape of the image page. */
export default function Loading() {
  return (
    <div className={`page ${styles.layout}`} aria-busy="true">
      <p className="visually-hidden" role="status">Loading the image…</p>
      <div className="skeleton" style={{ minHeight: 420, borderRadius: 24 }} />
      <div className={styles.side}>
        <div className="skeleton" style={{ height: 40, borderRadius: 20, width: "60%" }} />
        <div className="skeleton" style={{ height: 96 }} />
        <div className="skeleton" style={{ height: 44, borderRadius: 12 }} />
        <div className="skeleton" style={{ height: 52, borderRadius: 14 }} />
      </div>
    </div>
  );
}
