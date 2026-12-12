import { clamp, dirFromVec, dist, mulberry32, DIR8 } from '../core/math';
import { CHARACTERS } from './characters';
import { BRIDGES, ISLANDS, STAGES } from './curriculum';
import type {
  AttemptFeedback,
  AttemptSubmission,
  CharacterId,
  CompanionState,
  EnemyKind,
  EnemyOrb,
  EnemyState,
  PlayerState,
  SimEvent,
  SimSnapshot,
  Ability, CampaignSave, Pickup, Upgrade, WorldEffect,
} from './types';
import { WalkField } from './walk';

export const FIXED_DT = 1 / 60;
const PIER_INTERACT_RADIUS = 72;
const PULSE_RADIUS = 108;
const PULSE_COOLDOWN = 0.8;
const PULSE_DAMAGE = 35;

export class Sim {
  readonly dt = FIXED_DT;
  readonly walk = new WalkField();
  seed: number;
  private rng: () => number;

  tick = 0;
  timeSec = 0;

  player: PlayerState;
  companion: CompanionState;
  enemies: EnemyState[] = [];
  orbs: EnemyOrb[] = [];
  effects: WorldEffect[] = [];
  pickups: Pickup[] = [];
  private collectedPickups = new Set<number>();
  private nextEffectId = 1;
  private dashDir = { x: 0, y: 1 };
  private nextEnemyId = 1;
  private nextOrbId = 1;

  unlockedStage = 0;
  solvedStages: boolean[] = Array(STAGES.length).fill(false);
  attemptsByStage: number[] = Array(STAGES.length).fill(0);
  activeStageIndex: number | null = null;
  nearPierStageIndex: number | null = null;
  lastFeedback: AttemptFeedback | null = null;
  victory = false;
  freeExploreMode = false;

  private moveDir = { x: 0, y: 0 };
  private clickTarget: { wx: number; wy: number } | null = null;
  private route: { wx: number; wy: number }[] = [];
  private events: SimEvent[] = [];
  private lastStepUnit = 0;

  constructor(character: CharacterId = 'ava', seed = 1337) {
    this.seed = seed >>> 0;
    this.rng = mulberry32(this.seed);
    const start = ISLANDS[0];
    this.player = {
      character,
      wx: start.cx,
      wy: start.cy,
      vx: 0,
      vy: 0,
      facing: 'S',
      walkDist: 0,
      moving: false,
      stepPhase: 0,
      hp: 100,
      maxHp: 100,
      invulnTimer: 0,
      pulseCooldown: 0,
      pulseFlash: 0,
      score: 0,
      enemiesDefeated: 0,
      xp: 0, level: 1, crystals: 0, dashCooldown: 0, dashTimer: 0,
      specialCooldown: 0, shield: 0, hurtFlash: 0, combo: 0, comboTimer: 0, deaths: 0,
      upgrades: { power: 0, vitality: 0, haste: 0 },
    };
    this.companion = {
      wx: start.cx - 34,
      wy: start.cy - 22,
      facing: 'SE',
      bobPhase: 0,
    };
    this.spawnRandomEnemies();
    this.refreshNearPier();
  }

  spawnRandomEnemies(newSeed?: number): void {
    if (newSeed !== undefined) {
      this.seed = newSeed >>> 0;
      this.rng = mulberry32(this.seed);
    }
    this.enemies = [];
    this.orbs = [];
    this.nextEnemyId = 1;
    this.nextOrbId = 1;
    this.pickups = [];

    // Island 0 stays safe for peaceful onboarding; Islands 1..12 spawn 1..3 randomized enemies
    for (let islIdx = 1; islIdx < ISLANDS.length; islIdx++) {
      const isl = ISLANDS[islIdx];
      const guardian = islIdx % 6 === 0;
      const count = guardian ? 2 : 2 + Math.floor(islIdx / 9);
      this.pickups.push({ id: islIdx, wx: isl.cx + 65, wy: isl.cy - 48, kind: 'shard', value: 1 });
      for (let k = 0; k < count; k++) {
        const roll = this.rng();
        let kind: EnemyKind = 'stalker';
        if (islIdx >= 4 && roll > 0.55) kind = 'sentinel';
        if (islIdx >= 7 && roll > 0.72) kind = 'spark';
        if (islIdx >= 10 && roll < 0.35) kind = 'spark';
        if (guardian && k === 0) kind = 'guardian';

        let sx = isl.cx;
        let sy = isl.cy;
        for (let tries = 0; tries < 10; tries++) {
          const ang = this.rng() * Math.PI * 2;
          const r = 0.2 + this.rng() * 0.45;
          const cx = isl.cx + Math.cos(ang) * isl.rx * r;
          const cy = isl.cy + Math.sin(ang) * isl.ry * r;
          const nearBridge = BRIDGES.some((b) => dist(cx, cy, b.ax, b.ay) < 55 || dist(cx, cy, b.bx, b.by) < 55);
          if (!nearBridge) {
            sx = cx;
            sy = cy;
            break;
          }
        }

        const tier = Math.floor((islIdx - 1) / 6);
        const hp = kind === 'guardian' ? 220 + tier * 70 : (kind === 'stalker' ? 64 : kind === 'sentinel' ? 54 : 42) + tier * 12;
        const speed = kind === 'guardian' ? 58 : kind === 'stalker' ? 76 : kind === 'sentinel' ? 46 : 110;
        const aggroRadius = kind === 'guardian' ? 290 : kind === 'sentinel' ? 220 : 195;
        this.enemies.push({
          id: this.nextEnemyId++,
          islandId: islIdx,
          kind,
          wx: sx,
          wy: sy,
          vx: 0,
          vy: 0,
          facing: 'S',
          hp,
          maxHp: hp,
          radius: kind === 'guardian' ? 23 : 13,
          speed,
          aggroRadius,
          state: 'patrol',
          stateTimer: 0.4 + this.rng() * 1.4,
          patrolTx: sx,
          patrolTy: sy,
          aimX: sx,
          aimY: sy,
          hitFlash: 0,
          alive: true,
        });
      }
    }
  }

