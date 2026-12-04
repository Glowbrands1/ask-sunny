/**
 * Letterhead files the screen can show. Keys match the PDF asset registry.
 * Dimensions are the image's own pixels; the page draws each one across the
 * full 612pt width.
 */
export const PUBLIC_LETTERHEADS: Record<string, { src: string; width: number; height: number }> = {
  "stc-letterhead": { src: "/brand/stc-letterhead.jpg", width: 1275, height: 200 },
  "jba-letterhead-header": { src: "/brand/jba-letterhead-header.png", width: 690, height: 171 },
  "jba-letterhead-footer": { src: "/brand/jba-letterhead-footer.png", width: 690, height: 164 },
};

/** Printed height, in points, of a letterhead stretched edge to edge on US Letter. */
export function letterheadDrawHeight(assetKey: string): number {
  const asset = PUBLIC_LETTERHEADS[assetKey];
  if (!asset) return 96;
  return (asset.height / asset.width) * 612;
}
