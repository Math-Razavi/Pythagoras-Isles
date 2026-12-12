import { K, lerp, mulberry32 } from '../core/math';
import { View } from '../core/view';
import { type GameBundle, loadGameBundle } from '../assets/loader';
import { AudioEngine } from '../audio/audio';
import { ControlHost } from '../input/controls';
import { createGL } from '../render/gl';
import { type DebugViewName, Renderer, type RenderPropInstance } from '../render/renderer';
import { BRIDGES, ISLANDS, STAGES, WORLD_SIZE } from '../sim/curriculum';
import { FIXED_DT, Sim } from '../sim/sim';
import type { Ability, AttemptSubmission, CharacterId, Lang, Upgrade } from '../sim/types';
import { HudController } from '../ui/hud';
import { readSave, writeSave } from './save';

export class Game {
  private canvas: HTMLCanvasElement;
  private hudRoot: HTMLElement;
  private renderer: Renderer;
  private view = new View();
  private sim = new Sim('ava');
  private audio: AudioEngine;
  private hud: HudController;
  private controls: ControlHost;
  private bundle: GameBundle = { manifestAvailable: false, characters: {}, props: null, mapTiles: null, enemies: null, loadedPaths: [], missingPaths: [] };
  private props: RenderPropInstance[] = [];

  private acc = 0;
  private lastTs = 0;
  private ambientTime = 0;
  private rafId = 0;
  private manual = false;
  private lastSave = 0;
  private storageWarningShown = false;
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private resizeBound = () => this.resize();
  private saveBound = () => this.saveProgress();
  private visibilityBound = () => {
    if (document.hidden && this.hud.phase === 'playing') { this.hud.phase = 'paused'; this.sim.stopMovement(); this.controls.clear(); this.hud.render(this.sim.snapshot()); }
    this.saveProgress();
  };
  ready = false;

