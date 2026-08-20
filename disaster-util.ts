/**
 * disaster-util.ts — Tiny helpers shared by disaster modules.
 */

/** "x,y" region key -> [x, y] integers. */
export function regionKeyToInts(key: string): [number, number] {
  const idx = key.indexOf(",");
  if (idx === -1) return [0, 0];
  return [parseInt(key.slice(0, idx), 10), parseInt(key.slice(idx + 1), 10)];
}