  triggerPulse(): boolean {
    if (this.activeStageIndex !== null || this.player.pulseCooldown > 0) return false;
    this.player.pulseCooldown = PULSE_COOLDOWN / (1 + this.player.upgrades.haste * 0.12);
    this.player.pulseFlash = 0.28;
    this.events.push({ type: 'player.pulse', wx: this.player.wx, wy: this.player.wy });
    this.effect('pulse', this.player.wx, this.player.wy, PULSE_RADIUS, 0.3);
    this.player.combo = this.player.comboTimer > 0 ? (this.player.combo % 3) + 1 : 1;
    this.player.comboTimer = 1.4;

    // Clear enemy orbs caught inside pulse
    this.orbs = this.orbs.filter((o) => dist(this.player.wx, this.player.wy, o.wx, o.wy) > PULSE_RADIUS);

    for (const en of this.enemies) {
      if (!en.alive) continue;
      const d = dist(this.player.wx, this.player.wy, en.wx, en.wy);
      if (d <= PULSE_RADIUS + en.radius) {
        const damage = PULSE_DAMAGE + this.player.upgrades.power * 9 + (this.player.level - 1) * 2 + (this.player.combo === 3 ? 16 : 0);
        // Knockback inside home island
        const nx = d > 1 ? (en.wx - this.player.wx) / d : 1;
        const ny = d > 1 ? (en.wy - this.player.wy) / d : 0;
        const isl = ISLANDS[en.islandId];
        const kx = en.wx + nx * 24;
        const ky = en.wy + ny * 24;
        if (((kx - isl.cx) / (isl.rx * 0.8)) ** 2 + ((ky - isl.cy) / (isl.ry * 0.8)) ** 2 <= 1) {
          en.wx = kx;
          en.wy = ky;
        }
        this.hitEnemy(en, damage);
      }
    }
    return true;
  }

  useAbility(ability: Ability): boolean {
    if (this.activeStageIndex !== null) return false;
    if (ability === 'pulse') return this.triggerPulse();
    const p = this.player;
    if (ability === 'dash') {
      if (p.dashCooldown > 0) return false;
      let dx = this.moveDir.x, dy = this.moveDir.y;
      if (Math.hypot(dx, dy) < 0.01 && this.clickTarget) { dx = this.clickTarget.wx - p.wx; dy = this.clickTarget.wy - p.wy; }
      if (Math.hypot(dx, dy) < 0.01) {
        const angle = Math.PI / 2 - DIR8.indexOf(p.facing) * Math.PI / 4;
        dx = Math.cos(angle); dy = Math.sin(angle);
      }
      const length = Math.hypot(dx, dy) || 1;
      this.dashDir = { x: dx / length, y: dy / length };
      p.dashCooldown = Math.max(1.4, 3.5 - p.upgrades.haste * 0.4);
      p.dashTimer = 0.2; p.invulnTimer = Math.max(p.invulnTimer, 0.3);
      this.effect('dash', p.wx, p.wy, 20, 0.35);
      this.events.push({ type: 'player.dash' });
      return true;
    }
    if (p.specialCooldown > 0) return false;
    p.specialCooldown = Math.max(4, 9 - p.upgrades.haste * 0.5);
    const radius = p.character === 'tara' ? 205 : p.character === 'ava' ? 180 : 150;
    const damage = (p.character === 'tara' ? 65 : p.character === 'ava' ? 78 : 95) + p.upgrades.power * 12;
    if (p.character === 'kian') p.shield = 55 + p.upgrades.vitality * 10;
    if (p.character === 'ava') p.hp = Math.min(p.maxHp, p.hp + 22);
    this.effect('special', p.wx, p.wy, radius, 0.7);
    this.orbs = this.orbs.filter(o => dist(p.wx, p.wy, o.wx, o.wy) > radius);
    for (const enemy of this.enemies) {
      if (enemy.alive && dist(p.wx, p.wy, enemy.wx, enemy.wy) <= radius + enemy.radius) {
        this.hitEnemy(enemy, damage);
        if (enemy.alive) enemy.stateTimer = p.character === 'tara' ? 1.8 : 0.7;
      }
    }
    this.events.push({ type: 'player.special', detail: p.character });
    return true;
  }

  private effect(kind: WorldEffect['kind'], wx: number, wy: number, radius: number, duration: number, text?: string): void {
    this.effects.push({ id: this.nextEffectId++, kind, wx, wy, radius, ttl: duration, duration, text });
    if (this.effects.length > 100) this.effects.shift();
  }

