import { describe, expect, it } from 'vitest';
import { K, dirFromVec, projToWorld, worldToProj } from '../core/math';
import { BRIDGES, ISLANDS, STAGES } from '../sim/curriculum';
import { Sim } from '../sim/sim';

describe('core projection and direction', () => {
  it('applies K=0.6 oblique ground projection and inverse cleanly', () => {
    const p = worldToProj(500, 1000, 20);
    expect(p.sx).toBe(500);
    expect(p.sy).toBeCloseTo(1000 * K - 20, 6);
    const w = projToWorld(500, 600);
    expect(w.wx).toBe(500);
    expect(w.wy).toBeCloseTo(1000, 6);
  });

  it('maps 8 world directions accurately', () => {
    expect(dirFromVec(1, 0)).toBe('E');
    expect(dirFromVec(0, 1)).toBe('S');
    expect(dirFromVec(-1, 0)).toBe('W');
    expect(dirFromVec(0, -1)).toBe('N');
    expect(dirFromVec(1, 1)).toBe('SE');
  });
});

describe('24-stage Pythagoras & square root curriculum', () => {
  it('blocks walking off an island before bridge is solved, then allows crossing once solved', () => {
    const sim = new Sim('ava');
    const b0 = BRIDGES[0];
    // Walk right up to pier 0
    sim.player.wx = b0.ax;
    sim.player.wy = b0.ay;
    const midX = (b0.ax + b0.bx) * 0.5;
    const midY = (b0.ay + b0.by) * 0.5;

    // Unsolved bridge 0 is NOT walkable
    expect(sim.walk.isWalkable(midX, midY, sim.solvedStages)).toBe(false);

    // Solve stage 0 (3,4 -> 5)
    expect(sim.openStage(0)).toBe(true);
    const incomplete = sim.submitAttempt({ stageIndex: 0, tiledA: 5, tiledB: 16, value: 5 });
    expect(incomplete.ok).toBe(false);
    expect(incomplete.code).toBe('TILES_INCOMPLETE');

    const ok = sim.submitAttempt({ stageIndex: 0, tiledA: 9, tiledB: 16, value: 5 });
    expect(ok.ok).toBe(true);
    expect(sim.solvedStages[0]).toBe(true);
    expect(sim.unlockedStage).toBe(1);
    expect(sim.walk.isWalkable(midX, midY, sim.solvedStages)).toBe(true);
  });

  it('detects classic missing-leg addition misconception in Chapter 2 Stage 5', () => {
    const sim = new Sim('kian');
    sim.setFreeExplore(true);
    sim.openStage(7); // a=9, c=15 -> b=12
    const wrongAdd = Math.sqrt(15 * 15 + 9 * 9); // ~17.49
    const fb = sim.submitAttempt({ stageIndex: 7, value: Number(wrongAdd.toFixed(2)) });
    expect(fb.ok).toBe(false);
    expect(fb.code).toBe('ADDED_INSTEAD_OF_SUBTRACTED');

    const ok = sim.submitAttempt({ stageIndex: 7, value: 12 });
    expect(ok.ok).toBe(true);
  });

  it('requires integer brackets before accepting irrational root tuning in Chapter 3', () => {
    const sim = new Sim('tara');
    sim.setFreeExplore(true);
    sim.openStage(12); // sqrt(20) in (4,5) ~4.47

    const badBounds = sim.submitAttempt({ stageIndex: 12, lowerBound: 3, upperBound: 4, value: 4.47 });
    expect(badBounds.ok).toBe(false);
    expect(badBounds.code).toBe('BOUNDS_WRONG');

    const tooShort = sim.submitAttempt({ stageIndex: 12, lowerBound: 4, upperBound: 5, value: 4.2 });
    expect(tooShort.ok).toBe(false);
    expect(tooShort.code).toBe('TOO_SHORT');

    const ok = sim.submitAttempt({ stageIndex: 12, lowerBound: 4, upperBound: 5, value: 4.47 });
    expect(ok.ok).toBe(true);
  });

  it('validates converse of Pythagoras and 2-step 3D beacon finale in Chapter 4', () => {
    const sim = new Sim('ava');
    sim.setFreeExplore(true);

    // Stage 10 converse: index 1 is (7, 24, 25)
    expect(sim.submitAttempt({ stageIndex: 18, tripleIndex: 0 }).ok).toBe(false);
    expect(sim.submitAttempt({ stageIndex: 18, tripleIndex: 1 }).ok).toBe(true);

    // Stage 12 3D beacon: base (3,4)->5, height 12 -> 13
    const badBase = sim.submitAttempt({ stageIndex: 23, baseDiagonal: 7, value: 13 });
    expect(badBase.ok).toBe(false);
    expect(badBase.code).toBe('BASE_DIAGONAL_WRONG');

    const win = sim.submitAttempt({ stageIndex: 23, baseDiagonal: 5, value: 13 });
    expect(win.ok).toBe(true);
    expect(sim.victory).toBe(false); // final answer alone cannot skip the expedition
  });

  it('is deterministic over identical movement inputs across 120 ticks', () => {
    const run = () => {
      const sim = new Sim('ava');
      sim.setMoveAxis(1, -0.5);
      for (let i = 0; i < 60; i++) sim.step();
      sim.setMoveAxis(0, 1);
      for (let i = 0; i < 60; i++) sim.step();
      return sim.snapshot();
    };
    const a = run();
    const b = run();
    expect(a.player.wx).toBeCloseTo(b.player.wx, 9);
    expect(a.player.wy).toBeCloseTo(b.player.wy, 9);
    expect(a.player.walkDist).toBeCloseTo(b.player.walkDist, 9);
    expect(a.enemies.length).toBe(b.enemies.length);
  });

  it('spawns random seeded enemies on islands 1..12, allows pulse defeat, and pauses AI in workbench', () => {
    const sim1 = new Sim('ava', 101);
    const sim2 = new Sim('ava', 202);
    expect(sim1.enemies.length).toBeGreaterThanOrEqual(12);
    expect(sim1.enemies.some((e) => e.islandId === 0)).toBe(false);
    // Different seeds produce different spawn coordinates
    expect(sim1.enemies[0].wx).not.toBeCloseTo(sim2.enemies[0].wx, 3);

    // Move player next to first enemy and trigger pulse twice to defeat it
    const target = sim1.enemies[0];
    // Isolate the enemy under test; pulse is intentionally an area attack.
    sim1.enemies = [target];
    sim1.player.wx = target.wx + 12;
    sim1.player.wy = target.wy;
    expect(sim1.triggerPulse()).toBe(true);
    expect(target.hp).toBeLessThan(target.maxHp);

    // Advance cooldown, trigger again to defeat
    for (let i = 0; i < 55; i++) sim1.step();
    sim1.player.wx = target.wx + 12;
    sim1.player.wy = target.wy;
    expect(sim1.triggerPulse()).toBe(true);
    expect(target.alive).toBe(false);
    expect(sim1.player.enemiesDefeated).toBe(1);
    expect(sim1.player.score).toBeGreaterThanOrEqual(50);

    // Workbench open pauses enemy simulation
    sim2.openStage(0);
    const e1 = sim2.enemies[1];
    const ex = e1.wx;
    const ey = e1.wy;
    for (let i = 0; i < 60; i++) sim2.step();
    expect(e1.wx).toBe(ex);
    expect(e1.wy).toBe(ey);
  });

  it('has 25 distinct islands and 24 sequential bridges with continuous walkability across every bridge', () => {
    expect(ISLANDS.length).toBe(25);
    expect(BRIDGES.length).toBe(24);
    expect(STAGES.length).toBe(24);

    const sim = new Sim('ava');
    const allSolved = Array(24).fill(true);
    for (let i = 0; i < BRIDGES.length; i++) {
      const islA = ISLANDS[i];
      const br = BRIDGES[i];
      const islB = ISLANDS[i + 1];
      // Walk from island A center -> pier A -> bridge -> pier B -> island B center
      const segments: Array<[number, number, number, number]> = [
        [islA.cx, islA.cy, br.ax, br.ay],
        [br.ax, br.ay, br.bx, br.by],
        [br.bx, br.by, islB.cx, islB.cy],
      ];
      for (const [x0, y0, x1, y1] of segments) {
        const len = Math.hypot(x1 - x0, y1 - y0);
        const steps = Math.max(4, Math.ceil(len / 5));
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const wx = x0 + (x1 - x0) * t;
          const wy = y0 + (y1 - y0) * t;
          expect(sim.walk.isWalkable(wx, wy, allSolved)).toBe(true);
        }
      }
    }
  });
});
