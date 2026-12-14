/* A neutral skeleton while a page's data loads. */
export default function Loading() {
  const heights = [280, 420, 220, 360, 300, 240, 400, 260];
  return (
    <div className="page stack" style={{ "--gap": "20px" } as React.CSSProperties} aria-busy="true">
      <p className="visually-hidden" role="status">Loading…</p>
      <div className="stack" style={{ "--gap": "8px" } as React.CSSProperties}>
        <div className="skeleton" style={{ width: 220, height: 34 }} />
        <div className="skeleton" style={{ width: "min(440px, 100%)", height: 20, borderRadius: 10 }} />
      </div>
      <div style={{ columns: "5 220px", columnGap: 16 }}>
        {heights.map((h, i) => <div key={i} className="skeleton" style={{ height: h, marginBottom: 16, breakInside: "avoid" }} />)}
      </div>
    </div>
  );
}
