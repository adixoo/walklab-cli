// Small line drawings that show what each choice does.
import type { ReactNode, SVGProps } from "react";

const LINE = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinejoin: "round", strokeLinecap: "round" } as const;
const SOFT = { fill: "currentColor", opacity: 0.18 } as const;
const ACCENT = "#ff2e7e"; // the pointer pink, so drawings point at the same thing the video does

function Art({ w, h, children }: { w: number; h: number; children?: ReactNode }) {
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden="true" className="block h-auto max-w-full">
      {children}
    </svg>
  );
}

/** Text lines and a block, standing in for an app's page. */
function Page({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  return (
    <>
      <rect x={x + w * 0.1} y={y + h * 0.2} width={w * 0.45} height={Math.max(2, h * 0.1)} rx={1} {...SOFT} opacity={0.45} />
      <rect x={x + w * 0.1} y={y + h * 0.42} width={w * 0.7} height={Math.max(1.5, h * 0.07)} rx={1} {...SOFT} />
      <rect x={x + w * 0.1} y={y + h * 0.58} width={w * 0.55} height={Math.max(1.5, h * 0.07)} rx={1} {...SOFT} />
    </>
  );
}

const Dots = ({ x, y }: { x: number; y: number }) => (
  <>
    {[0, 4, 8].map((d) => (
      <circle key={d} cx={x + d} cy={y} r={1.2} fill="currentColor" opacity={0.6} />
    ))}
  </>
);

const ASPECT_BOX: Record<string, [number, number]> = { "16:9": [52, 29], "9:16": [20, 36], "1:1": [32, 32] };

/** The video's shape. */
export function AspectArt({ aspect }: { aspect: string }) {
  const [w, h] = ASPECT_BOX[aspect] ?? [52, 29];
  return (
    <Art w={64} h={44}>
      <rect x={(64 - w) / 2} y={(44 - h) / 2} width={w} height={h} rx={3} {...LINE} />
      <path d={`M${32 - 3} ${22 - 4}l7 4-7 4z`} fill="currentColor" />
    </Art>
  );
}

/** What sits around the recorded app. */
export function FrameArt({ frame }: { frame: string }) {
  switch (frame) {
    case "plain":
      return (
        <Art w={64} h={44}>
          <rect x={6} y={6} width={52} height={32} rx={2} {...LINE} />
          <Page x={6} y={6} w={52} h={32} />
        </Art>
      );
    case "browser":
      return (
        <Art w={64} h={44}>
          <rect x={6} y={5} width={52} height={34} rx={3} {...LINE} />
          <path d="M6 13h52" {...LINE} />
          <Dots x={10} y={9} />
          <rect x={24} y={7} width={26} height={4} rx={2} {...SOFT} />
          <Page x={6} y={13} w={52} h={26} />
        </Art>
      );
    case "app":
      return (
        <Art w={64} h={44}>
          <rect x={6} y={5} width={52} height={34} rx={3} {...LINE} />
          <path d="M6 12h52" {...LINE} />
          <Dots x={10} y={8.5} />
          <Page x={6} y={12} w={52} h={27} />
        </Art>
      );
    case "laptop":
      return (
        <Art w={64} h={44}>
          <rect x={12} y={5} width={40} height={27} rx={2} {...LINE} />
          <path d="M5 37h54l-4 3H9z" {...LINE} />
          <Page x={12} y={5} w={40} h={27} />
        </Art>
      );
    case "desktop":
      return (
        <Art w={64} h={44}>
          <rect x={9} y={4} width={46} height={28} rx={2} {...LINE} />
          <path d="M28 32v6M22 39h20" {...LINE} />
          <Page x={9} y={4} w={46} h={28} />
        </Art>
      );
    default:
      return <Art w={64} h={44} />;
  }
}

/** How far the camera pushes in on what is being pointed at. */
export function ZoomArt({ zoom }: { zoom: string }) {
  const r = zoom === "strong" ? 12 : 8;
  return (
    <Art w={64} h={44}>
      <rect x={6} y={6} width={52} height={32} rx={2} {...LINE} />
      <Page x={6} y={6} w={52} h={32} />
      {zoom === "off" ? null : (
        <>
          <circle cx={38} cy={21} r={r} fill="var(--background)" stroke={ACCENT} strokeWidth={1.8} />
          <rect x={38 - r * 0.55} y={21 - r * 0.2} width={r * 1.1} height={r * 0.4} rx={1} fill={ACCENT} opacity={0.85} />
          <path d={`M${38 + r * 0.7} ${21 + r * 0.7}l5 5`} stroke={ACCENT} strokeWidth={2.4} strokeLinecap="round" />
        </>
      )}
    </Art>
  );
}

/** Where captions appear. */
export function CaptionArt({ position }: { position: string }) {
  return (
    <Art w={64} h={44}>
      <rect x={6} y={5} width={52} height={34} rx={2} {...LINE} />
      {position === "off" ? (
        <path d="M22 22h20" {...LINE} opacity={0.5} strokeDasharray="2 3" />
      ) : (
        <rect x={16} y={position === "top" ? 9 : 29} width={32} height={6} rx={2} fill="currentColor" />
      )}
    </Art>
  );
}

/** Icons for the steps of making a video. */
export function StepArt({ step }: { step: string }) {
  const parts: Record<string, ReactNode> = {
    build: <path d="M8 24l8-16 8 16M11 18h10" {...LINE} />,
    preview: (
      <>
        <rect x={8} y={5} width={16} height={22} rx={2} {...LINE} />
        <path d="M12 11h8M12 15h8M12 19h5" {...LINE} />
      </>
    ),
    voice: <path d="M6 16v0M10 12v8M14 8v16M18 11v10M22 14v4M26 16v0" {...LINE} strokeWidth={2} />,
    record: (
      <>
        <circle cx={16} cy={16} r={10} {...LINE} />
        <circle cx={16} cy={16} r={5} fill={ACCENT} />
      </>
    ),
    render: (
      <>
        <rect x={5} y={8} width={22} height={16} rx={3} {...LINE} />
        <path d="M14 12.5l5 3.5-5 3.5z" fill="currentColor" />
      </>
    ),
  };
  return (
    <Art w={32} h={32}>
      {parts[step]}
    </Art>
  );
}

const FOLDER = "M10 20a4 4 0 0 1 4-4h14l5 5h23a4 4 0 0 1 4 4v27a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4z";
const Folder = (props: SVGProps<SVGPathElement>) => <path d={FOLDER} {...LINE} {...props} />;

/** A folder already on this computer. */
export const FolderArt = () => (
  <Art w={70} h={72}>
    <Folder />
    <Page x={10} y={26} w={50} h={30} />
  </Art>
);

/** A repo (branch glyph) copied into a folder. */
export const CloneArt = () => (
  <Art w={136} h={72}>
    <circle cx={16} cy={18} r={5} {...LINE} />
    <circle cx={16} cy={54} r={5} {...LINE} />
    <circle cx={40} cy={26} r={5} {...LINE} />
    <path d="M16 23v26M40 31c0 12-24 8-24 18" {...LINE} />
    <path d="M54 36h14" {...LINE} strokeDasharray="3 4" />
    <path d="M65 31l6 5-6 5" {...LINE} />
    <Folder transform="translate(66 0)" />
    <circle cx={101} cy={39} r={4} fill={ACCENT} />
  </Art>
);

/** Empty states: a folder becoming a video. */
export const FolderToVideoArt = () => (
  <Art w={180} h={72}>
    <Folder />
    <path d="M72 36h30" {...LINE} strokeDasharray="3 4" />
    <path d="M99 31l6 5-6 5" {...LINE} />
    <rect x={116} y={14} width={54} height={44} rx={6} {...LINE} />
    <path d="M138 28l12 8-12 8z" fill={ACCENT} />
  </Art>
);