  constructor(canvas: HTMLCanvasElement, hudRoot: HTMLElement, soundDisabled = false) {
    this.canvas = canvas;
    this.hudRoot = hudRoot;
    const gl = createGL(canvas);
    this.renderer = new Renderer(gl);
    this.audio = new AudioEngine(soundDisabled);
    this.view.setWorldSize(WORLD_SIZE, WORLD_SIZE);

    this.hud = new HudController(hudRoot, {
      onStartGame: (charId, freeExplore) => {
        this.audio.unlock();
        this.sim = new Sim(charId, this.randomSeed());
        this.lastSave = 0; this.acc = 0;
        this.sim.setFreeExplore(freeExplore);
        this.hud.victorySeen = false;
        this.controls?.clear();
        this.hud.phase = 'playing';
        this.centerCameraImmediate();
        this.hud.render(this.sim.snapshot());
        this.saveProgress();
      },
      onSelectCharacter: (charId) => {
        this.sim.setCharacter(charId);
        this.hud.render(this.sim.snapshot());
      },
      onSetFreeExplore: (enabled) => {
        this.sim.setFreeExplore(enabled);
        this.hud.render(this.sim.snapshot());
      },
      onSetLang: (lang) => {
        this.hud.lang = lang;
        document.documentElement.lang = lang;
        this.hud.render(this.sim.snapshot());
      },
      onOpenStage: (idx) => {
        if (this.hud.phase !== 'playing') return;
        this.audio.unlock();
        this.controls.clear();
        if (!this.sim.openStage(idx)) this.hud.notify('ابتدا دشمن‌های این جزیره را شکست بده.', 'Defeat the hostiles on this island first.');
        this.hud.render(this.sim.snapshot());
      },
      onCloseWorkbench: () => {
        this.sim.closeWorkbench();
        this.hud.render(this.sim.snapshot());
      },
      onCrossBridge: index => { this.sim.crossBridge(index); this.hud.render(this.sim.snapshot()); this.canvas.focus({ preventScroll: true }); },
      onSubmitAttempt: (sub) => {
        this.audio.unlock();
        const fb = this.sim.submitAttempt(sub);
        void this.audio.play(fb.ok ? 'bridge.ok' : 'bridge.fail');
        this.hud.render(this.sim.snapshot());
        if (fb.ok) this.saveProgress();
      },
      onTeleportIsland: (islandId) => {
        if (!this.sim.freeExploreMode && islandId > 0 && !this.sim.solvedStages[islandId - 1]) return;
        this.sim.teleportToIsland(islandId);
        this.centerCameraImmediate();
        this.hud.render(this.sim.snapshot());
      },
      onResume: () => {
        this.hud.phase = 'playing';
        this.hud.render(this.sim.snapshot());
        this.canvas.focus({ preventScroll: true });
      },
      onPause: (phase) => {
        this.sim.stopMovement(); this.controls.clear(); this.hud.phase = phase;
        this.saveProgress(); this.hud.render(this.sim.snapshot());
      },
      onReturnTitle: () => {
        this.saveProgress();
        this.hud.phase = 'title';
        this.sim.closeWorkbench();
        this.sim.stopMovement();
        this.hud.render(this.sim.snapshot());
      },
      onContinue: () => this.continueCampaign(),
      onAbility: (ability) => this.castAbility(ability),
      onMoveAxis: (x, y) => { if (this.hud.phase === 'playing') this.sim.setMoveAxis(x, y); },
      onUpgrade: (upgrade) => {
        if (this.sim.upgrade(upgrade)) { this.saveProgress(); this.hud.notify('تجهیزات ارتقا یافت.', 'Equipment upgraded.'); }
        this.hud.render(this.sim.snapshot());
      },
    }, this.audio);
    this.hud.savedGame = readSave();
    this.hud.worldToCss = (wx, wy, z) => {
      const rect = this.canvas.getBoundingClientRect();
      return this.view.worldToCss(wx, wy, z, rect.width, rect.height);
    };

    this.controls = new ControlHost(canvas, {
      onFirstInput: () => this.audio.unlock(),
      onMoveAxis: (ax, ay) => { if ((ax === 0 && ay === 0) || (this.hud.phase === 'playing' && this.sim.activeStageIndex === null)) this.sim.setMoveAxis(ax, ay); },
      onAbility: ability => this.castAbility(ability),
      onClickWorld: (cssX, cssY) => {
        if (this.hud.phase !== 'playing' || this.sim.activeStageIndex !== null) return;
        const rect = this.canvas.getBoundingClientRect();
        const w = this.view.cssToWorld(cssX, cssY, rect.width, rect.height);
        const enemy = this.sim.enemies.find(e => e.alive && Math.hypot(e.wx - w.wx, e.wy - w.wy) < 28 && Math.hypot(e.wx - this.sim.player.wx, e.wy - this.sim.player.wy) < 125);
        if (enemy) this.castAbility('pulse'); else this.sim.moveTo(w.wx, w.wy);
      },
      onInteract: () => {
        if (this.hud.phase !== 'playing') return;
        if (this.sim.activeStageIndex !== null) return;
        if (this.sim.openNearestPier()) {
          this.controls.clear();
          void this.audio.play('stage.open');
          this.hud.render(this.sim.snapshot());
        }
      },
      onTogglePause: () => {
        if (this.hud.phase === 'title') return;
        if (this.sim.activeStageIndex !== null) {
          this.sim.closeWorkbench();
        } else {
          this.hud.phase = this.hud.phase === 'playing' ? 'paused' : 'playing';
        }
        this.sim.stopMovement(); this.controls.clear();
        this.hud.render(this.sim.snapshot());
      },
      onToggleJournal: () => {
        if (this.hud.phase === 'title' || this.sim.activeStageIndex !== null) return;
        this.hud.phase = this.hud.phase === 'journal' ? 'playing' : 'journal';
        this.sim.stopMovement(); this.controls.clear(); this.hud.render(this.sim.snapshot());
      },
      onToggleLang: () => {
        const next: Lang = this.hud.lang === 'fa' ? 'en' : 'fa';
        this.hud.lang = next;
        document.documentElement.lang = next;
        this.hud.render(this.sim.snapshot());
      },
      onZoomDelta: (delta) => {
        this.view.zoom = Math.max(280, Math.min(480, this.view.zoom + delta));
      },
    });
  }

