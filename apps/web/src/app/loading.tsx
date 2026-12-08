/* A neutral skeleton while a page's data loads. */
export default function Loading() {
  const heights = [280, 420, 220, 360, 300, 240, 400, 260];
  return (
    <div className="page stack" style={{ "--gap": "32px" } as React.CSSProperties} aria-busy="true">
      <p className="visually-hidden" role="status">Loading…</p>
      <div className="stack" style={{ "--gap": "12px" } as React.CSSProperties}>
        <div className="skeleton" style={{ width: 280, height: 48 }} />
        <div className="skeleton" style={{ width: "min(520px, 100%)", height: 24, borderRadius: 12 }} />
      </div>
      <div style={{ columns: "4 260px", columnGap: 24 }}>
        {heights.map((h, i) => <div key={i} className="skeleton" style={{ height: h, marginBottom: 24, breakInside: "avoid" }} />)}
      </div>
    </div>
  );
}
