export type AudioBus = 'master' | 'sfx' | 'ambience' | 'music' | 'voice';

export interface SfxEntry {
  files: string[];
  gain?: number;
  pitchJitter?: number;
}

export interface SfxManifest {
  formats?: string[];
  sounds: Record<string, SfxEntry>;
}

export interface SoundSettings {
  muted: boolean;
  master: number;
  sfx: number;
  ambience: number;
  music: number;
  voice: number;
}

const STORAGE_KEY = 'pythagoras.sound.v1';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private buses: Record<AudioBus, GainNode> | null = null;
  private manifest: SfxManifest | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private ambienceStarted = false;
  private settings: SoundSettings = {
    muted: false,
    master: 0.8,
    sfx: 0.85,
    ambience: 0.55,
    music: 0.65,
    voice: 0.9,
  };

  unlocked = false;
  private disabled = false;

  constructor(disabled = false) {
    this.disabled = disabled;
    this.loadSettings();
    if (!disabled) {
      void this.loadManifest();
    }
  }

  private loadSettings(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const p = JSON.parse(raw) as Partial<SoundSettings>;
      this.settings = { ...this.settings, ...p };
    } catch {}
  }

  private saveSettings(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {}
  }

  getSettings(): SoundSettings {
    return { ...this.settings };
  }

  setVolume(bus: AudioBus, v: number): void {
    const c = Math.max(0, Math.min(1, v));
    this.settings[bus] = c;
    this.applyVolumes();
    this.saveSettings();
  }

  setMuted(muted: boolean): void {
    this.settings.muted = muted;
    this.applyVolumes();
    this.saveSettings();
  }

  private applyVolumes(): void {
    if (!this.ctx || !this.buses) return;
    const t = this.ctx.currentTime;
    const sq = (v: number) => v * v;
    this.buses.master.gain.setTargetAtTime(this.settings.muted ? 0 : sq(this.settings.master), t, 0.02);
    this.buses.sfx.gain.setTargetAtTime(sq(this.settings.sfx), t, 0.02);
    this.buses.ambience.gain.setTargetAtTime(sq(this.settings.ambience), t, 0.02);
    this.buses.music.gain.setTargetAtTime(sq(this.settings.music), t, 0.02);
    this.buses.voice.gain.setTargetAtTime(sq(this.settings.voice), t, 0.02);
  }

  private async loadManifest(): Promise<void> {
    try {
      const res = await fetch('./assets/audio/sfx.json', { cache: 'no-cache' });
      const ct = res.headers.get('content-type') ?? '';
      if (!res.ok || ct.includes('text/html')) return;
      this.manifest = (await res.json()) as SfxManifest;
    } catch {}
  }

  unlock(): void {
    if (this.disabled) return;
    if (this.unlocked) {
      if (this.ctx?.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const master = this.ctx.createGain();
    const sfx = this.ctx.createGain();
    const ambience = this.ctx.createGain();
    const music = this.ctx.createGain();
    const voice = this.ctx.createGain();
    sfx.connect(master);
    ambience.connect(master);
    music.connect(master);
    voice.connect(master);
    master.connect(this.ctx.destination);
    this.buses = { master, sfx, ambience, music, voice };
    this.applyVolumes();
    this.unlocked = true;
    this.startGentleAmbience();
  }

  private startGentleAmbience(): void {
    if (!this.ctx || !this.buses || this.ambienceStarted) return;
    this.ambienceStarted = true;
    // Soft filtered ocean breeze noise bed
    const len = this.ctx.sampleRate * 3;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;
      ch[i] = last * 0.9;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 340;
    const g = this.ctx.createGain();
    g.gain.value = 0.25;
    src.connect(lp);
    lp.connect(g);
    g.connect(this.buses.ambience);
    src.start();
  }

  async play(eventKey: string): Promise<void> {
    if (!this.unlocked || !this.ctx || !this.buses) return;
    // Exact or prefix match in shipped sfx.json (spectrogram-generated WAV/OGG)
    const entry = this.resolveEntry(eventKey);
    if (entry && entry.files.length > 0) {
      const stem = entry.files[Math.floor(Math.random() * entry.files.length)];
      const buf = await this.loadBuffer(stem);
      if (buf && this.ctx && this.buses) {
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        const jit = entry.pitchJitter ?? 0.04;
        src.playbackRate.value = 1 + (Math.random() * 2 - 1) * jit;
        const g = this.ctx.createGain();
        g.gain.value = entry.gain ?? 0.7;
        src.connect(g);
        g.connect(this.buses.sfx);
        src.start();
        return;
      }
    }
    // Tactile fallback tone when manifest entry absent
    this.playToneFallback(eventKey);
  }

  private resolveEntry(key: string): SfxEntry | null {
    if (!this.manifest) return null;
    let cur = key;
    while (cur) {
      if (this.manifest.sounds[cur]) return this.manifest.sounds[cur];
      const dot = cur.lastIndexOf('.');
      if (dot < 0) break;
      cur = cur.slice(0, dot);
    }
    return null;
  }

  private async loadBuffer(stem: string): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    const cached = this.buffers.get(stem);
    if (cached) return cached;
    for (const ext of ['ogg', 'wav']) {
      try {
        const res = await fetch(`./assets/audio/${stem}.${ext}`);
        const ct = res.headers.get('content-type') ?? '';
        if (!res.ok || ct.includes('text/html')) continue;
        const ab = await res.arrayBuffer();
        const decoded = await this.ctx.decodeAudioData(ab);
        this.buffers.set(stem, decoded);
        return decoded;
      } catch {}
    }
    return null;
  }

  private playToneFallback(key: string): void {
    if (!this.ctx || !this.buses) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    let freq = 440;
    let dur = 0.12;
    if (key.includes('ok') || key.includes('locked')) { freq = 587.33; dur = 0.22; }
    else if (key.includes('fail')) { freq = 185; dur = 0.24; }
    else if (key.includes('beacon') || key.includes('victory')) { freq = 783.99; dur = 0.45; }
    else if (key.includes('foot')) { freq = 130; dur = 0.05; }
    else if (key.includes('pulse')) { freq = 330; dur = 0.14; }
    else if (key.includes('dash')) { freq = 660; dur = 0.08; }
    else if (key.includes('special')) { freq = 440; dur = 0.4; }
    else if (key.includes('hurt')) { freq = 110; dur = 0.12; }
    else if (key.includes('defeat')) { freq = 220; dur = 0.18; }
    else if (key.includes('pickup')) { freq = 880; dur = 0.09; }
    osc.type = key.includes('fail') ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g);
    g.connect(this.buses.sfx);
    osc.start(now);
    osc.stop(now + dur);
  }

  dispose(): void { if (this.ctx) void this.ctx.close(); this.ctx = null; this.buses = null; this.buffers.clear(); }
}
