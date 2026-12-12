import { BRIDGES, ISLANDS, WORLD_SIZE } from './curriculum';

/** Distance from point (px, py) to segment (ax, ay)-(bx, by). */
export function pointSegDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / lenSq));
  const cx = ax + vx * t;
  const cy = ay + vy * t;
  return Math.hypot(px - cx, py - cy);
}

export class WalkField {
  readonly worldW = WORLD_SIZE;
  readonly worldH = WORLD_SIZE;

  /**
   * Returns true if (wx, wy) stands on any island or on any currently built bridge.
   * Pure math geometry means walkability is deterministic both in Node tests and browser.
   */
  isWalkable(wx: number, wy: number, solvedStages: readonly boolean[], freeExplore = false, radius = 10): boolean {
    if (wx < 24 || wy < 24 || wx > this.worldW - 24 || wy > this.worldH - 24) return false;
    for (const isl of ISLANDS) {
      const rx = Math.max(20, isl.rx - radius);
      const ry = Math.max(20, isl.ry - radius);
      const nx = (wx - isl.cx) / rx;
      const ny = (wy - isl.cy) / ry;
      if (nx * nx + ny * ny <= 1.0) return true;
    }
    for (let i = 0; i < BRIDGES.length; i++) {
      if (!freeExplore && !solvedStages[i]) continue;
      const b = BRIDGES[i];
      const halfW = b.width * 0.5 - Math.min(8, radius * 0.6);
      if (pointSegDist(wx, wy, b.ax, b.ay, b.bx, b.by) <= halfW) return true;
    }
    return false;
  }

  /** Resolves player step with sliding along island shorelines and bridge rails. */
  moveWithSlide(
    wx: number,
    wy: number,
    dx: number,
    dy: number,
    solvedStages: readonly boolean[],
    freeExplore = false
  ): { wx: number; wy: number; moved: boolean } {
    const nx = wx + dx;
    const ny = wy + dy;
    if (this.isWalkable(nx, ny, solvedStages, freeExplore)) {
      return { wx: nx, wy: ny, moved: dx * dx + dy * dy > 1e-8 };
    }
    if (Math.abs(dx) > 1e-5 && this.isWalkable(wx + dx, wy, solvedStages, freeExplore)) {
      return { wx: wx + dx, wy, moved: true };
    }
    if (Math.abs(dy) > 1e-5 && this.isWalkable(wx, wy + dy, solvedStages, freeExplore)) {
      return { wx, wy: wy + dy, moved: true };
    }
    return { wx, wy, moved: false };
  }

  /** Returns elevation z at (wx, wy) so the character smoothly climbs onto elevated Stage 12 plaza. */
  elevationAt(wx: number, wy: number): number {
    const beacon = ISLANDS[ISLANDS.length - 1];
    const nx = (wx - beacon.cx) / beacon.rx;
    const ny = (wy - beacon.cy) / beacon.ry;
    const d = Math.hypot(nx, ny);
    if (d <= 0.85) return beacon.elevationZ;
    if (d < 1.05) return beacon.elevationZ * (1 - (d - 0.85) / 0.2);
    return 0;
  }
}
