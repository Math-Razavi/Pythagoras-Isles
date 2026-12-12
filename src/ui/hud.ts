import type { AudioEngine } from '../audio/audio';
import { CHARACTERS, CHARACTER_IDS } from '../sim/characters';
import { BRIDGES, CHAPTERS, ISLANDS, STAGES, WORLD_SIZE } from '../sim/curriculum';
import type { Ability, AttemptSubmission, CampaignSave, CharacterId, Lang, SimSnapshot, StageSpec, Upgrade } from '../sim/types';
import './hud.css';

export type ScreenPhase = 'title' | 'playing' | 'paused' | 'victory' | 'journal';
export interface HudActions {
  onStartGame: (charId: CharacterId, freeExplore: boolean) => void;
  onSelectCharacter: (charId: CharacterId) => void;
  onSetFreeExplore: (enabled: boolean) => void;
  onSetLang: (lang: Lang) => void;
  onOpenStage: (idx: number) => void;
  onCloseWorkbench: () => void;
  onCrossBridge: (index: number) => void;
  onSubmitAttempt: (sub: AttemptSubmission) => void;
  onTeleportIsland: (id: number) => void;
  onResume: () => void;
  onPause: (phase: 'paused' | 'journal') => void;
  onReturnTitle: () => void;
  onContinue: () => void;
  onAbility: (ability: Ability) => void;
  onMoveAxis: (x: number, y: number) => void;
  onUpgrade: (upgrade: Upgrade) => void;
}

