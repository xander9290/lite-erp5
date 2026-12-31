/** Coloca un popover bajo su control, o encima si abajo no cabe. */
export function placeUnder(anchor: HTMLElement, panel: HTMLElement) {
  const { left, top, bottom } = anchor.getBoundingClientRect();
  const { offsetWidth, offsetHeight } = panel;
  const above = bottom + 4 + offsetHeight > innerHeight && top - 4 - offsetHeight > 0;
  panel.style.left = `${Math.max(8, Math.min(left, innerWidth - offsetWidth - 8))}px`;
  panel.style.top = `${above ? top - 4 - offsetHeight : bottom + 4}px`;
}
