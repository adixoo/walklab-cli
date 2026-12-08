// Small line drawings that show what each choice does. Built with DOM calls from fixed shapes only (no markup strings).
const NS = "http://www.w3.org/2000/svg";

type Attrs = Record<string, string | number>;
function s(tag: string, attrs: Attrs = {}, ...children: SVGElement[]): SVGElement {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.append(...children);
  return el;
}

const LINE = { fill: "none", stroke: "currentColor", "stroke-width": 1.5, "stroke-linejoin": "round", "stroke-linecap": "round" };
const SOFT = { fill: "currentColor", opacity: 0.18 };
const ACCENT = "#ff2e7e"; // the pointer pink, so drawings point at the same thing the video does

function art(w: number, h: number, ...children: SVGElement[]): SVGElement {
  return s("svg", { viewBox: `0 0 ${w} ${h}`, width: w, height: h, "aria-hidden": "true", class: "art" }, ...children);
}

/** Text lines and a block, standing in for an app's page. */
const page = (x: number, y: number, w: number, h: number) => [
  s("rect", { x: x + w * 0.1, y: y + h * 0.2, width: w * 0.45, height: Math.max(2, h * 0.1), rx: 1, ...SOFT, opacity: 0.45 }),
  s("rect", { x: x + w * 0.1, y: y + h * 0.42, width: w * 0.7, height: Math.max(1.5, h * 0.07), rx: 1, ...SOFT }),
  s("rect", { x: x + w * 0.1, y: y + h * 0.58, width: w * 0.55, height: Math.max(1.5, h * 0.07), rx: 1, ...SOFT }),
];

const ASPECT_BOX: Record<string, [number, number]> = { "16:9": [52, 29], "9:16": [20, 36], "1:1": [32, 32] };

/** The video's shape. */
export function aspectArt(aspect: string): SVGElement {
  const [w, h] = ASPECT_BOX[aspect] ?? [52, 29];
  const x = (64 - w) / 2;
  const y = (44 - h) / 2;
  return art(64, 44, s("rect", { x, y, width: w, height: h, rx: 3, ...LINE }), s("path", { d: `M${32 - 3} ${22 - 4}l7 4-7 4z`, fill: "currentColor" }));
}

/** What sits around the recorded app. */
export function frameArt(frame: string): SVGElement {
  const dots = (x: number, y: number) => [0, 4, 8].map((d) => s("circle", { cx: x + d, cy: y, r: 1.2, fill: "currentColor", opacity: 0.6 }));
  switch (frame) {
    case "plain":
      return art(64, 44, s("rect", { x: 6, y: 6, width: 52, height: 32, rx: 2, ...LINE }), ...page(6, 6, 52, 32));
    case "browser":
      return art(
        64,
        44,
        s("rect", { x: 6, y: 5, width: 52, height: 34, rx: 3, ...LINE }),
        s("path", { d: "M6 13h52", ...LINE }),
        ...dots(10, 9),
        s("rect", { x: 24, y: 7, width: 26, height: 4, rx: 2, ...SOFT }),
        ...page(6, 13, 52, 26),
      );
    case "app":
      return art(64, 44, s("rect", { x: 6, y: 5, width: 52, height: 34, rx: 3, ...LINE }), s("path", { d: "M6 12h52", ...LINE }), ...dots(10, 8.5), ...page(6, 12, 52, 27));
    case "laptop":
      return art(64, 44, s("rect", { x: 12, y: 5, width: 40, height: 27, rx: 2, ...LINE }), s("path", { d: "M5 37h54l-4 3H9z", ...LINE }), ...page(12, 5, 40, 27));
    case "desktop":
      return art(64, 44, s("rect", { x: 9, y: 4, width: 46, height: 28, rx: 2, ...LINE }), s("path", { d: "M28 32v6M22 39h20", ...LINE }), ...page(9, 4, 46, 28));
    default:
      return art(64, 44);
  }
}

/** How far the camera pushes in on what is being pointed at. */
export function zoomArt(zoom: string): SVGElement {
  const parts: SVGElement[] = [s("rect", { x: 6, y: 6, width: 52, height: 32, rx: 2, ...LINE }), ...page(6, 6, 52, 32)];
  if (zoom !== "off") {
    const r = zoom === "strong" ? 12 : 8;
    parts.push(
      s("circle", { cx: 38, cy: 21, r, fill: "var(--canvas)", stroke: ACCENT, "stroke-width": 1.8 }),
      s("rect", { x: 38 - r * 0.55, y: 21 - r * 0.2, width: r * 1.1, height: r * 0.4, rx: 1, fill: ACCENT, opacity: 0.85 }),
      s("path", { d: `M${38 + r * 0.7} ${21 + r * 0.7}l5 5`, stroke: ACCENT, "stroke-width": 2.4, "stroke-linecap": "round" }),
    );
  }
  return art(64, 44, ...parts);
}

/** Where captions appear. */
export function captionArt(position: string): SVGElement {
  const parts: SVGElement[] = [s("rect", { x: 6, y: 5, width: 52, height: 34, rx: 2, ...LINE })];
  if (position === "off") parts.push(s("path", { d: "M22 22h20", ...LINE, opacity: 0.5, "stroke-dasharray": "2 3" }));
  else parts.push(s("rect", { x: 16, y: position === "top" ? 9 : 29, width: 32, height: 6, rx: 2, fill: "currentColor" }));
  return art(64, 44, ...parts);
}

/** Icons for the steps of making a video. */
export function stepArt(step: string): SVGElement {
  switch (step) {
    case "build":
      return art(32, 32, s("path", { d: "M8 24l8-16 8 16M11 18h10", ...LINE }));
    case "preview":
      return art(32, 32, s("rect", { x: 8, y: 5, width: 16, height: 22, rx: 2, ...LINE }), s("path", { d: "M12 11h8M12 15h8M12 19h5", ...LINE }));
    case "voice":
      return art(32, 32, s("path", { d: "M6 16v0M10 12v8M14 8v16M18 11v10M22 14v4M26 16v0", ...LINE, "stroke-width": 2 }));
    case "record":
      return art(32, 32, s("circle", { cx: 16, cy: 16, r: 10, ...LINE }), s("circle", { cx: 16, cy: 16, r: 5, fill: ACCENT }));
    case "render":
      return art(32, 32, s("rect", { x: 5, y: 8, width: 22, height: 16, rx: 3, ...LINE }), s("path", { d: "M14 12.5l5 3.5-5 3.5z", fill: "currentColor" }));
    case "qa":
      return art(32, 32, s("circle", { cx: 16, cy: 16, r: 10, ...LINE }), s("path", { d: "M11.5 16.5l3 3 6-6.5", ...LINE }));
    default:
      return art(32, 32);
  }
}

/** Empty states: a folder becoming a video. */
export function folderToVideoArt(): SVGElement {
  return art(
    180,
    72,
    s("path", { d: "M10 20a4 4 0 0 1 4-4h14l5 5h23a4 4 0 0 1 4 4v27a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4z", ...LINE }),
    s("path", { d: "M72 36h30", ...LINE, "stroke-dasharray": "3 4" }),
    s("path", { d: "M99 31l6 5-6 5", ...LINE }),
    s("rect", { x: 116, y: 14, width: 54, height: 44, rx: 6, ...LINE }),
    s("path", { d: "M138 28l12 8-12 8z", fill: ACCENT }),
  );
}
