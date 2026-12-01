/** A box on screen, as getBoundingClientRect reports one. */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * How far, in CSS pixels, a box is from the viewport: 0 when any of it is on
 * screen, else the larger of the vertical and horizontal gaps (a carousel
 * scrolls sideways). A box that is not laid out is infinitely far.
 */
export function distanceToViewport(
  box: Box,
  viewportWidth: number,
  viewportHeight: number,
): number {
  if (box.width === 0 && box.height === 0) {
    return Number.POSITIVE_INFINITY;
  }
  const vertical = Math.max(
    0,
    -(box.top + box.height),
    box.top - viewportHeight,
  );
  const horizontal = Math.max(
    0,
    -(box.left + box.width),
    box.left - viewportWidth,
  );
  return Math.max(vertical, horizontal);
}

/** Whether two boxes cover the same place, give or take a pixel. */
export function sameBox(a: Box, b: Box): boolean {
  return (
    Math.abs(a.left - b.left) <= 1 &&
    Math.abs(a.top - b.top) <= 1 &&
    Math.abs(a.width - b.width) <= 1 &&
    Math.abs(a.height - b.height) <= 1
  );
}
