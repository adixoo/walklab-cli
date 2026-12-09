/// <reference lib="dom" />
/**
 * Injected into every recorded page (context.addInitScript): smooth scrolling, so jumps to a target glide like a presenter
 * scrolling, and the visible mouse pointer with its press and click ripples. The pointer is page content that follows
 * every real mouse event, so the screencast records it exactly where and when the mouse moved.
 */

const POINTER_COLOR = "#ff2e7e"; // pink, so the pointer stands out on any app
const POINTER_SIZE = 30; // CSS pixels

/**
 * Pointer position at linear progress t (0-1) of a move: eased in and out, on a gentle arc that bows upward like a hand
 * moving a mouse. Shared by the recorder (real mouse) and the page (drawn pointer). Self-contained: it is sent as source text.
 */
export function arc(x0: number, y0: number, x1: number, y1: number, t: number): { x: number; y: number } {
  const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy) || 1;
  const bend = d * 0.08 * Math.sin(Math.PI * e) * (dx >= 0 ? -1 : 1);
  return { x: x0 + dx * e - (dy / d) * bend, y: y0 + dy * e + (dx / d) * bend };
}

/** Runs in the page. Self-contained: it is sent as source text, with arc passed in. */
function setup(color: string, size: number, path: typeof arc): void {
  // Init scripts run before <html> exists, so everything is attached once the document is parsed.
  const ready = (fn: () => void) => (document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", fn, { once: true }) : fn());
  ready(() => {
    const style = document.createElement("style");
    style.textContent = "html { scroll-behavior: smooth !important; }";
    document.head.appendChild(style);
  });
  if (window.top !== window) return; // one pointer, drawn by the top page

  const KEY = "__walklab_pointer"; // last position, so the pointer stays put across page loads
  const light = `color-mix(in srgb, ${color} 78%, #fff)`;
  const dark = `color-mix(in srgb, ${color} 88%, #000)`;
  const shade = (id: string) => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:${light}"/><stop offset="1" style="stop-color:${dark}"/></linearGradient></defs>`;
  // Rounded arrow with its hot spot at the tip (5,4), and a pointing hand with its hot spot at the fingertip (13.25,2.5), in a 32-unit box.
  const arrow = `<svg viewBox="0 0 32 32" style="left:${(-5 / 32) * size}px;top:${(-4 / 32) * size}px">${shade("a")}<path d="M5 4 26 13 16.9 16.9 13 26z" fill="url(#a)" stroke="#fff" stroke-width="2.6" stroke-linejoin="round" paint-order="stroke"/></svg>`;
  const parts: [number, number, number, number, number?, number?][] = [[10.5, 2.5, 5.5, 16], [15.6, 10.6, 4.6, 8], [19.9, 12.2, 4.6, 8], [10.5, 13, 14, 15.5, 5], [4.6, 15, 9.5, 4.8, undefined, 42]];
  const rects = (paint: string) => parts.map(([x, y, w, h, r, turn]) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r ?? Math.min(w, h) / 2}" ${turn ? `transform="rotate(${turn} ${x + w / 2} ${y + h / 2})"` : ""} ${paint}/>`).join("");
  const hand = `<svg viewBox="0 0 32 32" style="left:${(-13.25 / 32) * size}px;top:${(-2.5 / 32) * size}px">${shade("h")}${rects('fill="#fff" stroke="#fff" stroke-width="2.6" stroke-linejoin="round"')}${rects('fill="url(#h)"')}<path d="M15.8 13.6v3.4M20.1 15v3" stroke="${dark}" stroke-width="1.1" stroke-linecap="round" opacity="0.55"/></svg>`;

  // A shadow root keeps the page's CSS off the pointer. shortcut: native modal <dialog>s sit in the top layer above it; walkthrough apps rarely use them.
  const host = document.createElement("walklab-pointer");
  host.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647;contain:strict";
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `<style>
    .p { position:absolute; left:0; top:0; display:none; transform-origin:0 0; transition:scale 90ms ease-out, opacity 120ms ease-out; filter:drop-shadow(0 0 ${size * 0.2}px ${color}66) drop-shadow(0 ${size * 0.07}px ${size * 0.1}px rgba(0,0,0,.4)); }
    .p svg { position:absolute; width:${size}px; height:${size}px; overflow:visible; }
    .r { position:absolute; border-radius:50%; }
  </style><div class="p"><span class="arrow">${arrow}</span><span class="hand" hidden>${hand}</span></div>`;
  const pointer = root.querySelector<HTMLElement>(".p")!;
  const [arrowEl, handEl] = [root.querySelector<HTMLElement>(".arrow")!, root.querySelector<HTMLElement>(".hand")!];
  // typing: hidden from the first key press until the pointer moves again, like a desktop cursor.
  let x = 0, y = 0, pressed = false, typing = false, gliding = false;
  let store: Storage | null = null;
  try { store = sessionStorage; } catch { /* opaque origins (data:, sandboxed frames) have no storage: the pointer then starts hidden on each load */ }
  const place = () => {
    if (!host.isConnected) document.documentElement.appendChild(host); // frameworks that own <html> may drop it on hydration
    pointer.style.display = "block";
    pointer.style.translate = `${x}px ${y}px`;
    pointer.style.scale = pressed ? "0.82" : "1";
    pointer.style.opacity = typing ? "0" : "1";
    store?.setItem(KEY, JSON.stringify([x, y, typing]));
  };
  const showHand = (el: Element | null) => {
    const clickable = !!el && (getComputedStyle(el).cursor === "pointer" || !!el.closest("a[href], button, [role=button], label, summary"));
    arrowEl.hidden = clickable;
    handEl.hidden = !clickable;
  };
  const saved = store?.getItem(KEY);
  if (saved) [x, y, typing = false] = JSON.parse(saved);
  ready(() => { if (saved) place(); });

  addEventListener("mousemove", (e) => {
    if (gliding) return; // the glide draws the pointer; the real mouse only follows it for hover effects
    x = e.clientX;
    y = e.clientY;
    typing = false;
    showHand(e.target instanceof Element ? e.target : null);
    place();
  }, { capture: true, passive: true });
  addEventListener("keydown", () => {
    if (typing) return;
    typing = true;
    place();
  }, { capture: true, passive: true });

  /**
   * Draws a move to (x1, y1) on the browser's own frame clock, so every painted frame has the exact position,
   * however unevenly the recorder's real mouse events arrive. Resolves when the pointer has arrived.
   */
  (window as unknown as { __walklabGlide: unknown }).__walklabGlide = (x1: number, y1: number, ms: number) => new Promise<void>((done) => {
    const [x0, y0] = [x, y];
    const start = performance.now();
    gliding = true;
    typing = false;
    const finish = () => {
      if (!gliding) return;
      gliding = false;
      [x, y] = [x1, y1];
      place();
      done();
    };
    const frame = (now: number) => {
      if (!gliding) return;
      const t = Math.min(1, (now - start) / ms);
      ({ x, y } = path(x0, y0, x1, y1, t));
      showHand(document.elementFromPoint(x, y)); // the host has pointer-events:none, so this is the page under the pointer
      place();
      if (t < 1) requestAnimationFrame(frame);
      else finish();
    };
    requestAnimationFrame(frame);
    setTimeout(finish, ms + 500); // rAF pauses in a hidden tab; never leave the recorder waiting
  });

  /** One expanding ring or dot at the click, removed when its animation ends. */
  const ripple = (css: string, frames: Keyframe[], ms: number, delay = 0) => {
    const el = document.createElement("div");
    el.className = "r";
    el.style.cssText = `left:${x}px;top:${y}px;${css}`;
    root.appendChild(el);
    el.animate(frames, { duration: ms, delay, easing: "cubic-bezier(.22,1,.36,1)", fill: "both" }).onfinish = () => el.remove();
  };
  addEventListener("mousedown", () => {
    pressed = true;
    place();
    ripple(`width:${size}px;height:${size}px;margin:${-size / 2}px;background:${color};box-shadow:0 0 0 2px rgba(255,255,255,.8)`, [{ opacity: 0.5, scale: "0.6" }, { opacity: 0, scale: "1.4" }], 650);
    for (const [max, delay] of [[size * 1.3, 0], [size * 1.9, 120]]) {
      ripple(`width:${max * 2}px;height:${max * 2}px;margin:${-max}px;border:${size * 0.1}px solid rgba(255,255,255,.95);box-shadow:0 0 0 ${size * 0.06}px ${color},0 0 ${size * 0.4}px rgba(0,0,0,.35)`,
        [{ opacity: 0.9, scale: "0.15" }, { opacity: 0, scale: "1" }], 650 - delay, delay);
    }
  }, { capture: true, passive: true });
  addEventListener("mouseup", () => { pressed = false; place(); }, { capture: true, passive: true });
}

export const PAGE_SCRIPT = `(${setup.toString()})(${JSON.stringify(POINTER_COLOR)}, ${POINTER_SIZE}, ${arc.toString()});`;