const icon = (name: string) => {
  const paths: Record<string, string> = {
    pulse: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3"/>',
    dash: '<path d="m8 5 7 7-7 7m6-14 7 7-7 7M2 12h7"/>',
    special: '<path d="m12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3Z"/>',
    map: '<path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2Zm6-2v16m6-14v16"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    close: '<path d="m6 6 12 12M6 18 18 6"/>',
    heart: '<path d="M20 5c-3-3-6-1-8 1-2-2-5-4-8-1-5 5 2 10 8 15 6-5 13-10 8-15Z"/>',
    crystal: '<path d="m12 2 7 7-7 13L5 9Zm-7 7h14M12 2v20"/>',
    bridge: '<path d="M3 20V8m18 12V8M3 13c5 5 13 5 18 0M7 15v5m5-4v4m5-5v5M1 20h22"/>',
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] ?? paths.special}</svg>`;
};

const specials = {
  ava: { fa: 'طلوعِ فانوس', en: 'Lantern Dawn' },
  kian: { fa: 'سپرِ مرجانی', en: 'Coral Bastion' },
  tara: { fa: 'موجِ ایستا', en: 'Tidal Stasis' },
};
const upgrades = {
  power: { fa: 'قدرت پالس', en: 'Pulse power', descFa: 'آسیب بیشتر در هر ضربه', descEn: 'More damage with every hit' },
  vitality: { fa: 'ذخیرهٔ حیات', en: 'Vitality', descFa: '۲۵ واحد سلامت بیشتر', descEn: '25 additional maximum health' },
  haste: { fa: 'شتابِ ابزار', en: 'Haste', descFa: 'حرکت سریع‌تر و بازیابی کوتاه‌تر', descEn: 'Faster movement and shorter cooldowns' },
};

export class HudController {
  lang: Lang = 'fa';
  phase: ScreenPhase = 'title';
  selectedChar: CharacterId = 'ava';
  freeExplore = false;
  savedGame: CampaignSave | null = null;
  victorySeen = false;
  private key = '';
  private active: number | null = null;
  private tiledA = 0;
  private tiledB = 0;
  private hint = 0;
  private value = '';
  private base = '';
  private lo = 3;
  private hi = 4;
  private tuner = 4.5;
  private triple = -1;
  private toastTimer = 0;
  private toastMessage = '';
  private previousPhase: ScreenPhase = 'playing';

  constructor(private root: HTMLElement, private actions: HudActions, private audio: AudioEngine) {
    root.addEventListener('keydown', e => {
      const dialog = root.querySelector<HTMLElement>('[role=dialog]');
      if (e.key !== 'Tab' || !dialog) return;
      const controls = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select,a[href]')];
      const first = controls[0], last = controls[controls.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    });
  }

  private t(fa: string, en: string): string { return this.lang === 'fa' ? fa : en; }

  notify(fa: string, en: string): void {
    this.toastMessage = this.t(fa, en); this.toastTimer = performance.now() + 3600;
  }

  invalidate(): void { this.key = ''; }

  render(snap: SimSnapshot): void {
    if (snap.activeStageIndex !== this.active) {
      this.active = snap.activeStageIndex;
      if (this.active !== null) {
        const spec = STAGES[this.active]; this.tiledA = 0; this.tiledB = 0; this.hint = 0; this.value = ''; this.base = ''; this.triple = -1;
        this.lo = Math.max(0, Math.floor(spec.targetValue) - 1); this.hi = this.lo + 1;
        this.tuner = this.lo + 0.5;
      }
    }
    if (!snap.victory) this.victorySeen = false;
    if (snap.victory && !this.victorySeen && snap.activeStageIndex === null && this.phase === 'playing') { this.phase = 'victory'; this.victorySeen = true; }
    const spec = this.active !== null ? STAGES[this.active] : null;
    // Live player values and range inputs never replace their focused DOM elements.
    const key = JSON.stringify([this.phase, this.lang, this.selectedChar, this.freeExplore, this.active,
      snap.unlockedStage, snap.solvedStages, snap.currentIslandIndex, snap.nearPierStageIndex,
      snap.clearedIslands, snap.lastFeedback?.code, spec ? snap.attemptsByStage[spec.index] : 0,
      this.tiledA, this.tiledB, this.hint, this.lo, this.hi, this.triple, this.audio.getSettings().muted,
      this.phase === 'title' ? this.savedGame?.score : 0, this.phase === 'journal' ? snap.player.crystals : 0, snap.player.upgrades]);
    if (key !== this.key) {
      const focused = document.activeElement as HTMLElement | null;
      const focusSelector = focused?.dataset.focus ? `[data-focus="${focused.dataset.focus}"]` : focused?.dataset.act ? `[data-act="${focused.dataset.act}"]` : null;
      const dialogBefore = !!this.root.querySelector('[role=dialog]');
      this.key = key;
      this.root.innerHTML = this.phase === 'title' ? this.titleHtml() : this.gameHtml(snap, spec);
      this.bind(snap, spec);
      const target = focusSelector ? this.root.querySelector<HTMLElement>(focusSelector) : null;
      if (target && getComputedStyle(target).visibility !== 'hidden') target.focus({ preventScroll: true });
      else if (!dialogBefore && this.root.querySelector('[role=dialog]')) this.root.querySelector<HTMLElement>('[role=dialog] button, [role=dialog] input')?.focus({ preventScroll: true });
      else if (dialogBefore && !this.root.querySelector('[role=dialog]')) document.getElementById('game')?.focus({ preventScroll: true });
      this.previousPhase = this.phase;
    }
    this.updateLive(snap);
    if (spec) this.drawDiagram(spec);
  }

  private titleHtml(): string {
    return `<main class="exp-title" dir="${this.lang === 'fa' ? 'rtl' : 'ltr'}">
      <div class="title-art" aria-hidden="true"><img src="./assets/expedition_bg.webp" width="1920" height="1080" fetchpriority="high" alt=""></div>
      <div class="title-tools"><button class="button quiet" data-act="lang">${this.t('English', 'فارسی')}</button><button class="button quiet" data-act="mute">${this.t('صدا', 'Sound')}: ${this.audio.getSettings().muted ? this.t('خاموش', 'Off') : this.t('روشن', 'On')}</button></div>
      <section class="exp-roster" aria-labelledby="exp-title">
        <img class="title-compass" src="./assets/hud/icon_compass.png" alt="" width="64" height="64">
        <h1 id="exp-title">${this.t('مجمع‌الجزایرِ<br>فیثاغورس', 'Pythagoras<br>Isles')}</h1>
        <p class="title-story">${this.t('پل‌ها را بساز. نگهبان‌ها را شکست بده.<br>نور را به جزیره‌ها برگردان.', 'Build the crossings. Defeat the wardens.<br>Bring the islands back to light.')}</p>
        <div class="journey-facts"><span>${this.t('۲۴ گذرگاه', '24 crossings')}</span><span>${this.t('۴ نگهبان', '4 wardens')}</span><span>${this.t('یک سفر اکتشافی', 'One expedition')}</span></div>
        <h2 class="roster-heading">${this.t('هم‌سفرت را انتخاب کن', 'Choose your surveyor')}</h2>
        <div class="hero-roster" role="group" aria-label="${this.t('انتخاب شخصیت', 'Character selection')}">${CHARACTER_IDS.map(id => {
          const character = CHARACTERS[id];
          return `<button class="hero-choice ${id === this.selectedChar ? 'selected' : ''}" data-char="${id}" aria-pressed="${id === this.selectedChar}" data-focus="char-${id}"><img src="./assets/characters/${id}/portrait.png" width="64" height="64" alt=""><span><strong>${character.name[this.lang]}</strong><small>${specials[id][this.lang]}</small></span></button>`;
        }).join('')}</div>
        <p class="hero-description">${this.selectedChar === 'ava' ? this.t('طلوع فانوس: موج نور و بازیابی سلامت. سریع و مناسب آغاز سفر.', 'Lantern Dawn: a burst of light that also restores health. A nimble first companion.') : this.selectedChar === 'kian' ? this.t('سپر مرجانی: ضربهٔ سنگین و سپر محافظ. مناسب نبرد نزدیک.', 'Coral Bastion: a heavy strike and a protective shield. Built for close combat.') : this.t('موج ایستا: موج گسترده‌ای که دشمن‌ها را متوقف می‌کند.', 'Tidal Stasis: a wide wave that briefly stops nearby enemies.')}</p>
        <div class="title-actions">${this.savedGame ? `<button class="button primary" data-act="continue">${this.t('ادامهٔ سفر', 'Continue expedition')} <span>${this.savedGame.solvedStages.filter(Boolean).length}/24</span></button>` : ''}<button class="button ${this.savedGame ? '' : 'primary'}" data-act="start">${this.savedGame ? this.t('سفر تازه', 'New expedition') : this.t('آغاز سفر', 'Begin expedition')}</button></div>
        <label class="teacher-mode"><input type="checkbox" data-act="free" ${this.freeExplore ? 'checked' : ''}>${this.t('کاوش آزاد معلم، همهٔ مسیرها باز', 'Teacher exploration, all crossings open')}</label>
        <p class="title-controls">${this.t('حرکت WASD · پالس Q · جاخالی Shift · مهارت R', 'WASD to move · Q pulse · Shift dodge · R special')}</p>
        <p class="title-designer">${this.t('طراح بازی: مرتضی پوردولت دبیر ریاضی مدارس تیزهوشان مشهد', 'Designed by Morteza Pourdolat · Math Teacher, Mashhad SAMPAD Schools')}</p>
      </section>
      <div class="title-caption">${this.t('سفر به ساحلِ مربع‌ها', 'An expedition to the Square Coast')}<span>${this.t('ماجراجوییِ فیثاغورس و جذر', 'A Pythagoras & square roots adventure')}</span></div>
    </main>`;
  }

  private gameHtml(snap: SimSnapshot, spec: StageSpec | null): string {
    const chapterIndex = Math.min(3, Math.floor(Math.max(0, snap.currentIslandIndex - 1) / 6));
    const chapter = CHAPTERS[chapterIndex];
    const modal = spec ? this.workbenchHtml(spec, snap) : this.phase === 'paused' ? this.pauseHtml() : this.phase === 'journal' ? this.journalHtml(snap) : this.phase === 'victory' ? this.victoryHtml(snap) : '';
    return `<main class="exp-game ${modal ? 'has-modal' : ''}" dir="${this.lang === 'fa' ? 'rtl' : 'ltr'}">
      <header class="exp-top"><section class="chapter-panel"><span class="chapter-count">${this.t('فصل', 'CHAPTER')} ${chapterIndex + 1} / 4</span><h1>${chapter[this.lang]}</h1><div class="crossing-progress" aria-label="${this.t('پیشرفت مراحل', 'Crossing progress')}">${STAGES.map((_, i) => `<i class="${snap.solvedStages[i] ? 'done' : ''}"></i>`).join('')}</div><p data-live="objective"></p></section>
      <div class="top-actions"><button class="button icon-button" data-act="journal" aria-label="${this.t('نقشه و تجهیزات', 'Map and equipment')}" title="M">${icon('map')}</button><button class="button icon-button" data-act="pause" aria-label="${this.t('توقف و تنظیمات', 'Pause and settings')}">${icon('pause')}</button></div></header>
      <section class="player-panel" aria-label="${this.t('وضعیت بازیکن', 'Player status')}"><img src="./assets/characters/${snap.player.character}/portrait.png" width="48" height="48" alt=""><div class="player-vitals"><div class="player-name"><strong>${CHARACTERS[snap.player.character].name[this.lang]}</strong><span data-live="level"></span></div><div class="health-track" role="progressbar" aria-label="${this.t('سلامت', 'Health')}" aria-valuemin="0" aria-valuemax="${snap.player.maxHp}" aria-valuenow="${Math.round(snap.player.hp)}"><span data-live="health-bar"></span><b data-live="health"></b></div><div class="xp-track"><span data-live="xp"></span></div></div><span class="crystal-count">${icon('crystal')}<b data-live="crystals"></b></span></section>
      <div class="world-labels" aria-hidden="true"></div><div class="toast" role="status" aria-live="polite"></div>
      <aside class="world-map"><canvas id="exp-mini" width="180" height="160" aria-label="${this.t('خلاصهٔ نقشه؛ برای سفر از دکمهٔ نقشه استفاده کن', 'Map overview; use the map button to travel')}"></canvas><span data-live="island"></span></aside>
      <div class="exp-bottom"><div class="touch-pad" role="group" aria-label="${this.t('حرکت', 'Movement')}"><button data-move="0,-1" aria-label="${this.t('بالا', 'Up')}">↑</button><button data-move="-1,0" aria-label="${this.t('چپ', 'Left')}">←</button><button data-move="0,1" aria-label="${this.t('پایین', 'Down')}">↓</button><button data-move="1,0" aria-label="${this.t('راست', 'Right')}">→</button></div>
      <div class="ability-bar">${(['pulse', 'dash', 'special'] as Ability[]).map((ability, i) => `<button class="ability ${ability}" data-ability="${ability}" data-focus="ability-${ability}"><span class="ability-icon">${icon(ability)}</span><strong>${ability === 'pulse' ? this.t('پالس', 'Pulse') : ability === 'dash' ? this.t('جاخالی', 'Dodge') : specials[snap.player.character][this.lang]}</strong><kbd>${['Q / Space', 'Shift', 'R'][i]}</kbd><span class="cooldown" data-cooldown="${ability}"></span></button>`).join('')}</div>
      <button class="button crossing-button" data-act="interact">${icon('bridge')}<span data-live="interact"></span><kbd>E</kbd></button></div>
      <p class="play-hint">${this.t('WASD یا کلیک برای حرکت · M نقشه و ارتقا', 'WASD or click to move · M map & upgrades')}</p>
      ${modal}
    </main>`;
  }

  private dialog(title: string, content: string, className = ''): string {
    return `<div class="dialog-backdrop"><section class="dialog ${className}" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><header class="dialog-header"><h2 id="dialog-title">${title}</h2><button class="button icon-button" data-act="close" aria-label="${this.t('بستن', 'Close')}">${icon('close')}</button></header>${content}</section></div>`;
  }

  private pauseHtml(): string {
    const settings = this.audio.getSettings();
    return this.dialog(this.t('کمی استراحت', 'Take a breath'), `<p class="muted">${this.t('سفرت به‌صورت خودکار ذخیره می‌شود.', 'Your expedition is saved automatically.')}</p><div class="sound-settings">${(['master', 'sfx', 'ambience'] as const).map(bus => `<label><span>${bus === 'master' ? this.t('صدای اصلی', 'Master volume') : bus === 'sfx' ? this.t('افکت‌ها', 'Effects') : this.t('صدای دریا', 'Ocean ambience')}</span><input type="range" min="0" max="1" step="0.05" value="${settings[bus]}" data-volume="${bus}" data-focus="volume-${bus}"></label>`).join('')}</div><div class="settings-actions"><button class="button" data-act="mute">${this.t('صدا', 'Sound')}: ${settings.muted ? this.t('خاموش', 'Off') : this.t('روشن', 'On')}</button><button class="button" data-act="lang">${this.t('English', 'فارسی')}</button><button class="button" data-act="title">${this.t('بازگشت به بندر', 'Return to title')}</button><button class="button primary" data-act="resume">${this.t('ادامهٔ سفر', 'Resume expedition')}</button></div><p class="control-guide">${this.t('Q یا Space: پالس · Shift: جاخالی · R: مهارت ویژه<br>E: میز کار · M: نقشه · Esc: توقف<br>ضربهٔ سوم پالس قوی‌تر است. با جاخالی از پرتابه‌ها عبور کن.', 'Q or Space: pulse · Shift: dodge · R: special<br>E: workbench · M: map · Esc: pause<br>Your third pulse hits harder. Dodge through incoming projectiles.')}</p>`);
  }

  private journalHtml(snap: SimSnapshot): string {
    return this.dialog(this.t('دفترِ سفر', 'Expedition journal'), `<div class="journal-summary"><span>${this.t('گذرگاه‌ها', 'Crossings')} <b>${snap.solvedStages.filter(Boolean).length}/24</b></span><span>${this.t('نگهبان‌ها', 'Wardens')} <b>${snap.guardiansDefeated}/4</b></span><span>${this.t('بلور', 'Crystals')} <b>${snap.player.crystals}</b></span></div><h3>${this.t('تجهیزات مساح', 'Surveyor equipment')}</h3><div class="upgrade-list">${(['power', 'vitality', 'haste'] as Upgrade[]).map(kind => {
      const level = snap.player.upgrades[kind], cost = 4 + level * 3, item = upgrades[kind];
      return `<button class="upgrade" data-upgrade="${kind}" data-focus="upgrade-${kind}" ${level >= 3 || snap.player.crystals < cost ? 'disabled' : ''}><span>${icon(kind === 'vitality' ? 'heart' : kind === 'haste' ? 'dash' : 'pulse')}<strong>${item[this.lang]} ${level}/3</strong><small>${this.lang === 'fa' ? item.descFa : item.descEn}</small></span><b>${level >= 3 ? this.t('کامل', 'Max') : `${cost} ${this.t('بلور', 'crystals')}`}</b></button>`;
    }).join('')}</div><h3>${this.t('مسیر اکتشاف', 'The expedition route')}</h3><p class="muted">${this.t('فقط جزیره‌هایی که پلشان ساخته شده قابل سفرند. دشمن‌های جزیره را پاک‌سازی کن تا میز کار باز شود.', 'Travel to islands whose bridge is built. Clear an island to unlock its workbench.')}</p><div class="route-list">${ISLANDS.map((island, i) => {
      const open = snap.freeExploreMode || i === 0 || snap.solvedStages[i - 1];
      return `<button class="route-stop ${i === snap.currentIslandIndex ? 'current' : ''}" data-travel="${i}" ${open ? '' : 'disabled'}><span class="route-number">${i === 0 ? this.t('آغاز', 'Home') : i}</span><span><strong>${island.name[this.lang]}</strong><small>${!open ? this.t('پل هنوز ساخته نشده', 'Bridge not yet built') : snap.clearedIslands[i] ? this.t('مسیر امن', 'Safe crossing') : i % 6 === 0 ? this.t('قلمرو نگهبان', 'Warden territory') : this.t('دشمن در جزیره', 'Hostiles on the island')}</small></span></button>`;
    }).join('')}</div>`, 'journal-dialog');
  }

  private victoryHtml(snap: SimSnapshot): string {
    return this.dialog(this.t('فانوس دوباره روشن شد', 'The beacon shines again'), `<div class="victory-art"><img src="./assets/hud/icon_beacon.png" width="96" height="96" alt=""></div><p>${this.t('هر ۲۴ گذرگاه ساخته شد و چهار نگهبان شکست خوردند. جزیره‌ها دوباره به هم رسیدند.', 'All 24 crossings stand, and the four wardens have fallen. The islands are connected again.')}</p><div class="journal-summary"><span>${this.t('امتیاز', 'Score')} <b>${snap.player.score}</b></span><span>${this.t('سطح', 'Level')} <b>${snap.player.level}</b></span><span>${this.t('دشمن شکست‌خورده', 'Enemies defeated')} <b>${snap.player.enemiesDefeated}</b></span></div><button class="button primary" data-act="resume">${this.t('ادامهٔ کاوش', 'Keep exploring')}</button>`);
  }

  private workbenchHtml(spec: StageSpec, snap: SimSnapshot): string {
    const numeric = (name: string, label: string, value: string) => `<label class="number-field" for="answer-${name}">${label}</label><input id="answer-${name}" class="answer-input" type="text" inputmode="decimal" autocomplete="off" data-answer="${name}" data-focus="answer-${name}" value="${value}" placeholder="?" dir="ltr">`;
    let controls = '';
    if (spec.mode === 'square-tiling') {
      controls = `<div class="known-values" dir="ltr" role="status">${this.squareLabels(spec).map(label => `<bdi>${label}</bdi>`).join(' &nbsp; ')}</div><div class="tile-controls">${(['a', 'b'] as const).map(side => {
        const filled = side === 'a' ? this.tiledA : this.tiledB;
        return `<button class="button ${filled ? 'complete' : ''}" data-fill="${side}" data-focus="fill-${side}" aria-pressed="${!!filled}">${this.t('مربعِ ساق', 'Leg square')} ${side}² <b><bdi>${filled ? `${spec[side]}² = ${filled}` : `${side} = ${spec[side]}`}</bdi></b></button>`;
      }).join('')}</div>${numeric('value', this.t('طول پل c چقدر است؟', 'What is the bridge length c?'), this.value)}`;
    } else if (spec.mode === 'radical-tuner') {
      const lower = Math.max(0, Math.floor(spec.targetValue) - 2);
      controls = `<h3>${this.t('اول بازه را پیدا کن', 'First, bracket the root')}</h3><div class="bound-choices">${Array.from({ length: 5 }, (_, i) => lower + i).map(lo => `<button class="button ${this.lo === lo ? 'complete' : ''}" data-bounds="${lo}" data-focus="bounds-${lo}"><bdi>${lo} &lt; √${spec.radicand} &lt; ${lo + 1}</bdi></button>`).join('')}</div><label class="tuner-label" for="root-tuner">${this.t('طول پل را تنظیم کن', 'Tune the bridge length')} <b data-live="tuner">${this.tuner.toFixed(2)}</b></label><input id="root-tuner" type="range" min="${this.lo}" max="${this.hi}" step="0.01" value="${this.tuner}" data-tuner data-focus="tuner"><p class="tuner-equation" dir="ltr" data-live="tuner-square"></p>`;
    } else if (spec.mode === 'converse') {
      controls = `<h3>${this.t('کدام سازه قائم‌الزاویه است؟', 'Which frame forms a right angle?')}</h3><div class="triple-choices">${spec.triples!.map((tr, index) => `<button class="button ${this.triple === index ? 'complete' : ''}" data-triple="${index}" data-focus="triple-${index}" aria-pressed="${this.triple === index}"><bdi>(${tr.a}, ${tr.b}, ${tr.c})</bdi><small><bdi>${tr.a}² + ${tr.b}² ?= ${tr.c}²</bdi></small></button>`).join('')}</div>`;
    } else if (spec.mode === 'beacon-3d') {
      controls = `${numeric('base', this.t('۱. قطر کف d', '1. Ground diagonal d'), this.base)}${numeric('value', this.t('۲. طول کابل فضایی L', '2. Spatial cable length L'), this.value)}`;
    } else controls = `<div class="known-values" dir="ltr">a = ${spec.a ?? '?'} &nbsp; b = ${spec.b ?? '?'} &nbsp; c = ${spec.c ?? '?'}</div>${numeric('value', this.t('طول ضلع مجهول', 'The missing side length'), this.value)}`;
    const feedback = snap.lastFeedback;
    return this.dialog(spec.title[this.lang], `<p class="workbench-subtitle">${spec.lessonTitle[this.lang]} · ${this.t('نبرد متوقف است', 'Combat is paused')}</p><div class="workbench-grid"><section><canvas id="workbench-diagram" width="440" height="300" aria-label="${this.t('نمودار مثلث و اندازه‌ها', 'Triangle and measurements')}"></canvas><p class="lesson-prompt">${spec.prompt[this.lang]}</p></section><section class="workbench-controls">${controls}<div class="hint-list">${spec.formulaHint.slice(0, this.hint).map(h => `<p>${h[this.lang]}</p>`).join('')}</div>${feedback ? `<p class="feedback ${feedback.ok ? 'correct' : 'incorrect'}" role="status">${feedback.message[this.lang]}</p>` : ''}<div class="workbench-actions"><button class="button quiet" data-act="hint" data-focus="hint" ${this.hint >= spec.formulaHint.length ? 'disabled' : ''}>${this.t('راهنما', 'Hint')} ${this.hint}/${spec.formulaHint.length}</button><button class="button primary" data-act="${feedback?.ok ? 'cross' : 'submit'}" data-focus="submit">${feedback?.ok ? this.t('عبور از پل', 'Cross the bridge') : this.t('آزمایش و ساخت', 'Test & build')}</button></div></section></div>`, 'workbench-dialog');
  }

  private squareLabels(spec: StageSpec): string[] {
    return [
      this.tiledA ? `a² = ${this.tiledA}` : `a = ${spec.a}`,
      this.tiledB ? `b² = ${this.tiledB}` : `b = ${spec.b}`,
      this.tiledA && this.tiledB ? `c² = ${this.tiledA + this.tiledB}` : 'c = ?',
    ];
  }

  private bind(snap: SimSnapshot, spec: StageSpec | null): void {
    const rerender = () => { this.invalidate(); this.render(snap); };
    this.root.querySelectorAll<HTMLElement>('[data-act]').forEach(button => button.onclick = () => {
      const action = button.dataset.act;
      if (action === 'lang') this.actions.onSetLang(this.lang === 'fa' ? 'en' : 'fa');
      else if (action === 'mute') { this.audio.setMuted(!this.audio.getSettings().muted); rerender(); }
      else if (action === 'start') this.actions.onStartGame(this.selectedChar, this.freeExplore);
      else if (action === 'continue') this.actions.onContinue();
      else if (action === 'pause') this.actions.onPause('paused');
      else if (action === 'journal') this.actions.onPause('journal');
      else if (action === 'resume') this.actions.onResume();
      else if (action === 'title') this.actions.onReturnTitle();
      else if (action === 'close') { if (spec) this.actions.onCloseWorkbench(); else this.actions.onResume(); }
      else if (action === 'interact') this.actions.onOpenStage(snap.currentIslandIndex < STAGES.length ? snap.currentIslandIndex : STAGES.length - 1);
      else if (action === 'hint' && spec) { this.hint = Math.min(spec.formulaHint.length, this.hint + 1); rerender(); }
      else if (action === 'submit' && spec) this.submit(spec);
      else if (action === 'cross' && spec) this.actions.onCrossBridge(spec.index);
    });
    this.root.querySelectorAll<HTMLElement>('[data-char]').forEach(button => button.onclick = () => { this.selectedChar = button.dataset.char as CharacterId; this.actions.onSelectCharacter(this.selectedChar); });
    const free = this.root.querySelector<HTMLInputElement>('[data-act=free]');
    if (free) free.onchange = () => { this.freeExplore = free.checked; this.actions.onSetFreeExplore(free.checked); };
    this.root.querySelectorAll<HTMLButtonElement>('[data-ability]').forEach(button => button.onclick = () => { this.actions.onAbility(button.dataset.ability as Ability); document.getElementById('game')?.focus({ preventScroll: true }); });
    this.root.querySelectorAll<HTMLButtonElement>('[data-move]').forEach(button => {
      const [x, y] = button.dataset.move!.split(',').map(Number);
      button.onpointerdown = e => { e.preventDefault(); button.setPointerCapture(e.pointerId); this.actions.onMoveAxis(x, y); };
      button.onpointerup = button.onpointercancel = button.onlostpointercapture = () => this.actions.onMoveAxis(0, 0);
      button.onkeydown = e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); this.actions.onMoveAxis(x, y); } };
      button.onkeyup = () => this.actions.onMoveAxis(0, 0);
    });
    this.root.querySelectorAll<HTMLElement>('[data-travel]').forEach(button => button.onclick = () => { this.actions.onTeleportIsland(Number(button.dataset.travel)); this.actions.onResume(); });
    this.root.querySelectorAll<HTMLElement>('[data-upgrade]').forEach(button => button.onclick = () => this.actions.onUpgrade(button.dataset.upgrade as Upgrade));
    this.root.querySelectorAll<HTMLInputElement>('[data-volume]').forEach(input => input.oninput = () => this.audio.setVolume(input.dataset.volume as 'master' | 'sfx' | 'ambience', Number(input.value)));
    this.root.querySelectorAll<HTMLElement>('[data-fill]').forEach(button => button.onclick = () => { if (button.dataset.fill === 'a') this.tiledA = spec!.a! ** 2; else this.tiledB = spec!.b! ** 2; rerender(); });
    this.root.querySelectorAll<HTMLInputElement>('[data-answer]').forEach(input => {
      input.oninput = () => { if (input.dataset.answer === 'base') this.base = input.value.replace(/[<>"&]/g, ''); else this.value = input.value.replace(/[<>"&]/g, ''); };
      input.onkeydown = e => { if (e.key === 'Enter' && spec) { e.preventDefault(); this.submit(spec); } };
    });
    this.root.querySelectorAll<HTMLElement>('[data-bounds]').forEach(button => button.onclick = () => { this.lo = Number(button.dataset.bounds); this.hi = this.lo + 1; this.tuner = this.lo + 0.5; rerender(); });
    const tuner = this.root.querySelector<HTMLInputElement>('[data-tuner]');
    if (tuner) tuner.oninput = () => { this.tuner = Number(tuner.value); this.updateLive(snap); if (spec) this.drawDiagram(spec); };
    this.root.querySelectorAll<HTMLElement>('[data-triple]').forEach(button => button.onclick = () => { this.triple = Number(button.dataset.triple); rerender(); });
  }

  private number(raw: string): number {
    const normalized = raw.trim().replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 1776)).replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 1632)).replace(/[٫,]/g, '.');
    return normalized ? Number(normalized) : NaN;
  }

  private submit(spec: StageSpec): void {
    const sub: AttemptSubmission = { stageIndex: spec.index, value: this.number(this.value) };
    if (spec.mode === 'square-tiling') { sub.tiledA = this.tiledA; sub.tiledB = this.tiledB; }
    if (spec.mode === 'radical-tuner') { sub.lowerBound = this.lo; sub.upperBound = this.hi; sub.value = this.tuner; }
    if (spec.mode === 'converse') sub.tripleIndex = this.triple;
    if (spec.mode === 'beacon-3d') sub.baseDiagonal = this.number(this.base);
    this.actions.onSubmitAttempt(sub);
  }

  private updateLive(snap: SimSnapshot): void {
    const text = (key: string, value: string) => { const el = this.root.querySelector(`[data-live="${key}"]`); if (el && el.textContent !== value) el.textContent = value; };
    const p = snap.player;
    text('health', `${Math.ceil(p.hp)} / ${p.maxHp}${p.shield > 0 ? ` +${p.shield}` : ''}`);
    text('level', `${this.t('سطح', 'Lv')} ${p.level}`); text('crystals', String(p.crystals));
    const health = this.root.querySelector<HTMLElement>('[data-live=health-bar]');
    if (health) { health.style.width = `${p.hp / p.maxHp * 100}%`; health.parentElement?.setAttribute('aria-valuenow', String(Math.ceil(p.hp))); health.parentElement?.setAttribute('aria-valuemax', String(p.maxHp)); }
    const xp = this.root.querySelector<HTMLElement>('[data-live=xp]'); if (xp) xp.style.width = `${(p.xp % 180) / 180 * 100}%`;
    const current = snap.currentIslandIndex;
    text('island', `${this.t('جزیره', 'Island')} ${current} / 24`);
    const blocked = snap.remainingEnemies > 0 && !snap.freeExploreMode;
    text('objective', snap.victory ? this.t('نور به مجمع‌الجزایر برگشت.', 'Light has returned to the archipelago.') : blocked ? `${snap.remainingEnemies} ${this.t('دشمن باقی مانده؛ جزیره را آزاد کن', 'hostiles remain. Reclaim this island.')}` : current === 24 ? this.t('نگهبان نهایی را شکست بده.', 'Defeat the final warden.') : this.t('میز کار را باز کن و پل بعدی را بساز.', 'Open the workbench and build the next crossing.'));
    text('interact', blocked ? this.t('ابتدا جزیره را آزاد کن', 'Clear this island first') : current === 24 ? this.t('کاوش در جزیره', 'Explore the island') : `${this.t('ساخت پل', 'Build crossing')} ${current + 1}`);
    const interact = this.root.querySelector<HTMLButtonElement>('[data-act=interact]'); if (interact) interact.disabled = blocked || current === 24;
    const cooldowns: Record<Ability, number> = { pulse: p.pulseCooldown, dash: p.dashCooldown, special: p.specialCooldown };
    for (const ability of ['pulse', 'dash', 'special'] as Ability[]) {
      const el = this.root.querySelector<HTMLElement>(`[data-cooldown=${ability}]`);
      if (el) { el.textContent = cooldowns[ability] > 0 ? cooldowns[ability].toFixed(1) : ''; el.classList.toggle('active', cooldowns[ability] > 0); }
      const button = this.root.querySelector<HTMLButtonElement>(`[data-ability=${ability}]`);
      if (button) button.setAttribute('aria-disabled', String(cooldowns[ability] > 0));
    }
    text('tuner', this.tuner.toFixed(2)); text('tuner-square', `${this.tuner.toFixed(2)}² ≈ ${(this.tuner ** 2).toFixed(2)}`);
    const toast = this.root.querySelector<HTMLElement>('.toast'); if (toast) { const visible = performance.now() < this.toastTimer; toast.classList.toggle('visible', visible); toast.textContent = visible ? this.toastMessage : ''; }
    this.root.querySelector('.exp-game')?.classList.toggle('hurt', p.hurtFlash > 0);
    this.drawMinimap(snap);
    this.drawWorldLabels(snap);
    void this.previousPhase;
  }

  private drawMinimap(snap: SimSnapshot): void {
    const canvas = this.root.querySelector<HTMLCanvasElement>('#exp-mini'); if (!canvas) return;
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    const x = (v: number) => v / WORLD_SIZE * canvas.width, y = (v: number) => v / WORLD_SIZE * canvas.height;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const b of BRIDGES) { ctx.strokeStyle = snap.solvedStages[b.stageIndex] ? '#69cbb2' : '#334d50'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x(b.ax), y(b.ay)); ctx.lineTo(x(b.bx), y(b.by)); ctx.stroke(); }
    for (const island of ISLANDS) {
      const open = snap.freeExploreMode || island.id === 0 || snap.solvedStages[island.id - 1];
      ctx.fillStyle = !open ? '#2a3a42' : snap.clearedIslands[island.id] ? '#70bea8' : '#d18c71';
      ctx.beginPath(); ctx.ellipse(x(island.cx), y(island.cy), island.rx / WORLD_SIZE * canvas.width, island.ry / WORLD_SIZE * canvas.height, 0, 0, Math.PI * 2); ctx.fill();
      if (island.id > 0 && island.id % 6 === 0) { ctx.fillStyle = '#f0cf8d'; ctx.fillRect(x(island.cx) - 1.5, y(island.cy) - 1.5, 3, 3); }
    }
    ctx.fillStyle = '#fff4c7'; ctx.fillRect(x(snap.player.wx) - 2.5, y(snap.player.wy) - 2.5, 5, 5);
  }

  worldToCss: ((wx: number, wy: number, z: number) => { x: number; y: number }) | null = null;
  private drawWorldLabels(snap: SimSnapshot): void {
    const layer = this.root.querySelector<HTMLElement>('.world-labels'); if (!layer || !this.worldToCss) return;
    layer.innerHTML = snap.effects.filter(e => e.text).map(effect => {
      const point = this.worldToCss!(effect.wx, effect.wy, 55 + (1 - effect.ttl / effect.duration) * 25);
      return `<span class="floating-number ${effect.kind}" style="left:${point.x}px;top:${point.y}px;opacity:${Math.min(1, effect.ttl * 3)}">${effect.text}</span>`;
    }).join('');
  }

  private drawDiagram(spec: StageSpec): void {
    const canvas = this.root.querySelector<HTMLCanvasElement>('#workbench-diagram'); if (!canvas) return;
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    ctx.clearRect(0, 0, 440, 300); ctx.fillStyle = '#101e28'; ctx.fillRect(0, 0, 440, 300);
    ctx.lineWidth = 1; ctx.strokeStyle = '#233a43';
    for (let i = 20; i < 440; i += 20) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 300); ctx.stroke(); }
    for (let i = 20; i < 300; i += 20) { ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(440, i); ctx.stroke(); }
    ctx.direction = 'ltr'; ctx.font = 'bold 15px Tahoma'; ctx.textAlign = 'center';
    if (spec.mode === 'square-tiling') {
      const a = spec.a!, b = spec.b!, c = spec.c!;
      const scale = Math.min(145 / (a + b), 180 / c);
      const ox = 155, oy = 170, ax = a * scale, by = b * scale;
      const tile = (x: number, y: number, count: number, filled: number, color: string) => {
        for (let row = 0; row < count; row++) for (let col = 0; col < count; col++) { ctx.globalAlpha = row * count + col < filled ? 0.95 : 0.18; ctx.fillStyle = color; ctx.fillRect(x + col * scale + 0.5, y + row * scale + 0.5, Math.max(1, scale - 1), Math.max(1, scale - 1)); }
        ctx.globalAlpha = 1;
      };
      tile(ox, oy, a, this.tiledA, '#6cddc1'); tile(ox - by, oy - by, b, this.tiledB, '#f1c77a');
      ctx.strokeStyle = '#e8e8d8'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + ax, oy); ctx.lineTo(ox, oy - by); ctx.closePath(); ctx.stroke();
      ctx.save(); ctx.translate(ox + ax, oy); ctx.rotate(Math.atan2(-by, -ax));
      tile(0, 0, c, this.tiledA + this.tiledB, '#99bee4'); ctx.restore();
      const cxB = Math.round(ox - by / 2);
      const cxA = Math.round(Math.max(ox + ax / 2, cxB + 86));
      // Keep side lengths on the triangle as areas are revealed below it.
      ctx.fillStyle = '#6cddc1'; ctx.fillText(`a = ${a}`, ox + ax / 2, oy - 10);
      ctx.fillStyle = '#f1c77a'; ctx.textAlign = 'left'; ctx.fillText(`b = ${b}`, ox + 10, oy - by / 2);
      ctx.textAlign = 'center';
      const [labelA, labelB, labelC] = this.squareLabels(spec);
      ctx.fillStyle = '#f1c77a'; ctx.fillText(labelB, cxB, 257); ctx.fillStyle = '#6cddc1'; ctx.fillText(labelA, cxA, 257); ctx.fillStyle = '#d4e5f1'; ctx.fillText(labelC, 340, 257);
      return;
    }
    if (spec.mode === 'beacon-3d') {
      ctx.strokeStyle = '#6cddc1'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(70, 230); ctx.lineTo(235, 230); ctx.lineTo(310, 175); ctx.closePath(); ctx.stroke();
      ctx.strokeStyle = '#f1c77a'; ctx.beginPath(); ctx.moveTo(310, 175); ctx.lineTo(310, 45); ctx.stroke();
      ctx.setLineDash([6, 5]); ctx.strokeStyle = '#f19986'; ctx.beginPath(); ctx.moveTo(70, 230); ctx.lineTo(310, 45); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#d9e8e2'; ctx.fillText(`Δx = ${spec.a}`, 150, 255); ctx.fillText(`Δy = ${spec.b}`, 300, 224); ctx.fillText('d = ?', 190, 185); ctx.fillStyle = '#f1c77a'; ctx.fillText(`z = ${spec.towerZ}`, 360, 120); ctx.fillStyle = '#f19986'; ctx.fillText('L = ?', 165, 115); return;
    }
    const triple = spec.mode === 'converse' ? spec.triples![Math.max(0, this.triple)] : null;
    const a = triple?.a ?? spec.a, b = triple?.b ?? spec.b, c = triple?.c ?? spec.c;
    ctx.strokeStyle = '#6cddc1'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(85, 225); ctx.lineTo(320, 225); ctx.lineTo(320, 65); ctx.closePath(); ctx.stroke();
    if (!triple || triple.isRight) { ctx.strokeStyle = '#f1c77a'; ctx.strokeRect(306, 211, 14, 14); }
    ctx.fillStyle = '#d9e8e2'; ctx.fillText(`a = ${a ?? '?'}`, 200, 257); ctx.fillText(`b = ${b ?? '?'}`, 365, 150); ctx.fillStyle = '#f1c77a';
    ctx.fillText(spec.mode === 'radical-tuner' ? `√${spec.radicand} ≈ ${this.tuner.toFixed(2)}` : `c = ${c ?? '?'}`, 170, 125);
  }
}
