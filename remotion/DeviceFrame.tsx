import { fontFamily } from "./theme";

type Rect = { x: number; y: number; w: number; h: number };

type Props = {
  readonly frame: string;
  readonly screen: Rect;
  readonly title: string; // app name for the app window, address for the browser
  readonly children: React.ReactNode;
};

const BAR = { browser: 56, app: 44 } as const;

const Dots: React.FC = () => (
  <div style={{ display: "flex", gap: 9 }}>
    {["#ff5f57", "#febc2e", "#28c840"].map((c) => (
      <div key={c} style={{ width: 13, height: 13, borderRadius: "50%", background: c }} />
    ))}
  </div>
);

/** Draws the chosen mockup (browser, app window, laptop, desktop monitor or nothing) around the screen rectangle. */
export const DeviceFrame: React.FC<Props> = ({ frame, screen, title, children }) => {
  const { x, y, w, h } = screen;
  const content = <div style={{ position: "absolute", left: x, top: y, width: w, height: h, overflow: "hidden", background: "#fff" }}>{children}</div>;

  if (frame === "browser" || frame === "app") {
    const bar = BAR[frame];
    return (
      <>
        <div style={{ position: "absolute", left: x, top: y - bar, width: w, height: h + bar, borderRadius: 14, boxShadow: "0 40px 90px rgba(0,0,0,0.35), 0 0 0 1px rgba(0,0,0,0.12)", overflow: "hidden" }}>
          <div style={{ height: bar, background: "#eef0f3", borderBottom: "1px solid #d8dbe0", display: "flex", alignItems: "center", padding: "0 20px", gap: 20, fontFamily }}>
            <Dots />
            {frame === "browser" ? (
              <div style={{ flex: 1, maxWidth: 760, margin: "0 auto", height: 34, borderRadius: 17, background: "#ffffff", border: "1px solid #dde0e5", display: "flex", alignItems: "center", gap: 10, padding: "0 16px", fontSize: 17, color: "#4b5563", whiteSpace: "nowrap", overflow: "hidden" }}>
                <svg width="13" height="15" viewBox="0 0 13 15" aria-hidden><rect x="1" y="6" width="11" height="8" rx="2" fill="#9ca3af" /><path d="M3.5 6V4.5a3 3 0 0 1 6 0V6" stroke="#9ca3af" strokeWidth="1.6" fill="none" /></svg>
                {title}
              </div>
            ) : (
              <div style={{ flex: 1, textAlign: "center", fontSize: 17, fontWeight: 600, color: "#374151", marginRight: 60 }}>{title}</div>
            )}
          </div>
        </div>
        {content}
      </>
    );
  }

  if (frame === "laptop") {
    const bezel = 24;
    return (
      <>
        <div style={{ position: "absolute", left: x - bezel, top: y - bezel, width: w + bezel * 2, height: h + bezel * 2, borderRadius: 30, background: "linear-gradient(#26282c, #121315)", boxShadow: "0 0 0 2px #3a3d42, 0 40px 80px rgba(0,0,0,0.35)" }}>
          <div style={{ position: "absolute", left: "50%", top: 9, width: 8, height: 8, marginLeft: -4, borderRadius: "50%", background: "#3b3f45" }} />
        </div>
        {content}
        <div style={{ position: "absolute", left: x - 140, top: y + h + bezel, width: w + 280, height: 30, borderRadius: "4px 4px 26px 26px", background: "linear-gradient(#d9dce1, #a7abb2)", boxShadow: "0 18px 40px rgba(0,0,0,0.3)" }}>
          <div style={{ position: "absolute", left: "50%", top: 0, width: 220, height: 10, marginLeft: -110, borderRadius: "0 0 10px 10px", background: "#b9bdc4" }} />
        </div>
      </>
    );
  }

  if (frame === "desktop") {
    const bezel = 20;
    return (
      <>
        <div style={{ position: "absolute", left: x + w / 2 - 80, top: y + h + bezel, width: 160, height: 74, background: "linear-gradient(90deg, #a9adb4, #d5d8dd, #a9adb4)" }} />
        <div style={{ position: "absolute", left: x + w / 2 - 210, top: y + h + bezel + 70, width: 420, height: 16, borderRadius: 8, background: "linear-gradient(#d5d8dd, #a3a7ae)", boxShadow: "0 14px 30px rgba(0,0,0,0.3)" }} />
        <div style={{ position: "absolute", left: x - bezel, top: y - bezel, width: w + bezel * 2, height: h + bezel * 2, borderRadius: 22, background: "#16171a", boxShadow: "0 0 0 2px #2d3035, 0 40px 80px rgba(0,0,0,0.35)" }} />
        {content}
      </>
    );
  }

  return content; // plain
};
