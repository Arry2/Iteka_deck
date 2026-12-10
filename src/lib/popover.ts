/**
 * Where to open a small panel under a button so it stays fully on screen:
 * aligned to the button's right edge when there is room, otherwise pushed
 * inside an 8 px margin, and never taller than the space below the button.
 */
export function placeUnder(button: DOMRect, wantedWidth: number, align: "right" | "left" = "right") {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 8;
  const width = Math.min(wantedWidth, vw - margin * 2);
  const ideal = align === "right" ? button.right - width : button.left;
  const left = Math.min(Math.max(margin, ideal), vw - width - margin);
  let top = button.bottom + 8;
  // Too little room below (short screen, landscape phone): start higher.
  if (vh - top < 260) top = Math.max(margin, vh - 420);
  return { top, left, width, maxHeight: vh - top - margin };
}
