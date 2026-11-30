export function clipCardArtworkCorners(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number) {
  // Match the proportional radius used by .card-artwork-rounded.
  const outline = new Path2D();
  outline.roundRect(x, y, width, height, { x: width * 0.0455, y: height * 0.0324 });
  ctx.clip(outline);
}
