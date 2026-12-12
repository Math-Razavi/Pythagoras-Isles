import { describe, expect, it } from 'vitest';
import { Sim } from '../sim/sim';
import { STAGES, ISLANDS, GUARDIAN_ISLANDS } from '../sim/curriculum';
import { parseSave } from '../game/save';
import type { AttemptSubmission, CharacterId } from '../sim/types';

function answer(index: number): AttemptSubmission {
  const stage = STAGES[index];
  return { stageIndex: index, tiledA: (stage.a ?? 0) ** 2, tiledB: (stage.b ?? 0) ** 2,
    value: stage.targetValue, lowerBound: Math.floor(stage.targetValue), upperBound: Math.floor(stage.targetValue) + 1,
    tripleIndex: stage.triples?.findIndex(t => t.isRight), baseDiagonal: stage.baseHyp };
}

describe('expedition progression and combat', () => {
  it('requires clearing an island before opening its campaign workbench', () => {
    const sim = new Sim();
    expect(sim.openStage(0)).toBe(true);
    expect(sim.submitAttempt(answer(0)).ok).toBe(true);
    sim.closeWorkbench();
    expect(sim.openStage(1)).toBe(false);
    sim.setFreeExplore(true);
    expect(sim.openStage(1)).toBe(true);
  });

  it('cannot submit a locked answer, fractional indices, or NaN tile counts', () => {
    const sim = new Sim();
    expect(sim.submitAttempt(answer(23)).code).toBe('STAGE_LOCKED');
    expect(sim.openStage(NaN)).toBe(false);
    expect(sim.openStage(0.5)).toBe(false);
    const before = sim.player.wx;
    sim.teleportToIsland(0.5);
    expect(sim.player.wx).toBe(before);
    sim.openStage(0);
    expect(sim.submitAttempt({ ...answer(0), tiledA: NaN }).ok).toBe(false);
    expect(sim.victory).toBe(false);
  });

  it('has four distinct guardian encounters and mathematically consistent stages', () => {
    const sim = new Sim();
    expect(sim.enemies.filter(e => e.kind === 'guardian').map(e => e.islandId)).toEqual(GUARDIAN_ISLANDS);
    for (const stage of STAGES) {
      expect(stage.chapter).toBe(Math.floor(stage.index / 6) + 1);
      expect(stage.islandTo).toBe(stage.index + 1);
      if (stage.mode === 'square-tiling') expect(stage.a! ** 2 + stage.b! ** 2).toBe(stage.c! ** 2);
      if (stage.mode === 'radical-tuner') expect(stage.targetValue ** 2).toBeCloseTo(stage.radicand!);
      if (stage.mode === 'beacon-3d') expect(stage.targetValue ** 2).toBeCloseTo(stage.a! ** 2 + stage.b! ** 2 + stage.towerZ! ** 2);
      for (const triple of stage.triples ?? []) expect(triple.a ** 2 + triple.b ** 2 === triple.c ** 2).toBe(triple.isRight);
    }
  });

  it('blocks repeated casts on cooldown and pauses combat while learning', () => {
    const sim = new Sim();
    expect(sim.useAbility('pulse')).toBe(true);
    expect(sim.useAbility('pulse')).toBe(false);
    expect(sim.useAbility('dash')).toBe(true);
    expect(sim.useAbility('dash')).toBe(false);
    expect(sim.useAbility('special')).toBe(true);
    expect(sim.useAbility('special')).toBe(false);
    sim.openStage(0);
    const enemyBefore = { ...sim.enemies[0] };
    expect(sim.useAbility('special')).toBe(false);
    for (let i = 0; i < 60; i++) sim.step();
    expect(sim.enemies[0].wx).toBe(enemyBefore.wx);
    expect(sim.enemies[0].wy).toBe(enemyBefore.wy);
  });

  it('dashes through collision-safe steps and keeps the player on land', () => {
    const sim = new Sim();
    sim.setMoveAxis(1, 0);
    sim.useAbility('dash');
    const start = sim.player.wx;
    for (let i = 0; i < 12; i++) sim.step();
    expect(sim.player.wx - start).toBeGreaterThan(70);
    expect(sim.walk.isWalkable(sim.player.wx, sim.player.wy, sim.solvedStages)).toBe(true);
  });

  it('gives each character a working special with a different combat benefit', () => {
    for (const character of ['ava', 'kian', 'tara'] as CharacterId[]) {
      const sim = new Sim(character);
      const enemy = sim.enemies[0]; sim.enemies = [enemy];
      sim.player.wx = enemy.wx + 20; sim.player.wy = enemy.wy; sim.player.hp = 40;
      expect(sim.useAbility('special')).toBe(true);
      expect(enemy.hp).toBeLessThan(enemy.maxHp);
      if (character === 'ava') expect(sim.player.hp).toBeGreaterThan(40);
      if (character === 'kian') expect(sim.player.shield).toBeGreaterThan(0);
      if (character === 'tara' && enemy.alive) expect(enemy.stateTimer).toBe(1.8);
    }
  });

  it('telegraphs a guardian volley and increases it below half health', () => {
    const sim = new Sim(); const boss = sim.enemies.find(e => e.kind === 'guardian')!;
    sim.enemies = [boss]; sim.teleportToIsland(boss.islandId);
    boss.wx = sim.player.wx + 90; boss.wy = sim.player.wy; boss.state = 'windup'; boss.stateTimer = 0.01;
    boss.aimX = sim.player.wx; boss.aimY = sim.player.wy;
    sim.step(); expect(sim.orbs.length).toBe(6);
    sim.orbs = []; boss.hp = boss.maxHp * 0.4; boss.state = 'windup'; boss.stateTimer = 0.01;
    sim.step(); expect(sim.orbs.length).toBe(10);
  });

  it('earns crystals, purchases upgrades and preserves progress through save validation', () => {
    const sim = new Sim('kian', 42); sim.openStage(0); sim.submitAttempt(answer(0)); sim.closeWorkbench();
    sim.player.crystals = 12;
    expect(sim.upgrade('vitality')).toBe(true);
    expect(sim.player.maxHp).toBe(125);
    const save = parseSave(JSON.stringify(sim.exportSave())); expect(save).not.toBeNull();
    const restored = new Sim(save!.character, save!.seed); restored.restoreSave(save!);
    expect(restored.player.maxHp).toBe(125); expect(restored.solvedStages[0]).toBe(true);
    expect(restored.player.crystals).toBe(8);
    expect(parseSave('{broken')).toBeNull();
    expect(parseSave(JSON.stringify({ ...save, upgrades: { power: -1, vitality: 0, haste: 0 } }))).toBeNull();
  });

  it('wins only after all answers and all guardians, then exports a restorable completed expedition', () => {
    const sim = new Sim(); sim.setFreeExplore(true);
    for (let i = 0; i < STAGES.length; i++) expect(sim.submitAttempt(answer(i)).ok).toBe(true);
    expect(sim.victory).toBe(false);
    // A controlled combat fixture keeps each guardian close through the full fight.
    for (const boss of sim.enemies.filter(e => e.kind === 'guardian')) {
      sim.teleportToIsland(boss.islandId);
      let casts = 0;
      while (boss.alive && casts < 30) {
        sim.player.wx = boss.wx + 20; sim.player.wy = boss.wy; sim.player.invulnTimer = 10;
        sim.player.pulseCooldown = 0; sim.useAbility('pulse'); casts++;
      }
      expect(boss.alive).toBe(false);
    }
    expect(sim.victory).toBe(true);
    expect(sim.snapshot().guardiansDefeated).toBe(4);
    expect(sim.drainEvents().filter(e => e.type === 'game.victory').length).toBe(1);
    const save = sim.exportSave(); const restored = new Sim(save.character, save.seed); restored.restoreSave(save);
    expect(restored.victory).toBe(true);
    expect(ISLANDS.length).toBe(25);
  });
});
