import { coordKey, DEFAULT_CONFIG, type Coord, type TileType, type View } from '@lantern-heist/engine';

/**
 * A bot's own memory of the terrain it has seen (T4).
 *
 * The bot only ever receives a `View`, so it cannot know the real map. It records
 * every tile each view reveals and treats tiles it has never seen as open when
 * planning paths — the same information a human player would have. The server
 * still validates every action, so a wrong guess simply becomes a wait.
 */
export class FogMemory {
  private readonly seen = new Map<number, TileType>();

  /** Fold the latest view into memory. Call once per turn, before choosing. */
  observe(view: View): void {
    for (const tile of view.visibleTiles) {
      this.seen.set(coordKey(tile.pos), tile.type);
    }
    // Chest pins are always known (S4) and always block movement.
    for (const chest of view.chests) {
      this.seen.set(coordKey(chest.pos), 'chest');
    }
    this.seen.set(coordKey(view.self.pos), 'open');
  }

  /**
   * Walkability for path planning: seen non-open tiles block, everything else
   * (including never-seen tiles) counts as open.
   */
  walkable(c: Coord): boolean {
    const size = DEFAULT_CONFIG.gridSize;
    if (c.x < 0 || c.y < 0 || c.x >= size || c.y >= size) return false;
    const type = this.seen.get(coordKey(c));
    return type === undefined || type === 'open';
  }
}
