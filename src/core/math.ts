/** World-to-screen oblique projection factor (sy = K * wy - z). */
export const K = 0.6;

export const DIR8 = ['S', 'SE', 'E', 'NE', 'N', 'NW', 'W', 'SW'] as const;
export type Dir8 = (typeof DIR8)[number];

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay);
}

export function worldToProj(wx: number, wy: number, z = 0): { sx: number; sy: number } {
  return { sx: wx, sy: wy * K - z };
}

export function projToWorld(sx: number, sy: number): { wx: number; wy: number } {
  return { wx: sx, wy: sy / K };
}

export function dirFromVec(dx: number, dy: number, fallback: Dir8 = 'S'): Dir8 {
  if (dx * dx + dy * dy < 1e-6) return fallback;
  const ang = Math.atan2(dy, dx); // 0 = E, +pi/2 = S, -pi/2 = N
  const oct = Math.round(ang / (Math.PI / 4));
  switch (((oct % 8) + 8) % 8) {
    case 0: return 'E';
    case 1: return 'SE';
    case 2: return 'S';
    case 3: return 'SW';
    case 4: return 'W';
    case 5: return 'NW';
    case 6: return 'N';
    default: return 'NE';
  }
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
