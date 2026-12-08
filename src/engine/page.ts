/**
 * Injected into every recorded page (context.addInitScript): smooth scrolling, so jumps to a target glide like a presenter scrolling.
 * The pointer and click ripples are drawn by the renderer, not here.
 */
export const PAGE_SCRIPT = `(() => {
  const style = document.createElement("style");
  style.textContent = "html { scroll-behavior: smooth !important; }";
  (document.head ?? document.documentElement).appendChild(style);
})();
`;
