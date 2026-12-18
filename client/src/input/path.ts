import type { Coord, View } from '@lantern-heist/engine';

const same = (a: Coord, b: Coord) => a.x === b.x && a.y === b.y;
const gd = (a: Coord, b: Coord) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/**
 * TEMPORARY helper (ask A to replace it): turns a tapped end tile into the 1 or 2 step path
 * that a MoveAction needs. The View only lists end tiles in `reachable`, not paths.
 * It only uses tiles that are in `reachable` or visible and open, and it does no rules checks.
 */
export function pathTo(view: View, target: Coord): Coord[] | null {
  if (!view.reachable.some((r) => same(r, target))) return null;
  const start = view.self.pos;
  if (gd(start, target) === 1) return [target];
  const open = new Set(
    view.visibleTiles.filter((t) => t.type === 'open').map((t) => `${t.pos.x},${t.pos.y}`),
  );
  const candidates: Coord[] = [
    { x: start.x + 1, y: start.y },
    { x: start.x - 1, y: start.y },
    { x: start.x, y: start.y + 1 },
    { x: start.x, y: start.y - 1 },
  ];
  for (const mid of candidates) {
    if (open.has(`${mid.x},${mid.y}`) && gd(mid, target) === 1) return [mid, target];
  }
  return null;
}
