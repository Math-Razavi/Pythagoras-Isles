import type { Dir8 } from '../core/math';

export type Lang = 'fa' | 'en';

export type CharacterId = 'ava' | 'kian' | 'tara';

export type EnemyKind = 'stalker' | 'sentinel' | 'spark' | 'guardian';

export type Ability = 'pulse' | 'dash' | 'special';
export type Upgrade = 'power' | 'vitality' | 'haste';

export interface WorldEffect {
  id: number;
  kind: 'pulse' | 'dash' | 'hit' | 'defeat' | 'heal' | 'special' | 'respawn';
  wx: number;
  wy: number;
  ttl: number;
  duration: number;
  radius: number;
  text?: string;
}

export interface Pickup {
  id: number;
  wx: number;
  wy: number;
  kind: 'shard' | 'health';
  value: number;
}

export interface CampaignSave {
  version: 2;
  character: CharacterId;
  seed: number;
  solvedStages: boolean[];
  attemptsByStage: number[];
  defeatedEnemies: number[];
  collectedPickups: number[];
  island: number;
  score: number;
  xp: number;
  crystals: number;
  upgrades: Record<Upgrade, number>;
  enemiesDefeated: number;
  deaths: number;
  timeSec: number;
}

export interface EnemyState {
  id: number;
  islandId: number;
  kind: EnemyKind;
  wx: number;
  wy: number;
  vx: number;
  vy: number;
  facing: Dir8;
  hp: number;
  maxHp: number;
  radius: number;
  speed: number;
  aggroRadius: number;
  state: 'patrol' | 'chase' | 'windup' | 'recover';
  stateTimer: number;
  patrolTx: number;
  patrolTy: number;
  aimX: number;
  aimY: number;
  hitFlash: number;
  alive: boolean;
}

export interface EnemyOrb {
  id: number;
  wx: number;
  wy: number;
  vx: number;
  vy: number;
  radius: number;
  ttl: number;
  kind: EnemyKind;
}

export interface BiText {
  fa: string;
  en: string;
}

export interface CharacterDef {
  id: CharacterId;
  name: BiText;
  title: BiText;
  desc: BiText;
  accentHex: string;
  speed: number;
  heightPx: number;
}

export type StageMode =
  | 'square-tiling'   // Chapter 1: visually tile a^2 + b^2 = c^2
  | 'solve-side'      // Chapter 2: compute c or missing leg a/b
  | 'radical-tuner'   // Chapter 3: bound irrational sqrt(n) between integers & tune decimal
  | 'converse'        // Chapter 4 (10-11): inspect triple candidates for a^2 + b^2 == c^2
  | 'beacon-3d';      // Chapter 4 (12): two-step base diagonal + 3D tower height z

export interface TripleOption {
  a: number;
  b: number;
  c: number;
  isRight: boolean;
}

export interface StageSpec {
  id: string;
  index: number;
  chapter: 1 | 2 | 3 | 4;
  mode: StageMode;
  title: BiText;
  lessonTitle: BiText;
  prompt: BiText;
  formulaHint: BiText[];
  islandFrom: number;
  islandTo: number;
  /** World-space legs in pedagogical units (scaled onto map bridge geometry). */
  a: number | null;
  b: number | null;
  c: number | null;
  /** Target exact numeric answer (for solve-side, radical-tuner, beacon-3d). */
  targetValue: number;
  /** Allowed absolute tolerance around targetValue (0.01 for exact integers, 0.08 for irrationals). */
  tolerance: number;
  /** Optional 3D tower height z for Stage 12. */
  towerZ?: number;
  /** Optional base diagonal intermediate step for Stage 12. */
  baseHyp?: number;
  /** Optional candidate triples for converse inspection stages (10-11). */
  triples?: TripleOption[];
  /** Pedagogical sum inside square root when irrational (e.g., 20 for sqrt(20)). */
  radicand?: number;
}

export interface IslandDef {
  id: number;
  name: BiText;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  biome: 'coral' | 'amber' | 'crystal' | 'beacon';
  elevationZ: number;
}

export interface BridgeDef {
  stageIndex: number;
  fromIsland: number;
  toIsland: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  width: number;
}

export interface SimEvent {
  type:
    | 'stage.open'
    | 'bridge.attempt.ok'
    | 'bridge.attempt.fail'
    | 'bridge.locked'
    | 'beacon.lit'
    | 'step.foot'
    | 'chapter.clear'
    | 'game.victory'
    | 'player.pulse'
    | 'player.hurt'
    | 'enemy.hit'
    | 'enemy.defeated'
    | 'player.dash'
    | 'player.special'
    | 'player.respawn'
    | 'pickup'
    | 'island.clear'
    | 'upgrade';
  stageIndex?: number;
  wx?: number;
  wy?: number;
  detail?: string;
}

export interface AttemptSubmission {
  stageIndex: number;
  /** For square-tiling: tiledA, tiledB, plus chosen c. */
  tiledA?: number;
  tiledB?: number;
  /** Numeric answer (or selected baseHyp/towerLength in 3d). */
  value?: number;
  /** For radical-tuner: integer lower bound chosen by student. */
  lowerBound?: number;
  /** For radical-tuner: integer upper bound chosen by student. */
  upperBound?: number;
  /** For converse: selected candidate index. */
  tripleIndex?: number;
  /** For beacon-3d: step 1 base diagonal, step 2 cable length. */
  baseDiagonal?: number;
}

export interface AttemptFeedback {
  ok: boolean;
  code:
    | 'CORRECT'
    | 'TILES_INCOMPLETE'
    | 'BOUNDS_WRONG'
    | 'ADDED_INSTEAD_OF_SUBTRACTED'
    | 'TOO_SHORT'
    | 'TOO_LONG'
    | 'NOT_RIGHT_TRIANGLE'
     | 'BASE_DIAGONAL_WRONG'
    | 'STAGE_LOCKED'
    | 'INVALID_INPUT';
  message: BiText;
  hintIndex: number;
  computedSum?: number;
  expectedRange?: [number, number];
}

export interface PlayerState {
  character: CharacterId;
  wx: number;
  wy: number;
  vx: number;
  vy: number;
  facing: Dir8;
  walkDist: number;
  moving: boolean;
  stepPhase: number;
  hp: number;
  maxHp: number;
  invulnTimer: number;
  pulseCooldown: number;
  pulseFlash: number;
  score: number;
  enemiesDefeated: number;
  xp: number;
  level: number;
  crystals: number;
  dashCooldown: number;
  dashTimer: number;
  specialCooldown: number;
  shield: number;
  hurtFlash: number;
  combo: number;
  comboTimer: number;
  deaths: number;
  upgrades: Record<Upgrade, number>;
}

export interface CompanionState {
  wx: number;
  wy: number;
  facing: Dir8;
  bobPhase: number;
}

export interface SimSnapshot {
  tick: number;
  timeSec: number;
  seed: number;
  player: PlayerState;
  companion: CompanionState;
  enemies: EnemyState[];
  orbs: EnemyOrb[];
  effects: WorldEffect[];
  pickups: Pickup[];
  clearedIslands: boolean[];
  remainingEnemies: number;
  guardiansDefeated: number;
  unlockedStage: number; // highest stage index unlocked (0..11)
  solvedStages: boolean[]; // length 12
  activeStageIndex: number | null; // currently open workbench stage
  nearPierStageIndex: number | null; // pier within interaction radius
  currentIslandIndex: number; // nearest island to player
  attemptsByStage: number[];
  lastFeedback: AttemptFeedback | null;
  victory: boolean;
  freeExploreMode: boolean;
}
