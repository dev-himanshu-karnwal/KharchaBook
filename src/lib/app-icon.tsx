/** Shared artwork for the generated app icons (tab, home screen, iOS). */
export function AppIconImage({
  size,
  padded,
}: {
  size: number;
  padded: boolean;
}) {
  // Maskable icons get cropped to a circle on Android: keep the mark inside
  // the central safe zone.
  const fontSize = Math.round(size * (padded ? 0.36 : 0.46));
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "linear-gradient(145deg, #1f5f66 0%, #123c44 100%)",
        borderRadius: padded ? 0 : Math.round(size * 0.22),
        color: "#e8f6f4",
        fontSize,
        fontWeight: 700,
        letterSpacing: -fontSize * 0.04,
        fontFamily: "sans-serif",
      }}
    >
      KB
    </div>
  );
}