  async init(): Promise<void> {
    this.bundle = await loadGameBundle(this.renderer.gl);
    this.populateIslandProps();
    this.resize();
    window.addEventListener('resize', this.resizeBound);
    window.addEventListener('pagehide', this.saveBound);
    document.addEventListener('visibilitychange', this.visibilityBound);
    this.centerCameraImmediate();
    this.applyUrlParams();
    this.ready = true;
    this.hud.render(this.sim.snapshot());
    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  private applyUrlParams(): void {
    const q = new URLSearchParams(window.location.search);
    const char = q.get('char');
    if (char === 'ava' || char === 'kian' || char === 'tara') {
      this.hud.selectedChar = char;
      this.sim.setCharacter(char);
    }
    const lang = q.get('lang');
    if (lang === 'fa' || lang === 'en') {
      this.hud.lang = lang;
      document.documentElement.lang = lang;
    }
    const stageParam = q.get('stage');
    if (stageParam !== null) {
      this.hud.phase = 'playing';
      const idx = Math.max(0, Math.min(STAGES.length - 1, Math.floor(Number(stageParam) || 0)));
      this.sim.setFreeExplore(true);
      this.sim.teleportToIsland(idx);
      this.centerCameraImmediate();
    }
    const viewParam = q.get('view') as DebugViewName;
    if (viewParam) this.renderer.debugView = viewParam;
    if (q.get('play') === '1') {
      this.hud.phase = 'playing';
    }
  }

  private populateIslandProps(): void {
    const rng = mulberry32(4242);
    this.props = [];
    for (let i = 0; i < ISLANDS.length; i++) {
      const isl = ISLANDS[i];
      const prefix =
        isl.biome === 'coral' ? 'coral_tree' :
        isl.biome === 'amber' ? 'amber_pillar' :
        isl.biome === 'crystal' ? 'crystal_cluster' : 'beacon_pillar';
      // 4 decorative props placed around island perimeter away from bridge piers & corridors
      for (let k = 0; k < 4; k++) {
        const ang = (k / 4) * Math.PI * 2 + i * 0.7 + 0.35;
        const wx = isl.cx + Math.cos(ang) * (isl.rx * 0.64);
        const wy = isl.cy + Math.sin(ang) * (isl.ry * 0.64);
        const tooCloseToPier = BRIDGES.some(
          (b) => Math.hypot(wx - b.ax, wy - b.ay) < 96 || Math.hypot(wx - b.bx, wy - b.by) < 96
        );
        if (tooCloseToPier) continue;
        this.props.push({
          wx,
          wy,
          z: isl.elevationZ,
          frame: `${prefix}_${k % 2}`,
          flipX: rng() > 0.5,
          sway: isl.biome === 'coral' ? 1.5 : 0,
          phase: rng() * Math.PI * 2,
        });
      }
    }
    // Grand Beacon spire on Island 12
    const beacon = ISLANDS[ISLANDS.length - 1];
    this.props.push({
      wx: beacon.cx,
      wy: beacon.cy - 20,
      z: beacon.elevationZ,
      frame: 'grand_beacon_0',
      flipX: false,
      sway: 0,
      phase: 0,
    });
  }

  private resize(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.view.setSurface(w, h, dpr);
  }

  private centerCameraImmediate(): void {
    const p = this.sim.player;
    const z = this.sim.walk.elevationAt(p.wx, p.wy);
    this.view.cx = p.wx;
    this.view.cy = p.wy * K - z - 14;
    this.view.clampCamera();
  }

  private loop(ts: number): void {
    if (this.manual) return;
    if (this.lastTs === 0) this.lastTs = ts;
    const dt = Math.min(0.1, Math.max(0, (ts - this.lastTs) / 1000));
    this.lastTs = ts;
    if (!this.reducedMotion.matches && this.hud.phase === 'playing') this.ambientTime += dt;
    if (this.hud.phase === 'title') {
      this.hud.render(this.sim.snapshot());
      this.rafId = requestAnimationFrame(t => this.loop(t));
      return;
    }

    if (this.hud.phase === 'playing') {
      this.acc += dt;
      let steps = 0;
      while (this.acc >= FIXED_DT && steps < 10) {
        this.sim.step();
        this.drainAndPlayAudio();
        this.acc -= FIXED_DT;
        steps++;
      }
      if (steps >= 10) this.acc = 0;
    }

    // Smooth camera tracking
    const p = this.sim.player;
    const z = this.sim.walk.elevationAt(p.wx, p.wy);
    const tx = p.wx;
    const ty = p.wy * K - z - 14;
    this.view.cx = lerp(this.view.cx, tx, Math.min(1, dt * 8));
    this.view.cy = lerp(this.view.cy, ty, Math.min(1, dt * 8));
    this.view.clampCamera();

    const snap = this.sim.snapshot();
    this.renderer.render(this.view, snap, this.bundle, this.props, this.ambientTime);
    this.hud.render(snap);
    if (this.sim.timeSec - this.lastSave >= 5) { this.lastSave = this.sim.timeSec; this.saveProgress(); }

    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  private drainAndPlayAudio(): void {
    for (const ev of this.sim.drainEvents()) {
      if (ev.type === 'step.foot') void this.audio.play('step.foot');
      else if (ev.type === 'beacon.lit' || ev.type === 'game.victory') void this.audio.play('beacon.lit');
      else if (ev.type === 'bridge.locked') void this.audio.play('bridge.locked');
      else if (ev.type === 'player.pulse') void this.audio.play('combat.pulse');
      else if (ev.type === 'player.dash') void this.audio.play('combat.dash');
      else if (ev.type === 'player.special') void this.audio.play('combat.special');
      else if (ev.type === 'player.hurt') void this.audio.play('combat.hurt');
      else if (ev.type === 'enemy.defeated') void this.audio.play('combat.defeat');
      else if (ev.type === 'pickup') void this.audio.play('pickup');
      else if (ev.type === 'island.clear') { this.hud.notify('جزیره آزاد شد. میز کار آماده است.', 'Island reclaimed. Your workbench is ready.'); this.saveProgress(); }
      else if (ev.type === 'player.respawn') this.hud.notify('به آخرین جزیرهٔ امن برگشتی. دوباره تلاش کن.', 'Back at the last safe island. Try again.');
    }
  }

  private castAbility(ability: Ability): boolean {
    if (this.hud.phase !== 'playing' || this.sim.activeStageIndex !== null) return false;
    this.audio.unlock();
    return this.sim.useAbility(ability);
  }

  private saveProgress(): void {
    if (this.sim.freeExploreMode || this.hud.phase === 'title') return;
    const save = this.sim.exportSave();
    if (writeSave(save)) this.hud.savedGame = save;
    else if (!this.storageWarningShown) { this.storageWarningShown = true; this.hud.notify('مرورگر اجازهٔ ذخیره نمی‌دهد؛ پیشرفت این جلسه ذخیره نمی‌شود.', 'Browser storage is unavailable; this session cannot be saved.'); }
  }

  private randomSeed(): number {
    return ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0) || 1;
  }

  private continueCampaign(): void {
    const save = readSave(); if (!save) return;
    this.sim = new Sim(save.character, save.seed); this.sim.restoreSave(save);
    this.lastSave = this.sim.timeSec; this.acc = 0;
    this.hud.selectedChar = save.character; this.hud.freeExplore = false;
    this.hud.victorySeen = this.sim.victory; this.hud.phase = 'playing';
    this.controls.clear(); this.audio.unlock(); this.centerCameraImmediate(); this.hud.render(this.sim.snapshot());
    this.canvas.focus({ preventScroll: true });
  }

  hooks() {
    return {
      ready: this.ready,
      curriculum: () => STAGES.map(stage => ({ index: stage.index, mode: stage.mode, answer: stage.targetValue, base: stage.baseHyp, triple: stage.triples?.findIndex(t => t.isRight) })),
      state: () => ({
        phase: this.hud.phase,
        lang: this.hud.lang,
        sim: this.sim.snapshot(),
        bundle: {
          manifestAvailable: this.bundle.manifestAvailable,
          charactersLoaded: Object.keys(this.bundle.characters),
          propsLoaded: !!this.bundle.props,
          enemiesLoaded: !!this.bundle.enemies,
          loadedCount: this.bundle.loadedPaths.length,
          missingCount: this.bundle.missingPaths.length,
        },
      }),
      start: (charId: CharacterId = 'ava', freeExplore = false, seed?: number) => {
        const wasManual = this.manual;
        this.manual = false;
        this.hud.selectedChar = charId;
        this.sim = new Sim(charId, seed ?? this.randomSeed());
        this.sim.setFreeExplore(freeExplore);
        this.hud.phase = 'playing';
        this.centerCameraImmediate();
        this.hud.render(this.sim.snapshot());
        if (wasManual) { cancelAnimationFrame(this.rafId); this.lastTs = 0; this.rafId = requestAnimationFrame(t => this.loop(t)); }
      },
      ability: (ability: Ability) => this.castAbility(ability),
      move: (x: number, y: number) => this.sim.setMoveAxis(x, y),
      walkTo: (wx: number, wy: number) => this.sim.moveTo(wx, wy),
      upgrade: (kind: Upgrade) => this.sim.upgrade(kind),
      save: () => { this.saveProgress(); return readSave(); },
      continue: () => this.continueCampaign(),
      pause: () => { this.hud.phase = 'paused'; this.sim.stopMovement(); this.hud.render(this.sim.snapshot()); },
      resume: () => { this.hud.phase = 'playing'; this.hud.render(this.sim.snapshot()); },
      teleport: (islandId: number) => {
        this.sim.teleportToIsland(islandId);
        this.centerCameraImmediate();
        this.hud.render(this.sim.snapshot());
      },
      openStage: (idx: number) => {
        const ok = this.sim.openStage(idx);
        this.hud.render(this.sim.snapshot());
        return ok;
      },
      submitAttempt: (sub: AttemptSubmission) => {
        const fb = this.sim.submitAttempt(sub);
        this.hud.render(this.sim.snapshot());
        return fb;
      },
      setLang: (lang: Lang) => {
        this.hud.lang = lang;
        document.documentElement.lang = lang;
        this.hud.render(this.sim.snapshot());
      },
      view: (name: DebugViewName) => {
        this.renderer.debugView = name;
        this.renderer.render(this.view, this.sim.snapshot(), this.bundle, this.props, this.ambientTime);
      },
      step: (n = 1) => {
        this.manual = true;
        for (let i = 0; i < n; i++) { this.sim.step(); this.drainAndPlayAudio(); }
        this.centerCameraImmediate();
        const snap = this.sim.snapshot();
        this.renderer.render(this.view, snap, this.bundle, this.props, this.ambientTime);
        this.hud.render(snap);
        return snap;
      },
      dispose: () => {
        cancelAnimationFrame(this.rafId);
        this.controls.dispose();
        window.removeEventListener('resize', this.resizeBound);
        window.removeEventListener('pagehide', this.saveBound);
        document.removeEventListener('visibilitychange', this.visibilityBound);
        this.renderer.dispose(); this.audio.dispose();
        void this.hudRoot;
      },
    };
  }
}
