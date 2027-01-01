/** Client-side Ramer–Douglas–Peucker (RDP) polygon simplification for SAM Interactive masks. */

export type Pt = [number, number];

function perpDistance(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(
    0,
    Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq),
  );
  const projX = a[0] + t * dx;
  const projY = a[1] + t * dy;
  return Math.hypot(p[0] - projX, p[1] - projY);
}

function rdpOpen(pts: Pt[], eps: number): Pt[] {
  if (pts.length <= 2) return pts;
  let maxDist = -1;
  let maxIdx = 0;
  const first = pts[0];
  const last = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = perpDistance(pts[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      maxIdx = i;
    }
  }
  if (maxDist > eps) {
    const left = rdpOpen(pts.slice(0, maxIdx + 1), eps);
    const right = rdpOpen(pts.slice(maxIdx), eps);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

export function simplifyClosedPolygon(pts: Pt[], tolerance: number): Pt[] {
  if (pts.length <= 3 || tolerance <= 0) return pts;
  const closed = [...pts, pts[0]];
  const simplified = rdpOpen(closed, tolerance);
  const out = simplified.slice(0, -1);
  if (out.length < 3) {
    // Preserve at least a triangle (3 evenly-spaced points)
    return [
      pts[0],
      pts[Math.floor(pts.length / 3)],
      pts[Math.floor((2 * pts.length) / 3)],
    ];
  }
  return out;
}
