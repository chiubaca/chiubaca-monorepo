import rough from "roughjs";
import type { Options, PathInfo } from "roughjs/bin/core";
import type { DoodlePoint, DoodleStroke } from "./types";

const generator = rough.generator();

/**
 * Downsample dense pointer points so rough.js produces organic hand-drawn
 * segments rather than noisy micro-jitter.
 */
export function simplifyPoints(points: DoodlePoint[], minDistance = 5): DoodlePoint[] {
  if (points.length <= 2) return points;
  const result: DoodlePoint[] = [points[0]!];
  let prev = points[0]!;
  for (let i = 1; i < points.length - 1; i += 1) {
    const pt = points[i]!;
    const dx = pt[0] - prev[0];
    const dy = pt[1] - prev[1];
    if (dx * dx + dy * dy >= minDistance * minDistance) {
      result.push(pt);
      prev = pt;
    }
  }
  const last = points[points.length - 1]!;
  if (last !== prev) result.push(last);
  return result;
}

/**
 * Convert a DoodleStroke into rough.js SVG path strings (safe for SSR and browser).
 */
export function strokeToRoughPaths(stroke: DoodleStroke): PathInfo[] {
  const pts = simplifyPoints(stroke.points, 5);
  const options: Options = {
    seed: stroke.seed,
    roughness: 1.05,
    bowing: 0.9,
    stroke: "currentColor",
    strokeWidth: stroke.width,
    preserveVertices: false,
  };

  if (pts.length === 0) return [];
  if (pts.length === 1) {
    const [x, y] = pts[0]!;
    const drawable = generator.circle(x, y, Math.max(3, stroke.width * 1.15), {
      ...options,
      fill: "currentColor",
      fillStyle: "solid",
    });
    return generator.toPaths(drawable);
  }

  const drawable = generator.curve(pts, options);
  return generator.toPaths(drawable);
}

/** Compute a bounding box for a collection of strokes to anchor the author's name stamp. */
export function strokesBounds(strokes: DoodleStroke[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} | null {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let found = false;

  for (const stroke of strokes) {
    for (const [x, y] of stroke.points) {
      found = true;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }

  return found ? { minX, minY, maxX, maxY } : null;
}