  private awardXp(amount: number): void {
    this.player.xp += amount;
    const level = Math.min(12, 1 + Math.floor(this.player.xp / 180));
    if (level > this.player.level) {
      this.player.maxHp += (level - this.player.level) * 8;
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 35);
      this.effect('heal', this.player.wx, this.player.wy, 30, 0.9, `LV ${level}`);
      this.player.level = level;
    }
  }

  private hitEnemy(enemy: EnemyState, damage: number): void {
    enemy.hp = Math.max(0, enemy.hp - damage); enemy.hitFlash = 0.22;
    this.effect('hit', enemy.wx, enemy.wy, 12, 0.65, String(damage));
    if (enemy.hp > 0) {
      enemy.state = 'recover'; enemy.stateTimer = enemy.kind === 'guardian' ? 0.16 : 0.35;
      this.events.push({ type: 'enemy.hit', wx: enemy.wx, wy: enemy.wy }); return;
    }
    enemy.alive = false;
    const boss = enemy.kind === 'guardian';
    this.player.enemiesDefeated++; this.player.score += boss ? 400 : 50;
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + (boss ? 40 : 8));
    this.awardXp(boss ? 150 : 30);
    const pickupId = 1000 + enemy.id;
    if (!this.collectedPickups.has(pickupId)) this.pickups.push({ id: pickupId, wx: enemy.wx, wy: enemy.wy, kind: 'shard', value: boss ? 5 : 1 });
    this.effect('defeat', enemy.wx, enemy.wy, boss ? 65 : 28, 0.7);
    this.events.push({ type: 'enemy.defeated', wx: enemy.wx, wy: enemy.wy, detail: enemy.kind });
    if (!this.enemies.some(e => e.alive && e.islandId === enemy.islandId)) {
      this.player.crystals += 2; this.events.push({ type: 'island.clear', detail: String(enemy.islandId) });
    }
    this.checkVictory();
  }

  upgrade(kind: Upgrade): boolean {
    if (!['power', 'vitality', 'haste'].includes(kind) || this.player.upgrades[kind] >= 3) return false;
    const cost = 4 + this.player.upgrades[kind] * 3;
    if (this.player.crystals < cost) return false;
    this.player.crystals -= cost; this.player.upgrades[kind]++;
    if (kind === 'vitality') { this.player.maxHp += 25; this.player.hp = this.player.maxHp; }
    this.events.push({ type: 'upgrade', detail: kind }); return true;
  }

  private checkVictory(): void {
    if (this.victory || !this.solvedStages.every(Boolean) || this.enemies.some(e => e.kind === 'guardian' && e.alive)) return;
    this.victory = true;
    const beacon = ISLANDS[ISLANDS.length - 1];
    this.events.push({ type: 'beacon.lit', wx: beacon.cx, wy: beacon.cy }, { type: 'game.victory' });
  }

  setCharacter(character: CharacterId): void {
    this.player.character = character;
  }

  setMoveAxis(ax: number, ay: number): void {
    const len = Math.hypot(ax, ay);
    if (len > 1e-4) {
      this.moveDir = { x: ax / len, y: ay / len };
      this.clickTarget = null;
      this.route = [];
    } else {
      this.moveDir = { x: 0, y: 0 };
    }
  }

  moveTo(wx: number, wy: number): void {
    if (!Number.isFinite(wx) || !Number.isFinite(wy)) return;
    this.route = [];
    this.clickTarget = { wx, wy };
  }

  crossBridge(index: number): boolean {
    const bridge = BRIDGES[index];
    if (!bridge || (!this.freeExploreMode && !this.solvedStages[index])) return false;
    this.closeWorkbench(); this.stopMovement();
    const destination = ISLANDS[bridge.toIsland];
    this.clickTarget = { wx: bridge.ax, wy: bridge.ay };
    this.route = [{ wx: bridge.bx, wy: bridge.by }, { wx: destination.cx, wy: destination.cy }];
    return true;
  }

  stopMovement(): void {
    this.moveDir = { x: 0, y: 0 };
    this.clickTarget = null;
    this.route = [];
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.moving = false;
  }

  setFreeExplore(enabled: boolean): void {
    this.freeExploreMode = enabled;
  }

  nearestIslandIndex(): number {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < ISLANDS.length; i++) {
      const d = dist(this.player.wx, this.player.wy, ISLANDS[i].cx, ISLANDS[i].cy);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  teleportToIsland(islandId: number): void {
    if (!Number.isInteger(islandId) || islandId < 0 || islandId >= ISLANDS.length) return;
    const isl = ISLANDS[clamp(islandId, 0, ISLANDS.length - 1)];
    this.player.wx = isl.cx;
    this.player.wy = isl.cy;
    this.companion.wx = isl.cx - 30;
    this.companion.wy = isl.cy - 18;
    this.stopMovement();
    this.refreshNearPier();
  }

  openStage(stageIndex: number): boolean {
    if (!Number.isInteger(stageIndex) || stageIndex < 0 || stageIndex >= STAGES.length) return false;
    if (!this.freeExploreMode && stageIndex > this.unlockedStage) return false;
    if (!this.freeExploreMode && !this.solvedStages[stageIndex] && this.enemies.some(e => e.alive && e.islandId === stageIndex)) return false;
    this.activeStageIndex = stageIndex;
    this.lastFeedback = null;
    this.stopMovement();
    this.events.push({ type: 'stage.open', stageIndex });
    return true;
  }

  openNearestPier(): boolean {
    this.refreshNearPier();
    if (this.nearPierStageIndex === null) return false;
    return this.openStage(this.nearPierStageIndex);
  }

  closeWorkbench(): void {
    this.activeStageIndex = null;
  }

  step(): void {
    this.tick++;
    this.timeSec = this.tick * this.dt;

    // 1. Resolve directional or click-to-move steering when workbench is closed
    let wantX = this.moveDir.x;
    let wantY = this.moveDir.y;
    const dashing = this.player.dashTimer > 0;
    if (dashing) { wantX = this.dashDir.x; wantY = this.dashDir.y; }

    if (this.activeStageIndex === null && Math.hypot(wantX, wantY) < 1e-4 && this.clickTarget) {
      const dx = this.clickTarget.wx - this.player.wx;
      const dy = this.clickTarget.wy - this.player.wy;
      const d = Math.hypot(dx, dy);
      if (d <= 6) {
        this.clickTarget = this.route.shift() ?? null;
      } else {
        wantX = dx / d;
        wantY = dy / d;
      }
    }

    if (this.activeStageIndex === null && Math.hypot(wantX, wantY) > 1e-4) {
      const speed = dashing ? 620 : CHARACTERS[this.player.character].speed + this.player.upgrades.haste * 10;
      const stepDx = wantX * speed * this.dt;
      const stepDy = wantY * speed * this.dt;
      const res = this.walk.moveWithSlide(
        this.player.wx,
        this.player.wy,
        stepDx,
        stepDy,
        this.solvedStages,
        this.freeExploreMode
      );
      const movedDist = dist(this.player.wx, this.player.wy, res.wx, res.wy);
      this.player.wx = res.wx;
      this.player.wy = res.wy;
      this.player.vx = movedDist > 1e-5 ? (stepDx / this.dt) : 0;
      this.player.vy = movedDist > 1e-5 ? (stepDy / this.dt) : 0;
      this.player.facing = dirFromVec(wantX, wantY, this.player.facing);
      this.player.moving = movedDist > 0.05;
      this.player.walkDist += movedDist;

      // Distance-driven footstep events (stride ~22 wu per step)
      const stepUnit = Math.floor(this.player.walkDist / 22);
      if (stepUnit > this.lastStepUnit) {
        this.lastStepUnit = stepUnit;
        this.player.stepPhase = stepUnit % 2;
        this.events.push({ type: 'step.foot', wx: this.player.wx, wy: this.player.wy });
      }
      if (!res.moved) this.clickTarget = null;
    } else {
      this.player.vx = 0;
      this.player.vy = 0;
      this.player.moving = false;
    }

    // 2. Player cooldowns & enemy AI (paused calmly while math workbench is open)
    if (this.player.invulnTimer > 0) this.player.invulnTimer = Math.max(0, this.player.invulnTimer - this.dt);
    if (this.player.pulseCooldown > 0) this.player.pulseCooldown = Math.max(0, this.player.pulseCooldown - this.dt);
    if (this.player.pulseFlash > 0) this.player.pulseFlash = Math.max(0, this.player.pulseFlash - this.dt);
    for (const field of ['dashCooldown', 'dashTimer', 'specialCooldown', 'hurtFlash', 'comboTimer'] as const) this.player[field] = Math.max(0, this.player[field] - this.dt);
    for (const effect of this.effects) effect.ttl -= this.dt;
    this.effects = this.effects.filter(e => e.ttl > 0);

    if (this.activeStageIndex === null) {
      this.stepEnemies();
      this.stepOrbs();
      this.stepPickups();
      if (!this.enemies.some(e => e.alive && dist(e.wx, e.wy, this.player.wx, this.player.wy) < 260)) this.player.hp = Math.min(this.player.maxHp, this.player.hp + this.dt * 2.5);
    }

    // 3. Smooth companion survey drone follow (orbits gently beside player)
    const targetCompX = this.player.wx - 28 + Math.cos(this.timeSec * 1.4) * 8;
    const targetCompY = this.player.wy - 24 + Math.sin(this.timeSec * 1.9) * 6;
    const cdx = targetCompX - this.companion.wx;
    const cdy = targetCompY - this.companion.wy;
    this.companion.wx += cdx * Math.min(1, 5.5 * this.dt);
    this.companion.wy += cdy * Math.min(1, 5.5 * this.dt);
    if (Math.hypot(cdx, cdy) > 1.5) {
      this.companion.facing = dirFromVec(cdx, cdy, this.companion.facing);
    }
    this.companion.bobPhase = this.timeSec * 3.2;

    // 4. Pier proximity check
    this.refreshNearPier();
  }

  private damagePlayer(amount: number, fromX: number, fromY: number): void {
    if (this.player.invulnTimer > 0) return;
    const absorbed = Math.min(this.player.shield, amount);
    this.player.shield -= absorbed; amount -= absorbed;
    this.player.hp = Math.max(0, this.player.hp - amount);
    this.player.hurtFlash = 0.3;
    this.effect('hit', this.player.wx, this.player.wy, 16, 0.7, `−${amount}`);
    this.player.invulnTimer = 0.9;
    this.events.push({ type: 'player.hurt', wx: this.player.wx, wy: this.player.wy });

    const d = dist(fromX, fromY, this.player.wx, this.player.wy);
    if (d > 1) {
      const kx = ((this.player.wx - fromX) / d) * 18;
      const ky = ((this.player.wy - fromY) / d) * 18;
      const res = this.walk.moveWithSlide(this.player.wx, this.player.wy, kx, ky, this.solvedStages, this.freeExploreMode);
      this.player.wx = res.wx;
      this.player.wy = res.wy;
    }

    if (this.player.hp <= 0) {
      // Safe respawn at current island center with full HP
      let checkpoint = this.nearestIslandIndex();
      while (checkpoint > 0 && this.enemies.some(e => e.alive && e.islandId === checkpoint)) checkpoint--;
      const isl = ISLANDS[checkpoint];
      this.player.wx = isl.cx;
      this.player.wy = isl.cy;
      this.player.hp = this.player.maxHp;
      this.player.deaths++; this.player.invulnTimer = 3; this.player.shield = 0;
      this.companion.wx = isl.cx - 28; this.companion.wy = isl.cy - 22;
      this.effect('respawn', isl.cx, isl.cy, 65, 1);
      this.events.push({ type: 'player.respawn' });
      this.orbs = [];
      this.stopMovement();
    }
  }

  private stepEnemies(): void {
    for (const en of this.enemies) {
      if (!en.alive) continue;
      if (en.hitFlash > 0) en.hitFlash = Math.max(0, en.hitFlash - this.dt);
      const isl = ISLANDS[en.islandId];
      const dPlayer = dist(en.wx, en.wy, this.player.wx, this.player.wy);
      const playerOnMyIsland =
        ((this.player.wx - isl.cx) / (isl.rx * 1.05)) ** 2 + ((this.player.wy - isl.cy) / (isl.ry * 1.05)) ** 2 <= 1;

      en.stateTimer -= this.dt;

      if (en.state === 'recover') {
        en.vx = 0;
        en.vy = 0;
        if (en.stateTimer <= 0) en.state = 'patrol';
        continue;
      }

      if (en.state === 'windup') {
        en.vx = 0;
        en.vy = 0;
        if (en.stateTimer <= 0) {
          if (en.kind === 'guardian') {
            const count = en.hp < en.maxHp * 0.5 ? 10 : 6;
            const aim = Math.atan2(en.aimY - en.wy, en.aimX - en.wx);
            for (let i = 0; i < count; i++) {
              const angle = aim + i / count * Math.PI * 2;
              this.orbs.push({ id: this.nextOrbId++, wx: en.wx, wy: en.wy, vx: Math.cos(angle) * 112, vy: Math.sin(angle) * 112, radius: 8, ttl: 2.5, kind: 'guardian' });
            }
            if (dPlayer < 68) this.damagePlayer(22, en.wx, en.wy);
            en.state = 'recover'; en.stateTimer = 1.2;
          } else if (en.kind === 'sentinel') {
            const dx = en.aimX - en.wx;
            const dy = en.aimY - en.wy;
            const dl = Math.hypot(dx, dy) || 1;
            const orbSpeed = 135;
            this.orbs.push({
              id: this.nextOrbId++,
              wx: en.wx,
              wy: en.wy,
              vx: (dx / dl) * orbSpeed,
              vy: (dy / dl) * orbSpeed,
              radius: 7,
              ttl: 2.2,
              kind: en.kind,
            });
            en.state = 'recover';
            en.stateTimer = 1.1;
          } else {
            // Lunge strike
            if (en.kind === 'spark') {
              const dx = en.aimX - en.wx, dy = en.aimY - en.wy;
              const length = Math.hypot(dx, dy) || 1;
              const nx = en.wx + dx / length * Math.min(58, length);
              const ny = en.wy + dy / length * Math.min(58, length);
              if (((nx - isl.cx) / (isl.rx * 0.85)) ** 2 + ((ny - isl.cy) / (isl.ry * 0.85)) ** 2 < 1) { en.wx = nx; en.wy = ny; }
              if (dist(en.wx, en.wy, this.player.wx, this.player.wy) < 34) this.damagePlayer(12, en.wx, en.wy);
            } else if (dPlayer <= 52) this.damagePlayer(15, en.wx, en.wy);
            en.state = 'recover';
            en.stateTimer = 0.75;
          }
        }
        continue;
      }

      if (playerOnMyIsland && dPlayer <= en.aggroRadius) {
        en.state = 'chase';
        if ((en.kind === 'sentinel' && dPlayer <= 155) || (en.kind === 'guardian' && dPlayer <= 190)) {
          en.state = 'windup';
          en.stateTimer = en.kind === 'guardian' ? 1.05 : 0.7;
          en.aimX = this.player.wx;
          en.aimY = this.player.wy;
          en.facing = dirFromVec(en.aimX - en.wx, en.aimY - en.wy, en.facing);
          continue;
        }
        if (en.kind !== 'sentinel' && en.kind !== 'guardian' && dPlayer <= (en.kind === 'spark' ? 60 : 34)) {
          en.state = 'windup';
          en.stateTimer = en.kind === 'spark' ? 0.55 : 0.42;
          en.aimX = this.player.wx;
          en.aimY = this.player.wy;
          continue;
        }
        const dx = this.player.wx - en.wx;
        const dy = this.player.wy - en.wy;
        const dl = Math.hypot(dx, dy) || 1;
        const stepX = (dx / dl) * en.speed * this.dt;
        const stepY = (dy / dl) * en.speed * this.dt;
        const nx = en.wx + stepX;
        const ny = en.wy + stepY;
        if (((nx - isl.cx) / (isl.rx * 0.82)) ** 2 + ((ny - isl.cy) / (isl.ry * 0.82)) ** 2 <= 1) {
          en.wx = nx;
          en.wy = ny;
          en.vx = stepX / this.dt;
          en.vy = stepY / this.dt;
          en.facing = dirFromVec(dx, dy, en.facing);
        }
      } else {
        en.state = 'patrol';
        const dp = dist(en.wx, en.wy, en.patrolTx, en.patrolTy);
        if (dp < 10 || en.stateTimer <= 0) {
          const ang = this.rng() * Math.PI * 2;
          const rad = 0.25 + this.rng() * 0.45;
          en.patrolTx = isl.cx + Math.cos(ang) * isl.rx * rad;
          en.patrolTy = isl.cy + Math.sin(ang) * isl.ry * rad;
          en.stateTimer = 1.6 + this.rng() * 2.0;
        } else {
          const dx = en.patrolTx - en.wx;
          const dy = en.patrolTy - en.wy;
          const dl = Math.hypot(dx, dy) || 1;
          en.wx += (dx / dl) * en.speed * 0.55 * this.dt;
          en.wy += (dy / dl) * en.speed * 0.55 * this.dt;
          en.vx = (dx / dl) * en.speed * 0.55;
          en.vy = (dy / dl) * en.speed * 0.55;
          en.facing = dirFromVec(dx, dy, en.facing);
        }
      }
    }
  }

  private stepOrbs(): void {
    const keep: EnemyOrb[] = [];
    for (const o of this.orbs) {
      o.ttl -= this.dt;
      if (o.ttl <= 0) continue;
      o.wx += o.vx * this.dt;
      o.wy += o.vy * this.dt;
      if (dist(o.wx, o.wy, this.player.wx, this.player.wy) <= o.radius + 10) {
        this.damagePlayer(o.kind === 'guardian' ? 18 : 12, o.wx, o.wy);
        continue;
      }
      keep.push(o);
    }
    this.orbs = keep;
  }

  private stepPickups(): void {
    this.pickups = this.pickups.filter(pickup => {
      if (this.collectedPickups.has(pickup.id)) return false;
      const distance = dist(pickup.wx, pickup.wy, this.player.wx, this.player.wy);
      if (distance > 75) return true;
      if (distance > 18) {
        pickup.wx += (this.player.wx - pickup.wx) * 9 * this.dt;
        pickup.wy += (this.player.wy - pickup.wy) * 9 * this.dt;
        return true;
      }
      this.collectedPickups.add(pickup.id);
      if (pickup.kind === 'shard') this.player.crystals += pickup.value;
      else this.player.hp = Math.min(this.player.maxHp, this.player.hp + pickup.value);
      this.effect('heal', pickup.wx, pickup.wy, 15, 0.7, `+${pickup.value}`);
      this.events.push({ type: 'pickup' }); return false;
    });
  }

  private refreshNearPier(): void {
    let bestIdx: number | null = null;
    let bestD = PIER_INTERACT_RADIUS;
    for (let i = 0; i < BRIDGES.length; i++) {
      if (!this.freeExploreMode && i > this.unlockedStage) continue;
      const b = BRIDGES[i];
      const d = dist(this.player.wx, this.player.wy, b.ax, b.ay);
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    this.nearPierStageIndex = bestIdx;
  }

  /** Evaluates a student's mathematical submission for a stage and emits feedback/events. */
  submitAttempt(sub: AttemptSubmission): AttemptFeedback {
    const spec = STAGES[sub.stageIndex];
    if (!spec) {
      const fb: AttemptFeedback = {
        ok: false,
        code: 'INVALID_INPUT',
        message: { fa: 'مرحله معتبر نیست.', en: 'Invalid stage index.' },
        hintIndex: 0,
      };
      this.lastFeedback = fb;
      return fb;
    }

    if (!this.freeExploreMode && (sub.stageIndex > this.unlockedStage || this.activeStageIndex !== sub.stageIndex)) {
      const feedback: AttemptFeedback = { ok: false, code: 'STAGE_LOCKED', message: { fa: 'ابتدا مسیر این مرحله و میز کار را باز کن.', en: 'Unlock this crossing and open its workbench first.' }, hintIndex: 0 };
      this.lastFeedback = feedback; return feedback;
    }
    this.attemptsByStage[spec.index]++;
    const attempts = this.attemptsByStage[spec.index];
    const hintIdx = Math.min(spec.formulaHint.length - 1, Math.max(0, attempts - 1));

    let fb: AttemptFeedback;

    if (spec.mode === 'square-tiling') {
      const needA = (spec.a ?? 0) ** 2;
      const needB = (spec.b ?? 0) ** 2;
      const tiledA = sub.tiledA ?? 0;
      const tiledB = sub.tiledB ?? 0;
      const val = sub.value ?? NaN;
      if (!Number.isInteger(tiledA) || !Number.isInteger(tiledB) || tiledA !== needA || tiledB !== needB) {
        fb = {
          ok: false,
          code: 'TILES_INCOMPLETE',
          message: {
            fa: `ابتدا مربع هر دو ضلع را کامل کن (${tiledA}/${needA} و ${tiledB}/${needB}).`,
            en: `Fill both leg squares first (${tiledA}/${needA} and ${tiledB}/${needB}).`,
          },
          hintIndex: 0,
          computedSum: tiledA + tiledB,
        };
      } else if (!Number.isFinite(val)) {
        fb = {
          ok: false,
          code: 'INVALID_INPUT',
          message: { fa: 'یک عدد برای طول پل وارد کن.', en: 'Enter a numeric bridge length.' },
          hintIndex: hintIdx,
        };
      } else if (Math.abs(val - spec.targetValue) <= spec.tolerance) {
        fb = {
          ok: true,
          code: 'CORRECT',
          message: {
            fa: `آفرین! ${spec.a}² + ${spec.b}² = ${needA + needB} = ${spec.targetValue}². پل نورانی ساخته شد!`,
            en: `Well done! ${spec.a}² + ${spec.b}² = ${needA + needB} = ${spec.targetValue}². Bridge locked!`,
          },
          hintIndex: hintIdx,
          computedSum: needA + needB,
        };
      } else {
        fb = {
          ok: false,
          code: val < spec.targetValue ? 'TOO_SHORT' : 'TOO_LONG',
          message: val < spec.targetValue
            ? {
                fa: `طول ${val} کوتاه است! مربعِ ${val} برابر ${val * val} است ولی ما به ${needA + needB} نیاز داریم.`,
                en: `Length ${val} is too short! ${val}² = ${val * val}, but we need ${needA + needB}.`,
              }
            : {
                fa: `طول ${val} بیش از حد بلند است! مربعِ ${val} برابر ${val * val} است نه ${needA + needB}.`,
                en: `Length ${val} overshoots! ${val}² = ${val * val}, not ${needA + needB}.`,
              },
          hintIndex: hintIdx,
          computedSum: needA + needB,
        };
      }
    } else if (spec.mode === 'solve-side') {
      const val = sub.value ?? NaN;
      if (!Number.isFinite(val) || val <= 0) {
        fb = {
          ok: false,
          code: 'INVALID_INPUT',
          message: { fa: 'یک عدد مثبت وارد کن.', en: 'Enter a positive number.' },
          hintIndex: hintIdx,
        };
      } else if (Math.abs(val - spec.targetValue) <= spec.tolerance) {
        fb = {
          ok: true,
          code: 'CORRECT',
          message: {
            fa: `دقیق بود! مقدار مجهول برابر ${spec.targetValue} است و پل قفل شد.`,
            en: `Exact match! The missing side is ${spec.targetValue}. Bridge constructed!`,
          },
          hintIndex: hintIdx,
        };
      } else {
        // Detect classic student trap: when finding a missing leg (c known), student added c^2 + leg^2!
        const missingLeg = spec.c !== null && (spec.a === null || spec.b === null);
        if (missingLeg) {
          const knownLeg = spec.a ?? spec.b ?? 0;
          const wrongSumRoot = Math.sqrt((spec.c ?? 0) ** 2 + knownLeg ** 2);
          if (Math.abs(val - wrongSumRoot) <= 0.35 || val > (spec.c ?? 0)) {
            fb = {
              ok: false,
              code: 'ADDED_INSTEAD_OF_SUBTRACTED',
              message: {
                fa: `مراقب باش! وتر (${spec.c}) بزرگ‌ترین ضلع مثلث است؛ ضلعِ مجهول نمی‌تواند از وتر بزرگ‌تر باشد. باید c² − ضلع² را کم کنی نه جمع!`,
                en: `Watch out! The hypotenuse (${spec.c}) is always the longest side. Subtract c² − leg² instead of adding!`,
              },
              hintIndex: hintIdx,
            };
          } else {
            fb = {
              ok: false,
              code: val < spec.targetValue ? 'TOO_SHORT' : 'TOO_LONG',
              message: val < spec.targetValue
                ? { fa: 'کوتاه است و به پایه نمی‌رسد. مربع‌ها را دوباره بررسی کن.', en: 'Too short to reach the pier. Recheck the squares.' }
                : { fa: 'بیش از حد بلند است و از تکیه‌گاه رد می‌شود.', en: 'Too long — it overshoots the pier.' },
              hintIndex: hintIdx,
            };
          }
        } else {
          fb = {
            ok: false,
            code: val < spec.targetValue ? 'TOO_SHORT' : 'TOO_LONG',
            message: val < spec.targetValue
              ? { fa: `طول ${val} کوتاه‌تر از وترِ واقعی است و در آب افتاد!`, en: `Length ${val} fell short into the channel!` }
              : { fa: `طول ${val} بلندتر از وترِ واقعی است و قفل نشد.`, en: `Length ${val} overshot the opposite anchor!` },
            hintIndex: hintIdx,
          };
        }
      }
    } else if (spec.mode === 'radical-tuner') {
      const n = spec.radicand ?? 0;
      const expLo = Math.floor(spec.targetValue);
      const expHi = expLo + 1;
      const lo = sub.lowerBound;
      const hi = sub.upperBound;
      const val = sub.value ?? NaN;
      if (lo !== expLo || hi !== expHi) {
        fb = {
          ok: false,
          code: 'BOUNDS_WRONG',
          message: {
            fa: `اول بازهٔ صحیح را انتخاب کن: کدام دو مربع کامل درست قبل و بعد از ${n} هستند؟`,
            en: `First bracket √${n}: which two consecutive perfect squares surround ${n}?`,
          },
          hintIndex: 0,
          expectedRange: [expLo, expHi],
        };
      } else if (!Number.isFinite(val)) {
        fb = {
          ok: false,
          code: 'INVALID_INPUT',
          message: { fa: 'طول تلسکوپی پل را تنظیم کن.', en: 'Tune the telescopic bridge slider.' },
          hintIndex: hintIdx,
        };
      } else if (Math.abs(val - spec.targetValue) <= spec.tolerance) {
        fb = {
          ok: true,
          code: 'CORRECT',
          message: {
            fa: `عالی! ${expLo} < √${n} < ${expHi} و تقریبِ ${val.toFixed(2)} پل را روی فنر قفل کرد!`,
            en: `Spot on! ${expLo} < √${n} < ${expHi} and ${val.toFixed(2)} locked the telescopic bridge!`,
          },
          hintIndex: hintIdx,
          expectedRange: [expLo, expHi],
        };
      } else {
        const sq = +(val * val).toFixed(2);
        fb = {
          ok: false,
          code: val < spec.targetValue ? 'TOO_SHORT' : 'TOO_LONG',
          message: val < spec.targetValue
            ? {
                fa: `عدد ${val.toFixed(2)} کمی کوچک است (${val.toFixed(2)}² ≈ ${sq} < ${n}). کمی جلوتر ببر.`,
                en: `${val.toFixed(2)} is a bit short (${val.toFixed(2)}² ≈ ${sq} < ${n}). Slide slightly higher.`,
              }
            : {
                fa: `عدد ${val.toFixed(2)} کمی بزرگ است (${val.toFixed(2)}² ≈ ${sq} > ${n}). کمی عقب‌تر برگردان.`,
                en: `${val.toFixed(2)} is a bit long (${val.toFixed(2)}² ≈ ${sq} > ${n}). Slide slightly lower.`,
              },
          hintIndex: hintIdx,
          expectedRange: [expLo, expHi],
        };
      }
    } else if (spec.mode === 'converse') {
      const idx = sub.tripleIndex ?? -1;
      const opt = spec.triples?.[idx];
      if (!opt) {
        fb = {
          ok: false,
          code: 'INVALID_INPUT',
          message: { fa: 'یکی از سه سازه را انتخاب کن.', en: 'Select one of the three timber frames.' },
          hintIndex: 0,
        };
      } else if (opt.isRight) {
        fb = {
          ok: true,
          code: 'CORRECT',
          message: {
            fa: `تأیید شد! ${opt.a}² + ${opt.b}² = ${opt.a ** 2 + opt.b ** 2} = ${opt.c}² پس دقیقاً قائم‌الزاویه است.`,
            en: `Approved! ${opt.a}² + ${opt.b}² = ${opt.a ** 2 + opt.b ** 2} = ${opt.c}², a true 90° frame.`,
          },
          hintIndex: hintIdx,
        };
      } else {
        const sum = opt.a ** 2 + opt.b ** 2;
        const c2 = opt.c ** 2;
        fb = {
          ok: false,
          code: 'NOT_RIGHT_TRIANGLE',
          message: {
            fa: `این سازه کج است و فرو ریخت! ${opt.a}² + ${opt.b}² = ${sum} ولی ${opt.c}² = ${c2} است.`,
            en: `That frame collapsed! ${opt.a}² + ${opt.b}² = ${sum}, whereas ${opt.c}² = ${c2}.`,
          },
          hintIndex: hintIdx,
          computedSum: sum,
        };
      }
    } else {
      // beacon-3d
      const baseD = sub.baseDiagonal ?? NaN;
      const val = sub.value ?? NaN;
      const expBase = spec.baseHyp ?? 5;
      if (!Number.isFinite(baseD) || Math.abs(baseD - expBase) > 0.05) {
        fb = {
          ok: false,
          code: 'BASE_DIAGONAL_WRONG',
          message: {
            fa: `ابتدا قطر روی زمین را درست پیدا کن: √(${spec.a}² + ${spec.b}²) = ?`,
            en: `First compute the ground diagonal: √(${spec.a}² + ${spec.b}²) = ?`,
          },
          hintIndex: 0,
        };
      } else if (!Number.isFinite(val) || Math.abs(val - spec.targetValue) > spec.tolerance) {
        fb = {
          ok: false,
          code: val < spec.targetValue ? 'TOO_SHORT' : 'TOO_LONG',
          message: {
            fa: `حالا با قطر کف (${expBase}) و ارتفاع برج (${spec.towerZ}) کابل مورب را حساب کن: √(${expBase}² + ${spec.towerZ}²).`,
            en: `Now combine ground diagonal (${expBase}) and height (${spec.towerZ}): √(${expBase}² + ${spec.towerZ}²).`,
          },
          hintIndex: Math.max(1, hintIdx),
        };
      } else {
        fb = {
          ok: true,
          code: 'CORRECT',
          message: {
            fa: `فانوس بزرگ فیثاغورس روشن شد! d = ${expBase} و کابل فضایی L = ${spec.targetValue}!`,
            en: `Grand Beacon lit! Ground diagonal d = ${expBase}, 3D cable L = ${spec.targetValue}!`,
          },
          hintIndex: hintIdx,
        };
      }
    }

    this.lastFeedback = fb;
    if (fb.ok) {
      const wasSolved = this.solvedStages[spec.index];
      this.solvedStages[spec.index] = true;
      if (!wasSolved) {
        this.player.score += 100;
        this.awardXp(70); this.player.crystals += 2;
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 40);
        if (spec.index + 1 > this.unlockedStage && spec.index + 1 < STAGES.length) {
          this.unlockedStage = spec.index + 1;
        }
        const b = BRIDGES[spec.index];
        this.events.push({ type: 'bridge.attempt.ok', stageIndex: spec.index, wx: b.ax, wy: b.ay });
        this.events.push({ type: 'bridge.locked', stageIndex: spec.index, wx: (b.ax + b.bx) * 0.5, wy: (b.ay + b.by) * 0.5 });
        if ((spec.index + 1) % 6 === 0) {
          this.events.push({ type: 'chapter.clear', stageIndex: spec.index });
        }
        this.checkVictory();
      }
    } else {
      const b = BRIDGES[spec.index];
      this.events.push({ type: 'bridge.attempt.fail', stageIndex: spec.index, wx: b.ax, wy: b.ay, detail: fb.code });
    }
    return fb;
  }

  drainEvents(): SimEvent[] {
    if (this.events.length === 0) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  exportSave(): CampaignSave {
    return { version: 2, character: this.player.character, seed: this.seed, solvedStages: [...this.solvedStages],
      attemptsByStage: [...this.attemptsByStage], defeatedEnemies: this.enemies.filter(e => !e.alive).map(e => e.id),
      collectedPickups: [...this.collectedPickups], island: this.nearestIslandIndex(), score: this.player.score,
      xp: this.player.xp, crystals: this.player.crystals, upgrades: { ...this.player.upgrades },
      enemiesDefeated: this.player.enemiesDefeated, deaths: this.player.deaths, timeSec: this.timeSec };
  }

  restoreSave(save: CampaignSave): void {
    this.solvedStages = [...save.solvedStages]; this.attemptsByStage = [...save.attemptsByStage];
    const firstUnsolved = this.solvedStages.findIndex(s => !s);
    this.unlockedStage = firstUnsolved < 0 ? STAGES.length - 1 : firstUnsolved;
    const dead = new Set(save.defeatedEnemies);
    for (const enemy of this.enemies) if (dead.has(enemy.id)) { enemy.alive = false; enemy.hp = 0; }
    this.collectedPickups = new Set(save.collectedPickups);
    this.pickups = this.pickups.filter(p => !this.collectedPickups.has(p.id));
    for (const enemy of this.enemies) if (!enemy.alive && !this.collectedPickups.has(1000 + enemy.id)) this.pickups.push({ id: 1000 + enemy.id, wx: enemy.wx, wy: enemy.wy, kind: 'shard', value: enemy.kind === 'guardian' ? 5 : 1 });
    this.player.upgrades = { ...save.upgrades };
    this.player.xp = save.xp; this.player.level = Math.min(12, 1 + Math.floor(save.xp / 180));
    this.player.maxHp = 100 + (this.player.level - 1) * 8 + save.upgrades.vitality * 25;
    this.player.hp = this.player.maxHp; this.player.crystals = save.crystals; this.player.score = save.score;
    this.player.enemiesDefeated = save.enemiesDefeated; this.player.deaths = save.deaths;
    this.tick = Math.round(save.timeSec / this.dt); this.timeSec = this.tick * this.dt;
    this.teleportToIsland(Math.min(save.island, this.solvedStages.filter(Boolean).length));
    this.player.invulnTimer = 2; this.checkVictory();
  }

  snapshot(): SimSnapshot {
    return {
      tick: this.tick,
      timeSec: this.timeSec,
      seed: this.seed,
      player: { ...this.player, upgrades: { ...this.player.upgrades } },
      companion: { ...this.companion },
      enemies: this.enemies.map((e) => ({ ...e })),
      orbs: this.orbs.map((o) => ({ ...o })),
      effects: this.effects.map(e => ({ ...e })), pickups: this.pickups.map(p => ({ ...p })),
      clearedIslands: ISLANDS.map(isl => !this.enemies.some(e => e.alive && e.islandId === isl.id)),
      remainingEnemies: this.enemies.filter(e => e.alive && e.islandId === this.nearestIslandIndex()).length,
      guardiansDefeated: this.enemies.filter(e => e.kind === 'guardian' && !e.alive).length,
      unlockedStage: this.unlockedStage,
      solvedStages: [...this.solvedStages],
      activeStageIndex: this.activeStageIndex,
      nearPierStageIndex: this.nearPierStageIndex,
      currentIslandIndex: this.nearestIslandIndex(),
      attemptsByStage: [...this.attemptsByStage],
      lastFeedback: this.lastFeedback,
      victory: this.victory,
      freeExploreMode: this.freeExploreMode,
    };
  }
}
